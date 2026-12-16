-- Entrevista de absenteísmo: a regra da ausência continuada passa a valer
-- também quando o registro de uma entrevista é desfeito, e a pendente que
-- fecha a sequência sempre mostra a ausência inteira (LUIZ, 16/12/2026).
--
-- Caso real: as duas entrevistas do JHONATA (07/12 a 11/12 e 12/12 a 14/12)
-- estavam realizadas; o registro foi desfeito e as duas voltaram a pendentes.
-- A dispensa só rodava ao gravar um lançamento e no gerador da manhã, e a
-- segunda, criada antes da regra, não tinha os períodos.
--
-- `absenteismo_entrevistas_continuadas` ganha o terceiro passo: refaz o início,
-- os períodos e o motivo da pendente que fecha a sequência (e devolve a um
-- período só quando o lançamento anterior sai). `absenteismo_entrevista_desfazer`
-- chama a regra para a pessoa logo depois de reabrir.

create or replace function public.absenteismo_entrevistas_continuadas(p_tenant uuid, p_user uuid default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update public.absenteismo_entrevistas e
     set status = 'dispensada', motivo_dispensa = 'A ausência continuou em outro lançamento'
   where e.tenant_id = p_tenant and (p_user is null or e.user_id = p_user) and e.status = 'pendente'
     and exists (select 1 from public.absenteismo_entrevista_ausencias(p_tenant, e.user_id) a
                  where a.id <> e.lancamento_id and a.d_fim >= e.retorno_em
                    and (a.d_inicio <= e.retorno_em
                         or public.absenteismo_continua(p_tenant, e.user_id, e.retorno_em - 1, a.d_inicio)));

  update public.absenteismo_entrevistas e
     set status = 'pendente', motivo_dispensa = null
   where e.tenant_id = p_tenant and (p_user is null or e.user_id = p_user) and e.status = 'dispensada'
     and e.motivo_dispensa = 'A ausência continuou em outro lançamento'
     and exists (select 1 from public.absenteismo_entrevista_ausencias(p_tenant, e.user_id) a where a.id = e.lancamento_id)
     and not exists (select 1 from public.absenteismo_entrevista_ausencias(p_tenant, e.user_id) a
                      where a.id <> e.lancamento_id and a.d_fim >= e.retorno_em
                        and (a.d_inicio <= e.retorno_em
                             or public.absenteismo_continua(p_tenant, e.user_id, e.retorno_em - 1, a.d_inicio)))
     and exists (select 1 from public.memberships m
                  where m.tenant_id = e.tenant_id and m.user_id = e.user_id and m.is_active);

  -- a pendente que fecha a sequência mostra a ausência inteira
  with recursive base as (
    select a.id, a.user_id, a.d_inicio, a.d_fim, t.name as tipo_nome
      from public.absenteismo_entrevista_ausencias(p_tenant, p_user) a
      join public.absenteismo_lancamentos l on l.id = a.id
      join public.absence_types t on t.id = l.absence_type_id
  ),
  cadeia (raiz, user_id, id, d_inicio, d_fim, tipo_nome, passo) as (
    select b.id, b.user_id, b.id, b.d_inicio, b.d_fim, b.tipo_nome, 0
      from base b join public.absenteismo_entrevistas e on e.lancamento_id = b.id and e.status = 'pendente'
    union all
    select k.raiz, k.user_id, p.id, p.d_inicio, p.d_fim, p.tipo_nome, k.passo + 1
      from cadeia k
      join base p on p.user_id = k.user_id and p.d_inicio < k.d_inicio
                 and (p.d_fim + 1 >= k.d_inicio or public.absenteismo_continua(p_tenant, p.user_id, p.d_fim, k.d_inicio))
     where k.passo < 30
  ),
  resumo as (
    select k.raiz, min(k.d_inicio) as c_inicio, count(distinct k.id) as c_n,
           string_agg(distinct k.tipo_nome, ' e ' order by k.tipo_nome) as c_tipos,
           (select jsonb_agg(jsonb_build_object('inicio', x.d_inicio, 'fim', x.d_fim, 'tipo', x.tipo_nome) order by x.d_inicio, x.d_fim)
              from (select distinct k2.id, k2.d_inicio, k2.d_fim, k2.tipo_nome from cadeia k2 where k2.raiz = k.raiz) x) as c_periodos
      from cadeia k group by k.raiz
  )
  update public.absenteismo_entrevistas e
     set inicio = rs.c_inicio,
         periodos = case when rs.c_n > 1 then rs.c_periodos end,
         snap_type_name = rs.c_tipos
    from resumo rs
   where e.lancamento_id = rs.raiz and e.status = 'pendente'
     and (rs.c_n > 1 or e.periodos is not null)
     and (e.inicio, e.periodos, e.snap_type_name)
         is distinct from (rs.c_inicio, case when rs.c_n > 1 then rs.c_periodos end, rs.c_tipos);
end;
$function$;

create or replace function public.absenteismo_entrevista_desfazer(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  e public.absenteismo_entrevistas%rowtype;
begin
  select * into e from public.absenteismo_entrevistas where id = p_id for update;
  if not found or e.status <> 'realizada' then
    raise exception 'Entrevista não encontrada.';
  end if;
  if not (e.marcada_por = (select auth.uid())
          or exists (select 1 from public.memberships m
                      where m.tenant_id = e.tenant_id and m.user_id = (select auth.uid()) and m.is_active
                        and (m.role in ('owner', 'admin') or m.is_hr))) then
    raise exception 'Só quem registrou ou o DP desfazem o registro.';
  end if;
  if e.marcada_em < now() - interval '7 days' then
    raise exception 'O registro tem mais de 7 dias e não pode mais ser desfeito.';
  end if;
  update public.absenteismo_entrevistas
     set status = 'pendente', realizada_em = null, marcada_por = null, marcada_em = null
   where id = p_id;
  -- reaberta, ela passa pela regra da ausência continuada (16/12/2026)
  perform public.absenteismo_entrevistas_continuadas(e.tenant_id, e.user_id);
end;
$function$;

select public.absenteismo_entrevistas_continuadas(c.tenant_id, null)
  from public.absenteismo_config c where c.entrevista_desde is not null;

revoke execute on function public.absenteismo_entrevistas_continuadas(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevista_desfazer(uuid) from public, anon;

notify pgrst, 'reload schema';
