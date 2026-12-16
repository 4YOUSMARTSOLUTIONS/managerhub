-- Entrevista de absenteísmo: uma só para a ausência que veio em mais de um
-- lançamento seguido (LUIZ, 16/12/2026). Caso real: atestado de 07/12 a 11/12
-- e outro de 12/12 a 14/12. O gerador já pulava o lançamento cujo retorno
-- outro cobria, mas o segundo atestado foi lançado no dia 13, depois de a
-- entrevista do primeiro (retorno 12/12) ter sido criada, e o gestor ficou com
-- duas entrevistas para uma volta só.
--
--  1. Quando outro lançamento cobre o dia de retorno de uma entrevista
--     pendente, ela é dispensada ("A ausência continuou em outro lançamento"),
--     na hora em que esse lançamento é gravado (gatilho) e todo dia no gerador.
--     Se ele sair (cancelado, reprovado, data mudada), a entrevista volta.
--  2. A entrevista do retorno final traz a ausência inteira: o início é o do
--     primeiro lançamento da sequência, e `periodos` lista cada um.
--  3. Se o gestor já marcou como realizada a entrevista de um dos lançamentos
--     da sequência, não nasce outra: é uma ausência, uma entrevista.

alter table public.absenteismo_entrevistas add column if not exists periodos jsonb;
comment on column public.absenteismo_entrevistas.periodos is
  'Quando a ausência veio em mais de um lançamento seguido: [{inicio, fim, tipo}] em ordem. Nulo quando foi um só.';

-- As ausências que pedem entrevista: a mesma regra do gerador.
create or replace function public.absenteismo_entrevista_ausencias(p_tenant uuid, p_user uuid default null)
returns table (id uuid, user_id uuid, d_inicio date, d_fim date)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select l.id, l.user_id,
         coalesce(l.start_date, l.ausencia_inicio, l.occurred_on),
         case when l.end_date is not null then l.end_date
              when l.ausente_ate is not null then l.ausente_ate
              when l.falta_continua then date '9999-12-31'
              else coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) end
    from public.absenteismo_lancamentos l
    join public.absence_types t on t.id = l.absence_type_id
   where l.tenant_id = p_tenant and (p_user is null or l.user_id = p_user)
     and not coalesce(l.importado, false)
     and l.status in ('pendente', 'aprovado') and t.exige_entrevista
     and not (coalesce(l.snap_kind, t.kind) = 'atestado' and l.partial_day);
$function$;

-- Dispensa a entrevista pendente cujo retorno não aconteceu (outro lançamento
-- seguiu a ausência) e devolve a que foi dispensada assim e deixou de ser coberta.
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
                  where a.id <> e.lancamento_id and a.d_inicio <= e.retorno_em and a.d_fim >= e.retorno_em);

  update public.absenteismo_entrevistas e
     set status = 'pendente', motivo_dispensa = null
   where e.tenant_id = p_tenant and (p_user is null or e.user_id = p_user) and e.status = 'dispensada'
     and e.motivo_dispensa = 'A ausência continuou em outro lançamento'
     and exists (select 1 from public.absenteismo_entrevista_ausencias(p_tenant, e.user_id) a where a.id = e.lancamento_id)
     and not exists (select 1 from public.absenteismo_entrevista_ausencias(p_tenant, e.user_id) a
                      where a.id <> e.lancamento_id and a.d_inicio <= e.retorno_em and a.d_fim >= e.retorno_em)
     and exists (select 1 from public.memberships m
                  where m.tenant_id = e.tenant_id and m.user_id = e.user_id and m.is_active);
end;
$function$;

-- Na hora em que o lançamento é gravado, e não só no gerador da manhã seguinte.
create or replace function public.absenteismo_lancamento_segue_entrevista()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if exists (select 1 from public.absenteismo_entrevistas e
              where e.tenant_id = new.tenant_id and e.user_id = new.user_id
                and (e.status = 'pendente'
                     or (e.status = 'dispensada' and e.motivo_dispensa = 'A ausência continuou em outro lançamento'))) then
    perform public.absenteismo_entrevistas_continuadas(new.tenant_id, new.user_id);
  end if;
  return null;
end;
$function$;

drop trigger if exists trg_absenteismo_segue_entrevista on public.absenteismo_lancamentos;
create trigger trg_absenteismo_segue_entrevista
  after insert or update on public.absenteismo_lancamentos
  for each row execute function public.absenteismo_lancamento_segue_entrevista();

create or replace function public.absenteismo_entrevistas_gerar(p_hoje date default null::date)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_hoje date := coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date);
  c record;
  r record;
  v_novas integer := 0;
  v_prazo date;
