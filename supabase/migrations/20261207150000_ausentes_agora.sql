-- Ausentes agora (LUIZ, 07/12/2026): aba em Absenteísmos com quem não está
-- disponível para trabalhar numa data (padrão: hoje), para os setores
-- planejarem.
--
-- Decisões do LUIZ:
--   - entram as ausências efetivadas (férias, atestado, falta, licença,
--     afastamento), os lançamentos de absenteísmo ainda não efetivados (em
--     aberto com o gestor ou aguardando o DP) e as férias aprovadas pelo gestor
--     que o DP ainda não efetivou; uma linha por pessoa, valendo o efetivado;
--   - mostra o TIPO da ausência e a volta, nunca CID, observação ou atestado;
--   - afastado sem data de retorno entra junto na lista;
--   - alcance: a EMPRESA TODA (recortada pela unidade do seletor do topo), para
--     DP, proprietário, administrador, Área de Gente, Gerencial e gestores;
--   - os demais entram com a marca nova `memberships.is_ve_ausentes` ("Vê os
--     ausentes do momento"), que só o proprietário e o administrador concedem.
--     Com ela, a tela de Absenteísmos entra mesmo para nível com telas
--     restritas, e mostra só esta aba.

-- ── a marca ────────────────────────────────────────────────────────────────
alter table public.memberships add column is_ve_ausentes boolean not null default false;

create or replace function public.so_administracao_concede_ve_ausentes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.is_ve_ausentes)
     or (tg_op = 'UPDATE' and new.is_ve_ausentes is distinct from old.is_ve_ausentes) then
    if not public.has_tenant_role(new.tenant_id, '{owner,admin}'::public.member_role[]) then
      raise exception 'Só o proprietário ou um administrador concede o acesso aos ausentes do momento';
    end if;
  end if;
  return new;
end $$;

create trigger memberships_so_administracao_concede_ve_ausentes
  before insert or update on public.memberships
  for each row execute function public.so_administracao_concede_ve_ausentes();

revoke execute on function public.so_administracao_concede_ve_ausentes() from public, anon, authenticated;

-- ── a tela de Absenteísmos entra para quem tem a marca, mesmo com telas restritas
do $patch$
declare
  v_def text := pg_get_functiondef('public.minhas_telas(uuid)'::regprocedure);
  a1 text := $a$select role, is_hr, hierarchy_level_id, is_avaliador_blitz, is_ajusta_equipe into v_m$a$;
  n1 text := $a$select role, is_hr, hierarchy_level_id, is_avaliador_blitz, is_ajusta_equipe, is_ve_ausentes into v_m$a$;
  a2 text := $a$  if v_lista is not null and v_m.is_ajusta_equipe and not ('configuracoes' = any(v_lista)) then
    v_lista := array_append(v_lista, 'configuracoes'::text);
  end if;$a$;
  n2 text := $a$  if v_lista is not null and v_m.is_ajusta_equipe and not ('configuracoes' = any(v_lista)) then
    v_lista := array_append(v_lista, 'configuracoes'::text);
  end if;
  -- "Vê os ausentes do momento" (LUIZ, 07/12/2026): a aba Ausentes agora, em Absenteísmos
  if v_lista is not null and v_m.is_ve_ausentes and not ('absenteismos' = any(v_lista)) then
    v_lista := array_append(v_lista, 'absenteismos'::text);
  end if;$a$;
begin
  if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 then
    raise exception 'minhas_telas mudou: trecho não encontrado';
  end if;
  execute replace(replace(v_def, a1, n1), a2, n2);
end;
$patch$;

revoke execute on function public.minhas_telas(uuid) from public, anon;
grant execute on function public.minhas_telas(uuid) to authenticated;

