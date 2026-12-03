-- Feriado por unidade (LUIZ, 03/12/2026)
--
-- O FERIADO MUNICIPAL BM (Filial) de 08/12 passou reuniões só da Matriz para o
-- dia 09: o calendário valia para a empresa inteira. Agora o feriado pode ser de
-- uma unidade (nulo = todas), e cada área pergunta pelas unidades dela:
--   * reunião: as unidades da reunião. Ela só muda de dia se TODAS estiverem de
--     folga; numa conjunta com só uma de folga, a data fica e o dono é avisado;
--   * férias (art. 134): as unidades da pessoa;
--   * agenda e Tempos e movimentos: as do responsável (na tela);
--   * o que é da empresa (lembrete do de acordo dos chamados): só os de todas.

alter table public.holidays
  add column if not exists unit_id uuid references public.units(id) on delete cascade;

-- a mesma data pode ser feriado de uma unidade e não da outra
alter table public.holidays drop constraint if exists holidays_tenant_id_day_key;
create unique index if not exists holidays_dia_unidade_uk on public.holidays (tenant_id, day, unit_id) nulls not distinct;

create or replace function public.holidays_unidade_da_empresa()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.unit_id is not null and not exists (
    select 1 from public.units u where u.id = new.unit_id and u.tenant_id = new.tenant_id
  ) then
    raise exception 'A unidade escolhida não é desta empresa.';
  end if;
  return new;
end;
$$;

drop trigger if exists holidays_unidade_da_empresa on public.holidays;
create trigger holidays_unidade_da_empresa before insert or update of unit_id, tenant_id on public.holidays
  for each row execute function public.holidays_unidade_da_empresa();

-- O dia é de folga para estas unidades? Nacional e da empresa toda valem
-- sempre; o de uma unidade só conta quando TODAS as pedidas estão de folga.
-- Sem unidade pedida, só os de todas. `p_so_feriado` deixa de fora o dia não
-- trabalhado (é o que o art. 134 das férias olha).
create or replace function public.feriado_nas_unidades(
  p_tenant uuid, p_dia date, p_unidades uuid[] default '{}'::uuid[], p_so_feriado boolean default false)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select public.national_holiday_name(p_dia) is not null
      or exists (
        select 1 from public.holidays h
         where h.tenant_id = p_tenant and h.day = p_dia and h.unit_id is null
           and (not p_so_feriado or h.tipo = 'feriado'))
      or (coalesce(cardinality(p_unidades), 0) > 0 and not exists (
        select 1 from unnest(p_unidades) u(unidade)
         where not exists (
           select 1 from public.holidays h
            where h.tenant_id = p_tenant and h.day = p_dia and h.unit_id = u.unidade
              and (not p_so_feriado or h.tipo = 'feriado'))));
$$;
revoke execute on function public.feriado_nas_unidades(uuid, date, uuid[], boolean) from public, anon;

-- as duas de antes passam a responder pela empresa toda
create or replace function public.is_holiday(p_tenant uuid, p_date date)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select public.feriado_nas_unidades(p_tenant, p_date);
$$;

create or replace function public.is_feriado_legal(p_tenant uuid, p_date date)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select public.feriado_nas_unidades(p_tenant, p_date, '{}'::uuid[], true);
$$;

-- ---------------------------------------------------------------- reuniões

create or replace function public.reuniao_unidades(p_series uuid)
returns uuid[]
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(array_agg(su.unit_id order by su.unit_id), '{}'::uuid[])
    from public.meeting_series_units su where su.series_id = p_series;
$$;
revoke execute on function public.reuniao_unidades(uuid) from public, anon, authenticated;

drop function if exists public.reuniao_dia_util(uuid, date);
create or replace function public.reuniao_dia_util(p_tenant uuid, p_dia date, p_unidades uuid[] default '{}'::uuid[])
returns date
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_dia date := p_dia;
  v_voltas int := 0;
begin
  while v_dia is not null and v_voltas < 15
        and (extract(dow from v_dia) = 0 or public.feriado_nas_unidades(p_tenant, v_dia, p_unidades)) loop
    v_dia := v_dia + 1;
    v_voltas := v_voltas + 1;
  end loop;
  return v_dia;