begin
  for c in select * from public.absenteismo_config where entrevista_desde is not null loop

    update public.absenteismo_entrevistas e
       set status = 'dispensada', motivo_dispensa = 'Lançamento cancelado'
      from public.absenteismo_lancamentos l
     where e.tenant_id = c.tenant_id and e.status = 'pendente' and l.id = e.lancamento_id and l.status = 'cancelado';
    update public.absenteismo_entrevistas e
       set status = 'dispensada', motivo_dispensa = 'Atestado em horas não tem entrevista'
      from public.absenteismo_lancamentos l
      join public.absence_types t on t.id = l.absence_type_id
     where e.tenant_id = c.tenant_id and e.status = 'pendente' and l.id = e.lancamento_id
       and coalesce(l.snap_kind, t.kind) = 'atestado' and l.partial_day;
    update public.absenteismo_entrevistas e
       set status = 'dispensada', motivo_dispensa = 'Colaborador desligado'
     where e.tenant_id = c.tenant_id and e.status = 'pendente'
       and not exists (select 1 from public.memberships m
                        where m.tenant_id = e.tenant_id and m.user_id = e.user_id and m.is_active);
    -- a ausência que seguiu em outro lançamento (16/12/2026)
    perform public.absenteismo_entrevistas_continuadas(c.tenant_id, null);

    for r in
      with recursive base as (
        select l.*, t.name as tipo_nome,
               coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) as d_inicio,
               case when l.end_date is not null then l.end_date
                    when l.ausente_ate is not null then l.ausente_ate
                    when l.falta_continua then date '9999-12-31'
                    else coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) end as d_fim
          from public.absenteismo_lancamentos l
          join public.absence_types t on t.id = l.absence_type_id
         where l.tenant_id = c.tenant_id and not coalesce(l.importado, false)
           and l.status in ('pendente', 'aprovado') and t.exige_entrevista
           and not (coalesce(l.snap_kind, t.kind) = 'atestado' and l.partial_day)
      ),
      -- de cada lançamento para trás: os que terminaram no dia anterior ao
      -- início dele (ou depois), sem a pessoa ter voltado no meio
      cadeia (raiz, user_id, id, d_inicio, d_fim, tipo_nome, passo) as (
        select b.id, b.user_id, b.id, b.d_inicio, b.d_fim, b.tipo_nome, 0 from base b
        union all
        select k.raiz, k.user_id, p.id, p.d_inicio, p.d_fim, p.tipo_nome, k.passo + 1
          from cadeia k
          join base p on p.user_id = k.user_id and p.d_inicio < k.d_inicio and p.d_fim + 1 >= k.d_inicio
         where k.passo < 30
      ),
      resumo as (
        select k.raiz, min(k.d_inicio) as c_inicio, array_agg(distinct k.id) as c_ids,
               count(distinct k.id) as c_n,
               string_agg(distinct k.tipo_nome, ' e ' order by k.tipo_nome) as c_tipos,
               (select jsonb_agg(jsonb_build_object('inicio', x.d_inicio, 'fim', x.d_fim, 'tipo', x.tipo_nome) order by x.d_inicio, x.d_fim)
                  from (select distinct k2.id, k2.d_inicio, k2.d_fim, k2.tipo_nome from cadeia k2 where k2.raiz = k.raiz) x) as c_periodos
          from cadeia k
         group by k.raiz
      )
      select b.*, m.id as membership_id, m.manager_id, m.employee_code,
             coalesce(m.manager_id, b.created_by) as gestor,
             rs.c_inicio, rs.c_n, rs.c_tipos, rs.c_periodos
        from base b
        join public.memberships m on m.tenant_id = b.tenant_id and m.user_id = b.user_id and m.is_active
        join resumo rs on rs.raiz = b.id
       where b.d_fim < date '9999-01-01'
         and b.d_fim + 1 <= v_hoje
         and b.d_fim + 1 >= c.entrevista_desde
         and not exists (select 1 from public.absenteismo_entrevistas e where e.lancamento_id = b.id)
         and not exists (select 1 from base b2
                          where b2.user_id = b.user_id and b2.id <> b.id
                            and b2.d_inicio <= b.d_fim + 1 and b2.d_fim >= b.d_fim + 1)
         -- uma ausência, uma entrevista: a de um lançamento anterior já feita vale
         and not exists (select 1 from public.absenteismo_entrevistas e
                          where e.lancamento_id = any(rs.c_ids) and e.status = 'realizada')
    loop
      insert into public.absenteismo_entrevistas (
        tenant_id, lancamento_id, user_id, gestor_id, inicio, fim, retorno_em, prazo,
        snap_full_name, snap_employee_code, snap_department_name, snap_unit_id, snap_unit_name,
        snap_type_name, snap_gestor_name, periodos)
      values (
        r.tenant_id, r.id, r.user_id, r.gestor, r.c_inicio, r.d_fim, r.d_fim + 1,
        public.absenteismo_entrevista_prazo(r.tenant_id, r.d_fim + 1,
          array(select mu.unit_id from public.membership_units mu where mu.membership_id = r.membership_id)),
        r.snap_full_name, coalesce(r.employee_code, r.snap_employee_code), r.snap_department_name,
        r.snap_unit_id, r.snap_unit_name,
        case when r.c_n > 1 then r.c_tipos else r.tipo_nome end,
        (select full_name from public.profiles where id = r.gestor),
        case when r.c_n > 1 then r.c_periodos end)
      on conflict (lancamento_id) do nothing
      returning prazo into v_prazo;
      if found then
        v_novas := v_novas + 1;
      end if;
      if found and v_prazo >= v_hoje then
        perform public.notify_users_sistema(r.tenant_id, array[r.gestor], 'absenteismo_entrevista',
          'Entrevista de absenteísmo: ' || coalesce(r.snap_full_name, 'colaborador') || ' voltou',
          'Faça a entrevista no sistema da AMBEV e marque como realizada no Manager HUB.');
      end if;
    end loop;

    for r in
      select e.*, (select m.manager_id from public.memberships m
                    where m.tenant_id = e.tenant_id and m.user_id = e.gestor_id and m.is_active) as superior
        from public.absenteismo_entrevistas e
       where e.tenant_id = c.tenant_id and e.status = 'pendente' and e.prazo < v_hoje and e.atraso_avisado_em is null
    loop
      perform public.notify_users_sistema(r.tenant_id, array[r.gestor_id], 'absenteismo_entrevista_atrasada',
        'Entrevista de absenteísmo atrasada: ' || coalesce(r.snap_full_name, 'colaborador'),
        'O prazo era ' || to_char(r.prazo, 'DD/MM') || '. Faça a entrevista no sistema da AMBEV e marque como realizada.');
      if r.superior is not null and r.superior <> r.gestor_id then
        perform public.notify_users_sistema(r.tenant_id, array[r.superior], 'absenteismo_entrevista_atrasada',
          'Entrevista de absenteísmo atrasada na sua equipe',
          coalesce(r.snap_gestor_name, 'O gestor') || ' ainda não fez a entrevista de ' || coalesce(r.snap_full_name, 'colaborador')
            || ' (prazo ' || to_char(r.prazo, 'DD/MM') || ').');
      end if;
      update public.absenteismo_entrevistas set atraso_avisado_em = now() where id = r.id;
    end loop;

    delete from public.notifications n
     where n.tenant_id = c.tenant_id and n.type = 'absenteismo_entrevista_lembrete' and not n.is_read;
    for r in
      select e.gestor_id, count(*) as n
        from public.absenteismo_entrevistas e
       where e.tenant_id = c.tenant_id and e.status = 'pendente' and e.prazo < v_hoje
         and e.atraso_avisado_em < now() - interval '20 hours'
         and e.gestor_id is not null
       group by e.gestor_id
    loop
      perform public.notify_users_sistema(c.tenant_id, array[r.gestor_id], 'absenteismo_entrevista_lembrete',
        case when r.n = 1 then 'Você tem 1 entrevista de absenteísmo atrasada'
             else 'Você tem ' || r.n || ' entrevistas de absenteísmo atrasadas' end,
        'Faça no sistema da AMBEV e marque como realizada em Absenteísmos > Entrevistas.');
    end loop;
  end loop;
  return v_novas;
