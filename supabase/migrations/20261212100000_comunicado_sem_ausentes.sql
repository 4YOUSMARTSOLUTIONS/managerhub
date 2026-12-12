-- Comunicado não vai para quem fica ausente o período inteiro (LUIZ, 12/12/2026)
--
-- O público olhava só se a pessoa estava ativa. Quem está de férias ou afastado
-- mas volta dentro do período continua recebendo; quem não aparece em nenhum dia,
-- de hoje até o fim do período, fica de fora.
--
-- O período termina na data do banner no Feed (`banner_ate`). Sem essa data, o
-- comunicado não vence: só fica de fora quem não tem data de retorno.
--
-- As fontes são as mesmas de `ausencia_no_dia` (reuniões): ausência efetivada,
-- lançamento em andamento e férias aprovadas. Atestado de horas não conta.

-- Interna: quem fica ausente de hoje até `p_ate`, sem nenhum dia de presença no
-- meio. Períodos colados (férias e, no dia seguinte, licença) viram um só.
create or replace function public.comunicado_ausentes_ate(p_tenant uuid, p_ate date)
returns table(user_id uuid, ate date)
language sql
stable security definer
set search_path to 'public'
as $$
  with periodo as (
    select h.hoje, daterange(h.hoje, greatest(coalesce(p_ate, date '9999-12-31'), h.hoje), '[]') as dias
      from (select (now() at time zone 'America/Sao_Paulo')::date as hoje) h
  ),
  fontes as (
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
      from fontes f, periodo p
     where f.ate >= f.de and f.ate >= p.hoje
     group by f.uid
  )
  select j.uid, case when upper(a.r) > date '9999-12-31' then null else upper(a.r) - 1 end
    from juntas j
    cross join periodo p
    cross join lateral unnest(j.ausencias) as a(r)
   where a.r @> p.dias;
$$;
revoke execute on function public.comunicado_ausentes_ate(uuid, date) from public, anon, authenticated;

-- Para o editor mostrar quem fica de fora antes do envio. Devolve só até quando,
-- nunca o motivo: quem envia comunicado não precisa saber de férias ou de saúde.
create or replace function public.comunicado_ausentes(p_tenant uuid, p_ate date)
returns table(user_id uuid, ate date)
language plpgsql
stable security definer
set search_path to 'public'
as $$
begin
  if not public.comunicados_pode_gerir(p_tenant) then
    raise exception 'Só quem envia comunicados vê quem fica de fora.' using errcode = '42501';
  end if;
  return query select a.user_id, a.ate from public.comunicado_ausentes_ate(p_tenant, p_ate) a;
end $$;
revoke execute on function public.comunicado_ausentes(uuid, date) from public, anon;
grant execute on function public.comunicado_ausentes(uuid, date) to authenticated;

create or replace function public.comunicado_publico_ids(p_comunicado uuid)
returns setof uuid
language sql
stable security definer
set search_path to 'public'
as $$
  with c as (
    select * from public.comunicados where id = p_comunicado
  ),
  fora as materialized (
    select a.user_id from c cross join lateral public.comunicado_ausentes_ate(c.tenant_id, c.banner_ate) a
  )
  select distinct m.user_id
  from c
  join public.memberships m on m.tenant_id = c.tenant_id
  where m.is_active
    and (m.dismissed_at is null or m.dismissed_at > (now() at time zone 'America/Sao_Paulo')::date)
    and not exists (select 1 from fora f where f.user_id = m.user_id)
    and (
      m.user_id = any(c.publico_pessoas)
      or (
        (c.publico_todos or m.hierarchy_level_id = any(c.publico_niveis) or m.position_id = any(c.publico_cargos))
        and (
          cardinality(c.unidades) = 0
          or exists (
            select 1 from public.membership_units mu
            where mu.membership_id = m.id and mu.unit_id = any(c.unidades)
          )
        )
      )
    );
$$;
revoke execute on function public.comunicado_publico_ids(uuid) from public, anon, authenticated;

-- a mensagem de público vazio passa a citar a ausência
do $$
declare
  v_def text := pg_get_functiondef('public.comunicado_enviar(uuid)'::regprocedure);
  v_de text := 'raise exception ''Ninguém está no público escolhido.'';';
begin
  if position(v_de in v_def) = 0 then
    raise exception 'âncora não encontrada em comunicado_enviar';
  end if;
  execute replace(v_def, v_de,
    'raise exception ''Ninguém para receber: o público está vazio ou todos ficam ausentes o período inteiro.'';');
end $$;
revoke execute on function public.comunicado_enviar(uuid) from public, anon;

notify pgrst, 'reload schema';
