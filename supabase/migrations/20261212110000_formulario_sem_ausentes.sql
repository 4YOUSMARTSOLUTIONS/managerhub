-- Formulário também não cobra quem fica ausente o período inteiro (LUIZ, 12/12/2026)
--
-- A mesma regra dos comunicados (20261212100000), com duas diferenças que vêm de
-- o público do formulário ser calculado ao vivo, e não fixado no envio:
--   * o período conta da publicação, não de hoje. Contando de hoje, quem trabalhou
--     todos os dias e saiu de férias na véspera do prazo sumiria dos pendentes;
--   * a ausência tira a pessoa do aviso e da cobrança (`formulario_publico_ids`),
--     nunca do acesso (`formulario_no_publico_de`): quem volta antes do previsto
--     ainda responde, e quem já respondeu continua vendo a própria resposta.

-- A conta das ausências, num lugar só. Períodos colados viram um. Interna.
create or replace function public.ausentes_no_periodo(p_tenant uuid, p_de date, p_ate date)
returns table(user_id uuid, ate date)
language sql
stable security definer
set search_path to 'public'
as $$
  with fontes as (
    select e.user_id as uid, e.start_date as de, coalesce(e.end_date, date '9999-12-31') as ate
      from public.employee_absences e
     where e.tenant_id = p_tenant
       and not exists (select 1 from public.absenteismo_lancamentos l
                        where l.absence_id = e.id and coalesce(l.partial_day, false))
    union all
    select l.user_id, coalesce(l.start_date, l.ausencia_inicio, l.occurred_on),
           case when l.end_date is not null then l.end_date
                when l.ausente_ate is not null then l.ausente_ate
                when l.falta_continua then date '9999-12-31'
                else coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) end
      from public.absenteismo_lancamentos l
     where l.tenant_id = p_tenant and l.status in ('aberto', 'pendente')
       and not coalesce(l.partial_day, false)
    union all
    select f.user_id, f.start_date, f.end_date
      from public.ferias_solicitacoes f
     where f.tenant_id = p_tenant and f.status = 'aprovada'
  ),
  juntas as (
    select f.uid, range_agg(daterange(f.de, f.ate, '[]')) as ausencias
      from fontes f
     where f.ate >= f.de and f.ate >= p_de
     group by f.uid
  )
  select j.uid, case when upper(a.r) > date '9999-12-31' then null else upper(a.r) - 1 end
    from juntas j
    cross join lateral unnest(j.ausencias) as a(r)
   where a.r @> daterange(p_de, greatest(coalesce(p_ate, date '9999-12-31'), p_de), '[]');
$$;
revoke execute on function public.ausentes_no_periodo(uuid, date, date) from public, anon, authenticated;

create or replace function public.comunicado_ausentes_ate(p_tenant uuid, p_ate date)
returns table(user_id uuid, ate date)
language sql
stable security definer
set search_path to 'public'
as $$
  select a.user_id, a.ate
    from public.ausentes_no_periodo(p_tenant, (now() at time zone 'America/Sao_Paulo')::date, p_ate) a;
$$;
revoke execute on function public.comunicado_ausentes_ate(uuid, date) from public, anon, authenticated;

create or replace function public.formulario_publico_ids(p_form uuid)
returns setof uuid
language sql
stable security definer
set search_path to 'public'
as $$
  with f as (
    select * from public.formularios where id = p_form
  ),
  fora as materialized (
    -- fim: o prazo ou o encerramento, o que vier antes; sem os dois, só fica de
    -- fora quem não tem retorno previsto
    select a.user_id
      from f
      cross join lateral public.ausentes_no_periodo(
        f.tenant_id,
        (coalesce(f.publicado_em, now()) at time zone 'America/Sao_Paulo')::date,
        (least(f.prazo, f.encerrado_em) at time zone 'America/Sao_Paulo')::date) a
     -- quem respondeu mesmo assim (voltou antes) conta no público
     where not exists (select 1 from public.formulario_respondentes x
                        where x.formulario_id = f.id and x.user_id = a.user_id)
  )
  select distinct m.user_id
  from f
  join public.memberships m on m.tenant_id = f.tenant_id
  where m.is_active
    and (m.dismissed_at is null or m.dismissed_at > (now() at time zone 'America/Sao_Paulo')::date)
    and not exists (select 1 from fora x where x.user_id = m.user_id)
    and (
      m.user_id = any(f.publico_pessoas)
      or (
        (f.publico_todos or m.hierarchy_level_id = any(f.publico_niveis) or m.position_id = any(f.publico_cargos))
        and (
          cardinality(f.unidades) = 0
          or exists (
            select 1 from public.membership_units mu
            where mu.membership_id = m.id and mu.unit_id = any(f.unidades)
          )
        )
      )
    );
$$;
revoke execute on function public.formulario_publico_ids(uuid) from public, anon, authenticated;

-- Para o editor mostrar quem fica de fora. Qualquer colaborador cria formulário,
-- então a lista só sai para quem já vê os ausentes em outras telas (mesma regra
-- de `ausentes_em`); para os demais volta vazia, e a tela explica a regra sem nomes.
create or replace function public.formulario_ausentes(p_form uuid, p_ate date)
returns table(user_id uuid, ate date)
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  v_tenant uuid;
  v_de date;
begin
  if not public.formulario_gere(p_form) then
    raise exception 'Formulário não encontrado ou sem permissão.' using errcode = '42501';
  end if;
  select f.tenant_id, (coalesce(f.publicado_em, now()) at time zone 'America/Sao_Paulo')::date
    into v_tenant, v_de from public.formularios f where f.id = p_form;
  if not (public.is_super_admin() or exists (
    select 1 from public.memberships m
     where m.tenant_id = v_tenant and m.user_id = auth.uid() and m.is_active
       and (m.role in ('owner', 'admin', 'manager', 'team_lead')
            or m.is_hr or coalesce(m.is_gente, false) or m.is_ve_ausentes)
  )) then
    return;
  end if;
  return query select a.user_id, a.ate from public.ausentes_no_periodo(v_tenant, v_de, p_ate) a;
end $$;
revoke execute on function public.formulario_ausentes(uuid, date) from public, anon;
grant execute on function public.formulario_ausentes(uuid, date) to authenticated;

do $$
declare
  v_def text := pg_get_functiondef('public.formulario_publicar(uuid)'::regprocedure);
  v_de text := 'raise exception ''Ninguém está no público escolhido. Revise quem vai responder.'';';
begin
  if position(v_de in v_def) = 0 then
    raise exception 'âncora não encontrada em formulario_publicar';
  end if;
  execute replace(v_def, v_de,
    'raise exception ''Ninguém para responder: o público está vazio ou todos ficam ausentes até o prazo.'';');
end $$;
revoke execute on function public.formulario_publicar(uuid) from public, anon;

notify pgrst, 'reload schema';