end;
$function$;

-- A lista da tela e os e-mails levam os períodos.
do $$
declare
  v_def text;
  r record;
begin
  v_def := pg_get_functiondef('public.absenteismo_entrevistas_lista(uuid,date,date)'::regprocedure);
  if (length(v_def) - length(replace(v_def, '''tipo'', e.snap_type_name, ''inicio'', e.inicio,', ''))) / length('''tipo'', e.snap_type_name, ''inicio'', e.inicio,') <> 1 then
    raise exception 'âncora não encontrada uma única vez em absenteismo_entrevistas_lista';
  end if;
  execute replace(v_def, '''tipo'', e.snap_type_name, ''inicio'', e.inicio,',
                         '''tipo'', e.snap_type_name, ''periodos'', e.periodos, ''inicio'', e.inicio,');

  v_def := pg_get_functiondef('public.absenteismo_entrevistas_pegar(text)'::regprocedure);
  for r in
    select * from (values
      ('snap_type_name, snap_gestor_name, inicio, fim, retorno_em, prazo', 'snap_type_name, snap_gestor_name, inicio, fim, retorno_em, prazo, periodos'),
      ('a.retorno_em, a.prazo', 'a.retorno_em, a.prazo, a.periodos'),
      ('''inicio'', v.inicio, ''fim'', v.fim,', '''inicio'', v.inicio, ''fim'', v.fim, ''periodos'', v.periodos,')
    ) as x(ancora, novo)
  loop
    if (length(v_def) - length(replace(v_def, r.ancora, ''))) / length(r.ancora) <> 1 then
      raise exception 'âncora não encontrada uma única vez em absenteismo_entrevistas_pegar: %', r.ancora;
    end if;
    v_def := replace(v_def, r.ancora, r.novo);
  end loop;
  execute v_def;
end $$;

-- o que já estiver pendente com o retorno coberto sai agora
select public.absenteismo_entrevistas_continuadas(c.tenant_id, null)
  from public.absenteismo_config c where c.entrevista_desde is not null;

revoke execute on function public.absenteismo_entrevista_ausencias(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_continuadas(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.absenteismo_lancamento_segue_entrevista() from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_gerar(date) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_pegar(text) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_lista(uuid, date, date) from public, anon;

notify pgrst, 'reload schema';