-- ── quem está ausente numa data ────────────────────────────────────────────
-- Uma linha por pessoa ativa, na ordem: efetivada > aguardando o DP > em aberto
-- com o gestor > férias aprovadas aguardando efetivação. `ate` nulo = sem data
-- de retorno (afastamento sem retorno ou falta contínua ainda em aberto).
create or replace function public.ausentes_em(p_tenant uuid, p_data date, p_unidades uuid[] default null)
returns table (
  user_id uuid, nome text, matricula text, setor text, funcao text, gestor text, unidades text,
  tipo text, desde date, ate date, situacao text, parcial text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_m record;
begin
  if v_uid is null then
    raise exception 'Sessão expirada. Entre de novo.' using errcode = '42501';
  end if;
  if not public.is_super_admin() then
    select m.role, m.is_hr, m.is_gente, m.is_ve_ausentes into v_m
      from public.memberships m
     where m.tenant_id = p_tenant and m.user_id = v_uid and m.is_active
     order by m.created_at limit 1;
    if not found or not (
      v_m.role in ('owner', 'admin', 'manager', 'team_lead')
      or v_m.is_hr or coalesce(v_m.is_gente, false) or v_m.is_ve_ausentes
    ) then
      raise exception 'Você não tem acesso aos ausentes do momento.' using errcode = '42501';
    end if;
  end if;

  return query
  with ativos as (
    select m.id as mid, m.user_id as uid, m.employee_code, m.department_id, m.position_id, m.manager_id
      from public.memberships m
     where m.tenant_id = p_tenant and m.is_active
       and (m.dismissed_at is null or m.dismissed_at > p_data)
       and (
         p_unidades is null or cardinality(p_unidades) = 0
         or not exists (select 1 from public.membership_units mu where mu.membership_id = m.id)
         or exists (select 1 from public.membership_units mu where mu.membership_id = m.id and mu.unit_id = any(p_unidades))
       )
  ),
  lancamentos as (
    select l.user_id as uid, l.status, l.snap_kind, l.partial_day, l.hours_start, l.hours_end,
           coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) as de,
           case when l.end_date is not null then l.end_date
                when l.ausente_ate is not null then l.ausente_ate
                when l.falta_continua then null
                else coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) end as ate
      from public.absenteismo_lancamentos l
     where l.tenant_id = p_tenant and l.status in ('aberto', 'pendente')
  ),
  candidatos as (
    -- efetivadas: o fato (inclui férias efetivadas e afastamento sem retorno)
    select e.user_id as uid, e.kind::text as tipo, e.start_date as de, e.end_date as ate,
           'efetivada'::text as situacao, null::text as parcial, 1 as prioridade
      from public.employee_absences e
     where e.tenant_id = p_tenant and e.start_date <= p_data and e.end_date >= p_data
    union all
    -- lançamentos ainda não efetivados (em aberto o tipo ainda não foi definido)
    select l.uid, coalesce(l.snap_kind::text, 'a_definir'), l.de, l.ate,
           case when l.status = 'pendente' then 'aguardando_dp' else 'lancada' end,
           case when l.partial_day and l.hours_start is not null and l.hours_end is not null
                then to_char(l.hours_start, 'HH24:MI') || ' às ' || to_char(l.hours_end, 'HH24:MI') end,
           case when l.status = 'pendente' then 2 else 3 end
      from lancamentos l
     where l.de <= p_data and (l.ate is null or l.ate >= p_data)
    union all
    -- férias aprovadas pelo gestor, ainda não efetivadas pelo DP
    select f.user_id, 'ferias', f.start_date, f.end_date, 'ferias_aprovada', null, 4
      from public.ferias_solicitacoes f
     where f.tenant_id = p_tenant and f.status = 'aprovada'
       and f.start_date <= p_data and f.end_date >= p_data
  ),
  um_por_pessoa as (
    select distinct on (c.uid) c.*
      from candidatos c
     order by c.uid, c.prioridade, c.de
  )
  select a.uid, p.full_name, a.employee_code, d.name, po.name, g.full_name,
         (select string_agg(u.name, ', ' order by u.name)
            from public.membership_units mu join public.units u on u.id = mu.unit_id
           where mu.membership_id = a.mid),
         c.tipo, c.de, case when c.ate >= date '9999-01-01' then null else c.ate end,
         c.situacao, c.parcial
    from um_por_pessoa c
    join ativos a on a.uid = c.uid
    join public.profiles p on p.id = a.uid
    left join public.departments d on d.id = a.department_id
    left join public.positions po on po.id = a.position_id
    left join public.profiles g on g.id = a.manager_id
   order by d.name nulls last, p.full_name;
end $$;

revoke execute on function public.ausentes_em(uuid, date, uuid[]) from public, anon;
grant execute on function public.ausentes_em(uuid, date, uuid[]) to authenticated;

notify pgrst, 'reload schema';
