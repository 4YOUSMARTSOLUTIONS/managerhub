-- Entrevista de absenteísmo: fim de semana, feriado e folga entre dois
-- lançamentos também contam como continuação da ausência (LUIZ, 16/12/2026).
-- Atestado até sexta e outro a partir de segunda é uma ausência só, com uma
-- entrevista na volta.
--
-- O sistema não tem a escala de cada pessoa, então a folga é presumida: o
-- intervalo entre os dois lançamentos pode ter sábado, domingo, feriado da
-- unidade da pessoa e no máximo UM dia útil (a folga). Dois dias úteis ou mais
-- no meio = a pessoa voltou, e cada lançamento tem a sua entrevista. O
-- intervalo vai até 10 dias corridos, para um feriado longo não juntar coisas
-- de semanas diferentes.

create or replace function public.absenteismo_continua(p_tenant uuid, p_user uuid, p_fim date, p_inicio date)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select case
    when p_inicio <= p_fim + 1 then true
    when p_inicio - p_fim - 1 > 10 then false
    else (
      with unidades as (
        select coalesce(array_agg(mu.unit_id), '{}') as u
          from public.membership_units mu
          join public.memberships m on m.id = mu.membership_id
         where m.tenant_id = p_tenant and m.user_id = p_user
      )
      select count(*) <= 1
        from generate_series(p_fim + 1, p_inicio - 1, interval '1 day') g(d), unidades
       where extract(isodow from g.d) < 6
         and not public.feriado_nas_unidades(p_tenant, g.d::date, unidades.u, true)
    )
  end;
$function$;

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
end;
$function$;

-- O gerador: a mesma regra para pular o lançamento que outro continuou e para
-- juntar os períodos; a sequência só é montada para quem vai ganhar entrevista.
do $$
declare
  v_def text := pg_get_functiondef('public.absenteismo_entrevistas_gerar(date)'::regprocedure);
  r record;
begin
  for r in
    select * from (values
      ('select b.id, b.user_id, b.id, b.d_inicio, b.d_fim, b.tipo_nome, 0 from base b',
       'select b.id, b.user_id, b.id, b.d_inicio, b.d_fim, b.tipo_nome, 0 from base b
         where b.d_fim < date ''9999-01-01'' and b.d_fim + 1 <= v_hoje and b.d_fim + 1 >= c.entrevista_desde
           and not exists (select 1 from public.absenteismo_entrevistas e0 where e0.lancamento_id = b.id)'),
      ('join base p on p.user_id = k.user_id and p.d_inicio < k.d_inicio and p.d_fim + 1 >= k.d_inicio',
       'join base p on p.user_id = k.user_id and p.d_inicio < k.d_inicio
                    and (p.d_fim + 1 >= k.d_inicio or public.absenteismo_continua(p.tenant_id, p.user_id, p.d_fim, k.d_inicio))'),
      ('and b2.d_inicio <= b.d_fim + 1 and b2.d_fim >= b.d_fim + 1)',
       'and b2.d_fim >= b.d_fim + 1
                            and (b2.d_inicio <= b.d_fim + 1
                                 or public.absenteismo_continua(b.tenant_id, b.user_id, b.d_fim, b2.d_inicio)))')
    ) as x(ancora, novo)
  loop
    if (length(v_def) - length(replace(v_def, r.ancora, ''))) / length(r.ancora) <> 1 then
      raise exception 'âncora não encontrada uma única vez em absenteismo_entrevistas_gerar: %', r.ancora;
    end if;
    v_def := replace(v_def, r.ancora, r.novo);
  end loop;
  execute v_def;
end $$;

-- O que já estiver pendente e foi continuado depois de um fim de semana sai
-- agora, e a pendente que fecha a sequência ganha a ausência inteira (em
-- 16/12: matrículas 1418 e 1502 dispensadas; a de 1502 que sobra passa a
-- 11/12 e 15/12).
do $$
declare c record;
begin
  for c in select tenant_id from public.absenteismo_config where entrevista_desde is not null loop
    perform public.absenteismo_entrevistas_continuadas(c.tenant_id, null);
    with recursive base as (
      select a.id, a.user_id, a.d_inicio, a.d_fim, t.name as tipo_nome
        from public.absenteismo_entrevista_ausencias(c.tenant_id, null) a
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
                   and (p.d_fim + 1 >= k.d_inicio or public.absenteismo_continua(c.tenant_id, p.user_id, p.d_fim, k.d_inicio))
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
       set inicio = rs.c_inicio, periodos = rs.c_periodos, snap_type_name = rs.c_tipos
      from resumo rs
     where e.lancamento_id = rs.raiz and e.status = 'pendente' and rs.c_n > 1;
  end loop;
end $$;

revoke execute on function public.absenteismo_continua(uuid, uuid, date, date) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_continuadas(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_gerar(date) from public, anon, authenticated;

notify pgrst, 'reload schema';