end;
$$;
revoke execute on function public.reuniao_dia_util(uuid, date, uuid[]) from public, anon, authenticated;

do $do$
declare
  v_def text;
  v_novo text;
begin
  -- agenda: o dia útil é o das unidades da reunião
  v_def := pg_get_functiondef('public.reuniao_agenda(uuid, date, date)'::regprocedure);
  v_novo := replace(v_def,
    $a$    select x.id, x.tenant_id, x.base_date, x.periodicity, x.start_time
      from public.meeting_series x where x.id = p_series$a$,
    $a$    select x.id, x.tenant_id, x.base_date, x.periodicity, x.start_time,
           public.reuniao_unidades(x.id) as unidades
      from public.meeting_series x where x.id = p_series$a$);
  if v_novo = v_def then raise exception 'âncora das unidades da agenda'; end if;
  v_def := v_novo;
  v_novo := replace(v_def, $a$public.reuniao_dia_util(s.tenant_id, d.slot)$a$, $a$public.reuniao_dia_util(s.tenant_id, d.slot, s.unidades)$a$);
  if v_novo = v_def then raise exception 'âncora do dia útil da agenda'; end if;
  execute v_novo;

  -- reservas
  v_def := pg_get_functiondef('public.reuniao_reservar(uuid, boolean)'::regprocedure);
  v_novo := replace(v_def,
    $a$  v_primeiro_texto text;
begin$a$,
    $a$  v_primeiro_texto text;
  v_unidades uuid[] := public.reuniao_unidades(p_series);
begin$a$);
  if v_novo = v_def then raise exception 'âncora das variáveis das reservas'; end if;
  v_def := v_novo;
  v_novo := replace(v_def, $a$public.reuniao_dia_util(s.tenant_id, v_slot)$a$, $a$public.reuniao_dia_util(s.tenant_id, v_slot, v_unidades)$a$);
  if v_novo = v_def then raise exception 'âncora do dia útil das reservas'; end if;
  execute v_novo;

  -- convite da antecipada
  v_def := pg_get_functiondef('public.reuniao_avancar(uuid, boolean)'::regprocedure);
  v_novo := replace(v_def, $a$public.reuniao_dia_util(s.tenant_id, o.slot_on)$a$, $a$public.reuniao_dia_util(s.tenant_id, o.slot_on, public.reuniao_unidades(s.id))$a$);
  if v_novo = v_def then raise exception 'âncora do dia útil ao avançar'; end if;
  execute v_novo;
end;
$do$;
revoke execute on function public.reuniao_agenda(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.reuniao_reservar(uuid, boolean) from public, anon;
revoke execute on function public.reuniao_avancar(uuid, boolean) from public, anon, authenticated;

-- "Em 26/07 a FILIAL está de folga (FERIADO MUNICIPAL BM)." Só quando parte das
-- unidades da reunião folga: se todas folgam, a reunião já mudou de dia.
create or replace function public.reuniao_texto_folga(p_series uuid, p_dia date)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  with u as (
    select unnest(public.reuniao_unidades(p_series)) as unidade
  ),
  folga as (
    select x.name as unidade, string_agg(h.name, ', ' order by h.name) as feriados
      from u
      join public.holidays h on h.unit_id = u.unidade and h.day = p_dia
      join public.units x on x.id = u.unidade
     group by x.name
  )
  select case
    when (select count(*) from folga) between 1 and (select count(*) from u) - 1
    then 'Em ' || to_char(p_dia, 'DD/MM') || ' '
         || (select string_agg(case when (select count(*) from folga) = 1 then 'a ' else '' end
                               || f.unidade || ' (' || f.feriados || ')', ' e ' order by f.unidade) from folga f)
         || case when (select count(*) from folga) = 1 then ' está de folga.' else ' estão de folga.' end
         || ' A reunião continua marcada para as outras unidades.'
  end;
$$;
revoke execute on function public.reuniao_texto_folga(uuid, date) from public, anon, authenticated;

-- Para a tela, ao salvar: a próxima cai na folga de alguma unidade?
create or replace function public.reuniao_folga_da_proxima(p_series uuid)
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  s public.meeting_series;
begin
  select * into s from public.meeting_series x where x.id = p_series and x.deleted_at is null;
  if s.id is null or s.next_date is null then
    return null;
  end if;
  if not coalesce(public.pode_editar_serie(s.id), false) and not coalesce(public.pode_operar_serie(s), false) then
    return null;
  end if;
  return public.reuniao_texto_folga(s.id, s.next_date);
end;
$$;
revoke execute on function public.reuniao_folga_da_proxima(uuid) from public, anon;

-- Um aviso por reunião e data: a rotina da noite olha a semana seguinte.
create table if not exists public.meeting_avisos_folga (
  series_id uuid not null references public.meeting_series(id) on delete cascade,
  dia date not null,
  avisado_em timestamptz not null default now(),
  primary key (series_id, dia)
);
alter table public.meeting_avisos_folga enable row level security;
revoke all on table public.meeting_avisos_folga from public, anon, authenticated;

create or replace function public.reuniao_avisar_folgas()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_texto text;
  v_novo boolean;
begin
  for r in
    select s.id, s.tenant_id, s.name, s.owner_user_id, s.next_date
      from public.meeting_series s
     where s.is_active and s.deleted_at is null and s.owner_user_id is not null
       and s.next_date between v_hoje and v_hoje + 7
  loop
    v_texto := public.reuniao_texto_folga(r.id, r.next_date);
    continue when v_texto is null;
    v_novo := null;
    insert into public.meeting_avisos_folga (series_id, dia) values (r.id, r.next_date)
    on conflict do nothing
    returning true into v_novo;
    continue when v_novo is null;
    perform public.notify_users_sistema(
      r.tenant_id, array[r.owner_user_id], 'reuniao_folga',
      'Unidade de folga na reunião: ' || r.name,
      v_texto || ' Se for melhor, mude a data em Reuniões.'
    );
  end loop;
  delete from public.meeting_avisos_folga a where a.dia < v_hoje - 30;
end;
$$;
revoke execute on function public.reuniao_avisar_folgas() from public, anon, authenticated;

create or replace function public.topup_all_series_bookings()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
begin
  for r in
    select s.id, s.auto_book from public.meeting_series s
     where s.is_active and s.deleted_at is null and s.base_date is not null
  loop
    begin
      if r.auto_book then
        perform public.reuniao_reservar(r.id, true);
      else
        perform public.reuniao_recalcular_proxima(r.id);
      end if;
    exception when others then
      raise warning 'topup_all_series_bookings %: %', r.id, sqlerrm;
    end;
  end loop;
  begin
    perform public.reuniao_avisar_folgas();
  exception when others then
    raise warning 'reuniao_avisar_folgas: %', sqlerrm;
  end;
end;
$$;
revoke execute on function public.topup_all_series_bookings() from public, anon, authenticated;

-- ---------------------------------------------------------------- férias

do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.ferias_validar_periodos(uuid, uuid, jsonb, date, uuid, boolean)'::regprocedure);
  v_novo := replace(v_def,
    $a$  j int;
begin$a$,
    $a$  j int;
  -- art. 134: o feriado da unidade da pessoa
  v_unidades uuid[];
begin$a$);
  if v_novo = v_def then raise exception 'âncora das variáveis das férias'; end if;
  v_def := v_novo;
  v_novo := replace(v_def,
    $a$  v_n := coalesce(jsonb_array_length(p_periodos), 0);$a$,
    $a$  v_unidades := array(
    select mu.unit_id from public.memberships m
      join public.membership_units mu on mu.membership_id = m.id
     where m.tenant_id = p_tenant and m.user_id = p_user);
  v_n := coalesce(jsonb_array_length(p_periodos), 0);$a$);
  if v_novo = v_def then raise exception 'âncora do início das férias'; end if;
  v_def := v_novo;
  v_novo := regexp_replace(v_def, $a$public\.is_feriado_legal\(p_tenant, ([^)]+)\)$a$,
                           $a$public.feriado_nas_unidades(p_tenant, \1, v_unidades, true)$a$, 'g');
  if v_novo = v_def or v_novo like '%is_feriado_legal%' then raise exception 'âncora do feriado das férias'; end if;
  execute v_novo;
end;
$do$;
revoke execute on function public.ferias_validar_periodos(uuid, uuid, jsonb, date, uuid, boolean) from public, anon, authenticated;

notify pgrst, 'reload schema';
