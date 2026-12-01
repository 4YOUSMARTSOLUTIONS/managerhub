-- Reuniões: uma sala por unidade e datas pelo dia previsto (LUIZ, 01/12/2026)
--
-- 1. SALAS. Uma reunião de matriz e filial ocupa uma sala em cada unidade, mas
--    continua sendo uma só (ata, presença, ações, convite). `room_ids` guarda as
--    salas; `room_id` segue como a principal (sempre a primeira da lista), para
--    quem ainda só conhece uma. `meeting_reservas` é interna: uma linha por sala
--    ocupada, e é nela que mora a trava de horário (antes, em `meetings`, só
--    cabia uma sala).
--
-- 2. DATAS. Antes a próxima reunião contava a partir do dia em que a última
--    ACONTECEU, e a sala e o convite seguiam o dia PREVISTO: um atraso separava
--    os três. Agora a conta parte de `base_date` (a data que a pessoa informou):
--      * slot     = a data da conta (todo dia 25, toda terça);
--      * previsto = o slot, ou o dia útil seguinte em domingo, feriado ou dia
--                   não trabalhado;
--      * dia      = o previsto, ou o dia para onde a reserva foi movida.
--    `last_slot` e `last_held_on` dizem qual foi a última feita, e a próxima é a
--    primeira depois dela. Editar a "Próxima reunião" muda a base.
--    Em `meetings`, `series_slot` passa a ser sempre o slot (o RECURRENCE-ID do
--    convite), e não mais a data já adiantada pelo feriado.

-- ---------------------------------------------------------------- colunas

alter table public.meetings
  add column if not exists room_ids uuid[] not null default '{}',
  -- salas previstas que já estavam ocupadas quando a reserva foi feita
  add column if not exists salas_faltando uuid[] not null default '{}';

alter table public.meeting_series
  add column if not exists room_ids uuid[] not null default '{}',
  add column if not exists base_date date,
  add column if not exists last_slot date,
  add column if not exists last_held_on date,
  -- só quando a próxima foi movida para outro horário
  add column if not exists next_time time without time zone;

alter table public.meeting_occurrences
  add column if not exists room_ids uuid[] not null default '{}',
  -- qual data da agenda esta reunião cumpriu (nulo = reunião a mais)
  add column if not exists slot_on date,
  -- ao antecipar, a pessoa escolheu uma próxima data fora da agenda, ou outro horário
  add column if not exists next_choice date,
  add column if not exists next_choice_time time without time zone;

-- sem os gatilhos: o preenchimento não é mudança de ninguém e não vai para o log
alter table public.meetings disable trigger user;
alter table public.meeting_series disable trigger user;
alter table public.meeting_occurrences disable trigger user;

update public.meetings set room_ids = array[room_id] where room_id is not null and room_ids = '{}';
update public.meeting_series set room_ids = array[room_id] where room_id is not null and room_ids = '{}';
update public.meeting_occurrences set room_ids = array[room_id] where room_id is not null and room_ids = '{}';
update public.meeting_series set base_date = next_date where base_date is null;

alter table public.meetings enable trigger user;
alter table public.meeting_series enable trigger user;
alter table public.meeting_occurrences enable trigger user;

-- ---------------------------------------------------------------- tabelas internas

-- Sem FK para `rooms` de propósito: com as duas, o PostgREST veria `meetings` e
-- `rooms` ligadas por dois caminhos, e todo `rooms(...)` passaria a falhar.
create table if not exists public.meeting_reservas (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  room_id uuid not null,
  periodo tstzrange not null,
  primary key (meeting_id, room_id),
  constraint meeting_reservas_sem_conflito exclude using gist (room_id with =, periodo with &&)
);
alter table public.meeting_reservas enable row level security;
revoke all on table public.meeting_reservas from public, anon, authenticated;

-- Como estava cada reserva que o início da reunião usou ou liberou: cancelar a
-- reunião devolve tudo. Fica fora de `meeting_occurrences` porque lá quem vê a
-- reunião também escreve.
create table if not exists public.meeting_occurrence_reservas (
  id bigint generated always as identity primary key,
  occurrence_id uuid not null references public.meeting_occurrences(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  antes jsonb not null,
  unique (occurrence_id, meeting_id)
);
create index if not exists meeting_occurrence_reservas_meeting_idx on public.meeting_occurrence_reservas (meeting_id);
alter table public.meeting_occurrence_reservas enable row level security;
revoke all on table public.meeting_occurrence_reservas from public, anon, authenticated;

-- Convites que ficaram com data diferente da agenda: de uma data só
-- (`meeting_id`) ou da reunião inteira (nulo).
create table if not exists public.meeting_convites_datas (
  id bigint generated always as identity primary key,
  series_id uuid not null references public.meeting_series(id) on delete cascade,
  meeting_id uuid references public.meetings(id) on delete cascade,
  tentativas integer not null default 0,
  criado_em timestamptz not null default now(),
  unique nulls not distinct (series_id, meeting_id)
);
create index if not exists meeting_convites_datas_meeting_idx on public.meeting_convites_datas (meeting_id);
alter table public.meeting_convites_datas enable row level security;
revoke all on table public.meeting_convites_datas from public, anon, authenticated;

-- ---------------------------------------------------------------- salas

-- "Principal · MATRIZ" quando a empresa tem mais de uma unidade
create or replace function public.reuniao_nome_sala(p_sala uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select r.name || case
           when u.name is not null
            and (select count(*) from public.units x where x.tenant_id = r.tenant_id) > 1
           then ' · ' || u.name
           else '' end
    from public.rooms r
    left join public.units u on u.id = r.unit_id
   where r.id = p_sala;
$$;
revoke execute on function public.reuniao_nome_sala(uuid) from public, anon, authenticated;

-- Quem está no caminho, uma frase por sala. Reunião privada: só o horário.
create or replace function public.reuniao_texto_conflito(
  p_meeting uuid, p_salas uuid[], p_ini timestamptz, p_fim timestamptz)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select string_agg(
           'A sala ' || c.sala || ' já está reservada '
           || case when c.ini::date = c.fim::date
                then 'em ' || to_char(c.ini, 'DD/MM') || ', das ' || to_char(c.ini, 'HH24:MI') || ' às ' || to_char(c.fim, 'HH24:MI')
                else 'de ' || to_char(c.ini, 'DD/MM HH24:MI') || ' a ' || to_char(c.fim, 'DD/MM HH24:MI')
              end
           || coalesce(', para ' || c.titulo, '') || '.',
           ' ' order by c.sala)
    from (
      select distinct on (x.room_id)
             public.reuniao_nome_sala(x.room_id) as sala,
             m.starts_at at time zone 'America/Sao_Paulo' as ini,
             m.ends_at at time zone 'America/Sao_Paulo' as fim,
             case when coalesce(s.is_private, false) then null else m.title end as titulo
        from public.meeting_reservas x
        join public.meetings m on m.id = x.meeting_id
        left join public.meeting_series s on s.id = m.series_id
       where x.room_id = any(p_salas)
         and x.meeting_id is distinct from p_meeting
         and x.periodo && tstzrange(p_ini, p_fim)
       order by x.room_id, lower(x.periodo)
    ) c;
$$;
revoke execute on function public.reuniao_texto_conflito(uuid, uuid[], timestamptz, timestamptz) from public, anon, authenticated;

-- As salas da lista que estão livres no período, na mesma ordem.
create or replace function public.reuniao_salas_livres(
  p_meeting uuid, p_salas uuid[], p_ini timestamptz, p_fim timestamptz)
returns uuid[]
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(array_agg(t.sala order by t.ordem), '{}'::uuid[])
    from unnest(p_salas) with ordinality t(sala, ordem)
   where exists (select 1 from public.rooms r where r.id = t.sala)
     and not exists (
       select 1 from public.meeting_reservas x
        where x.room_id = t.sala
          and x.meeting_id is distinct from p_meeting
          and x.periodo && tstzrange(p_ini, p_fim)
     );
$$;
revoke execute on function public.reuniao_salas_livres(uuid, uuid[], timestamptz, timestamptz) from public, anon, authenticated;

-- Mantém `room_ids` e `room_id` juntos e confere as salas, venha a escrita de
-- onde vier (RPC, tela antiga ou sala excluída).
create or replace function public.reuniao_normalizar_salas()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  new.room_ids := coalesce(new.room_ids, '{}'::uuid[]);

  if tg_op = 'INSERT' then
    if cardinality(new.room_ids) = 0 and new.room_id is not null then
      new.room_ids := array[new.room_id];
    end if;
  elsif new.room_ids = old.room_ids and new.room_id is distinct from old.room_id then
    -- quem só conhece a principal troca só ela: as salas das outras unidades ficam
    new.room_ids := array_remove(new.room_ids, old.room_id);
    if new.room_id is not null then
      new.room_ids := array[new.room_id] || array_remove(new.room_ids, new.room_id);
    end if;
  end if;

  new.room_ids := (
    select coalesce(array_agg(x.sala order by x.ordem), '{}'::uuid[])
      from (
        select t.sala, min(t.ordem) as ordem
          from unnest(new.room_ids) with ordinality t(sala, ordem)
         where t.sala is not null
         group by t.sala
      ) x
  );
  new.room_id := new.room_ids[1];

  if cardinality(new.room_ids) > 0 and (tg_op = 'INSERT' or new.room_ids is distinct from old.room_ids) then
    if exists (
      select 1 from unnest(new.room_ids) t(sala)
       where not exists (select 1 from public.rooms r where r.id = t.sala and r.tenant_id = new.tenant_id)
    ) then
      raise exception 'Sala inválida.';
    end if;
    if exists (
      select 1 from public.rooms r
       where r.id = any(new.room_ids) and r.unit_id is not null
       group by r.unit_id having count(*) > 1
    ) then
      raise exception 'Escolha só uma sala por unidade.';
    end if;
  end if;

  if tg_table_name = 'meetings' then
    -- reserva editada à mão: quem cuida da sala agora é a pessoa
    if new.series_detached then
      new.salas_faltando := '{}'::uuid[];
    end if;
  end if;

  return new;
end;
$$;
revoke execute on function public.reuniao_normalizar_salas() from public, anon, authenticated;

drop trigger if exists meetings_normalizar_salas on public.meetings;
create trigger meetings_normalizar_salas before insert or update on public.meetings
  for each row execute function public.reuniao_normalizar_salas();
drop trigger if exists meeting_series_normalizar_salas on public.meeting_series;
create trigger meeting_series_normalizar_salas before insert or update on public.meeting_series
  for each row execute function public.reuniao_normalizar_salas();
drop trigger if exists meeting_occurrences_normalizar_salas on public.meeting_occurrences;
create trigger meeting_occurrences_normalizar_salas before insert or update on public.meeting_occurrences
  for each row execute function public.reuniao_normalizar_salas();

-- `room_id` tem FK; a lista não. Sala excluída sai das listas em que não era a principal.
create or replace function public.rooms_sair_das_reunioes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.meetings set room_ids = array_remove(room_ids, old.id) where old.id = any(room_ids);
  update public.meetings set salas_faltando = array_remove(salas_faltando, old.id) where old.id = any(salas_faltando);
  update public.meeting_series set room_ids = array_remove(room_ids, old.id) where old.id = any(room_ids);
  update public.meeting_occurrences set room_ids = array_remove(room_ids, old.id) where old.id = any(room_ids);
  return null;
end;
$$;
revoke execute on function public.rooms_sair_das_reunioes() from public, anon, authenticated;

drop trigger if exists rooms_sair_das_reunioes on public.rooms;
create trigger rooms_sair_das_reunioes after delete on public.rooms
  for each row execute function public.rooms_sair_das_reunioes();

-- Refaz as salas ocupadas da reunião a cada mudança de sala, horário ou situação.
-- O conflito já sai explicado; a trava da tabela cobre duas gravações ao mesmo tempo.
create or replace function public.meeting_reservas_sincronizar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_texto text;
begin
  if tg_op = 'UPDATE' then
    if new.room_ids = old.room_ids and new.starts_at = old.starts_at and new.ends_at = old.ends_at
       and (new.status = 'cancelled') = (old.status = 'cancelled') then
      return null;
    end if;
    delete from public.meeting_reservas x where x.meeting_id = new.id;
  end if;

  if new.status <> 'cancelled' and cardinality(new.room_ids) > 0 then
    v_texto := public.reuniao_texto_conflito(new.id, new.room_ids, new.starts_at, new.ends_at);
    if v_texto is not null then
      raise exception using errcode = '23P01', message = v_texto || ' Escolha outra sala ou outro horário.';
    end if;
    begin
      insert into public.meeting_reservas (meeting_id, room_id, periodo)
      select new.id, t.sala, tstzrange(new.starts_at, new.ends_at)
        from unnest(new.room_ids) t(sala);
    exception when exclusion_violation then
      raise exception using errcode = '23P01',
        message = 'A sala acabou de ser reservada por outra pessoa. Atualize a tela e tente de novo.';
    end;
  end if;
  return null;
end;
$$;
revoke execute on function public.meeting_reservas_sincronizar() from public, anon, authenticated;

insert into public.meeting_reservas (meeting_id, room_id, periodo)
select m.id, t.sala, tstzrange(m.starts_at, m.ends_at)
  from public.meetings m
  cross join lateral unnest(m.room_ids) t(sala)
 where m.status <> 'cancelled'
on conflict do nothing;

drop trigger if exists meetings_reservas on public.meetings;
create trigger meetings_reservas after insert or update on public.meetings
  for each row execute function public.meeting_reservas_sincronizar();

-- a trava antiga só enxergava a sala principal
alter table public.meetings drop constraint if exists meetings_no_overlap;

-- ---------------------------------------------------------------- datas

-- Domingo, feriado e dia não trabalhado passam para o próximo dia útil.
create or replace function public.reuniao_dia_util(p_tenant uuid, p_dia date)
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
        and (extract(dow from v_dia) = 0 or public.is_holiday(p_tenant, v_dia)) loop
    v_dia := v_dia + 1;
    v_voltas := v_voltas + 1;
  end loop;
  return v_dia;
end;
$$;
revoke execute on function public.reuniao_dia_util(uuid, date) from public, anon, authenticated;

-- As datas da conta, sem feriado. No mês sem o dia 31, cai no último dia e
-- depois volta: a conta sempre parte da base, nunca da data anterior.
create or replace function public.reuniao_slots(
  p_base date, p_periodicidade public.meeting_periodicity, p_de date, p_ate date)
returns setof date
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  v_dias int := case p_periodicidade when 'diaria' then 1 when 'semanal' then 7 when 'quinzenal' then 14 end;
  v_meses int := case p_periodicidade
    when 'mensal' then 1 when 'bimestral' then 2 when 'trimestral' then 3 when 'semestral' then 6 when 'anual' then 12 end;
  k int := 0;
  v_dia date;
begin
  if p_base is null or p_de is null or p_ate is null or (v_dias is null and v_meses is null) then
    return;
  end if;
  if p_de > p_base then
    if v_dias is not null then
      k := (p_de - p_base) / v_dias;
    else
      k := greatest(0, ((extract(year from p_de) - extract(year from p_base)) * 12
                        + extract(month from p_de) - extract(month from p_base))::int / v_meses - 1);
    end if;
  end if;
  loop
    v_dia := case when v_dias is not null then p_base + k * v_dias
                  else (p_base + make_interval(months => k * v_meses))::date end;
    exit when v_dia > p_ate;
    if v_dia >= p_de then
      return next v_dia;
    end if;
    k := k + 1;
  end loop;
end;
$$;
revoke execute on function public.reuniao_slots(date, public.meeting_periodicity, date, date) from public, anon, authenticated;

-- A agenda da reunião entre duas datas. Quando duas datas caem no mesmo dia útil
-- (na diária, o domingo e a segunda), vale a última. Reserva movida ou cancelada
-- manda na data dela.
create or replace function public.reuniao_agenda(p_series uuid, p_de date, p_ate date)
returns table (slot date, previsto date, dia date, hora time, meeting_id uuid, cancelada boolean, movida boolean)
language sql
stable
security definer
set search_path to 'public'
as $$
  with s as (
    select x.id, x.tenant_id, x.base_date, x.periodicity, x.start_time
      from public.meeting_series x where x.id = p_series
  ),
  previstos as (
    -- a folga de 16 dias evita cortar ao meio duas datas que caem no mesmo dia
    select d.slot, public.reuniao_dia_util(s.tenant_id, d.slot) as previsto
      from s cross join lateral public.reuniao_slots(s.base_date, s.periodicity, p_de, p_ate + 16) as d(slot)
  ),
  unicos as (
    select distinct on (p.previsto) p.slot, p.previsto
      from previstos p
     where p.previsto <= p_ate
     order by p.previsto, p.slot desc
  )
  select u.slot, u.previsto,
         case when r.movida then r.dia else u.previsto end,
         case when r.movida then r.hora else s.start_time end,
         r.id,
         coalesce(r.cancelada, false),
         coalesce(r.movida, false)
    from unicos u
    cross join s
    left join lateral (
      select m.id,
             m.status = 'cancelled' as cancelada,
             m.series_detached and m.status <> 'cancelled' as movida,
             (m.starts_at at time zone 'America/Sao_Paulo')::date as dia,
             (m.starts_at at time zone 'America/Sao_Paulo')::time as hora
        from public.meetings m
       where m.series_id = s.id
         and m.series_slot is not null
         and (m.series_slot at time zone 'America/Sao_Paulo')::date = u.slot
       order by (m.status = 'cancelled'), m.created_at desc
       limit 1
    ) r on true
   order by u.slot;
$$;
revoke execute on function public.reuniao_agenda(uuid, date, date) from public, anon, authenticated;

-- A primeira data depois de um slot e de um dia (nulos = desde o começo).
create or replace function public.reuniao_proxima_apos(p_series uuid, p_slot date, p_dia date)
returns table (slot date, dia date, hora time, meeting_id uuid)
language sql
stable
security definer
set search_path to 'public'
as $$
  select a.slot, a.dia, a.hora, a.meeting_id
    from public.meeting_series s
    cross join lateral public.reuniao_agenda(
      s.id,
      greatest(s.base_date, p_slot + 1),
      greatest(s.base_date, p_slot, p_dia)
        + case s.periodicity when 'diaria' then 90 when 'semanal' then 200 when 'quinzenal' then 400 else 1200 end
    ) a
   where s.id = p_series
     and not a.cancelada
     and (p_dia is null or a.dia > p_dia)
   order by a.dia, a.slot desc
   limit 1;
$$;
revoke execute on function public.reuniao_proxima_apos(uuid, date, date) from public, anon, authenticated;

-- Grava na reunião a próxima data da agenda.
create or replace function public.reuniao_recalcular_proxima(p_series uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_dia date;
  v_hora time;
begin
  select n.dia, n.hora into v_dia, v_hora
    from public.meeting_series s
    cross join lateral public.reuniao_proxima_apos(s.id, s.last_slot, s.last_held_on) n
   where s.id = p_series and s.deleted_at is null
     and s.base_date is not null and s.periodicity <> 'sob_demanda';
  if v_dia is null then
    return;
  end if;
  update public.meeting_series s
     set next_date = v_dia,
         next_time = case when v_hora is distinct from s.start_time then v_hora end
   where s.id = p_series
     and (s.next_date is distinct from v_dia
          or s.next_time is distinct from case when v_hora is distinct from s.start_time then v_hora end);
end;
$$;
revoke execute on function public.reuniao_recalcular_proxima(uuid) from public, anon, authenticated;

-- Reserva de uma data movida, cancelada ou excluída em Salas: a "Próxima
-- reunião" acompanha. As rotinas daqui recalculam sozinhas no fim.
create or replace function public.reuniao_reserva_mudou()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if coalesce(current_setting('app.reunioes_rotina', true), '') = '1'
     or old.series_id is null or old.series_slot is null then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if new.starts_at = old.starts_at and new.status = old.status and new.series_detached = old.series_detached then
      return null;
    end if;
  end if;
  perform public.reuniao_recalcular_proxima(old.series_id);
  return null;
end;
$$;
revoke execute on function public.reuniao_reserva_mudou() from public, anon, authenticated;

drop trigger if exists meetings_proxima_reuniao on public.meetings;
create trigger meetings_proxima_reuniao after update or delete on public.meetings
  for each row execute function public.reuniao_reserva_mudou();

-- ---------------------------------------------------------------- reserva automática

-- Cria e acerta as reservas futuras. Sala ocupada numa data não derruba a
-- reserva: ficam as salas livres, e o dono é avisado das datas novas sem sala.
-- Mudar sala, duração ou nome acerta as já criadas, menos as editadas uma a uma.
-- Devolve as datas em que falta sala: [{"dia", "texto"}].
create or replace function public.reuniao_reservar(p_series uuid, p_rotina boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.meeting_series;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ate date;
  v_dur interval;
  v_slots date[];
  v_slot date;
  v_previsto date;
  v_ini timestamptz;
  v_fim timestamptz;
  v_slot_em timestamptz;
  v_id uuid;
  v_status public.meeting_status;
  v_destacada boolean;
  v_inicio_atual timestamptz;
  v_faltava uuid[];
  v_livres uuid[];
  v_falta uuid[];
  v_texto text;
  v_linhas int;
  v_datas_mudaram boolean := false;
  v_todas jsonb := '[]'::jsonb;
  v_novas text[] := '{}';
  v_primeiro_texto text;
begin
  select * into s from public.meeting_series x where x.id = p_series;
  if s.id is null then
    return '[]'::jsonb;
  end if;
  if auth.uid() is not null
     and not coalesce(public.pode_operar_serie(s), false)
     and not coalesce(public.pode_editar_serie(s.id), false) then
    return '[]'::jsonb;
  end if;

  perform pg_advisory_xact_lock(hashtext('series_bookings:' || p_series::text));
  perform set_config('app.reunioes_rotina', '1', true);

  if not s.is_active or s.deleted_at is not null or not coalesce(s.auto_book, false)
     or s.base_date is null or s.start_time is null or s.periodicity = 'sob_demanda' then
    delete from public.meetings m
     where m.series_id = p_series and m.series_slot is not null and not m.series_detached
       and m.status = 'scheduled' and m.starts_at > now();
    perform set_config('app.reunioes_rotina', '', true);
    perform public.reuniao_recalcular_proxima(p_series);
    return '[]'::jsonb;
  end if;

  v_ate := case when s.periodicity = 'diaria' then (v_hoje + interval '1 month')::date
                else (v_hoje + interval '12 months')::date end;
  v_dur := make_interval(mins => coalesce(s.duration_min, 60) * case when s.duration_unit = 'h' then 60 else 1 end);
  if v_dur <= interval '0' then
    v_dur := interval '60 minutes';
  end if;

  v_slots := array(
    select a.slot
      from public.reuniao_agenda(p_series, greatest(s.base_date, s.last_slot + 1), v_ate) a
     where not a.cancelada and not a.movida
       and a.previsto >= v_hoje
       and (s.last_held_on is null or a.previsto > s.last_held_on)
     order by a.slot
  );

  delete from public.meetings m
   where m.series_id = p_series and m.series_slot is not null and not m.series_detached
     and m.status = 'scheduled' and m.starts_at > now()
     and not ((m.series_slot at time zone 'America/Sao_Paulo')::date = any(v_slots));
  get diagnostics v_linhas = row_count;
  v_datas_mudaram := v_linhas > 0;

  foreach v_slot in array v_slots loop
    v_previsto := public.reuniao_dia_util(s.tenant_id, v_slot);
    v_ini := (v_previsto + s.start_time) at time zone 'America/Sao_Paulo';
    v_fim := v_ini + v_dur;
    v_slot_em := (v_slot + s.start_time) at time zone 'America/Sao_Paulo';

    v_id := null;
    v_faltava := '{}'::uuid[];
    select m.id, m.status, m.series_detached, m.starts_at, m.salas_faltando
      into v_id, v_status, v_destacada, v_inicio_atual, v_faltava
      from public.meetings m
     where m.series_id = p_series and m.series_slot is not null
       and (m.series_slot at time zone 'America/Sao_Paulo')::date = v_slot
     order by (m.status = 'cancelled'), m.created_at desc
     limit 1;

    if v_id is null then
      continue when v_fim <= now();
    else
      continue when v_status <> 'scheduled' or v_destacada or v_inicio_atual <= now();
      if v_inicio_atual is distinct from v_ini then
        v_datas_mudaram := true;
      end if;
    end if;

    -- a segunda volta só acontece se outra reserva entrar no meio do caminho
    for v_volta in 1..2 loop
      begin
        v_livres := case when v_volta = 1 then public.reuniao_salas_livres(v_id, s.room_ids, v_ini, v_fim) else '{}'::uuid[] end;
        v_falta := array(select t.sala from unnest(s.room_ids) t(sala) where not (t.sala = any(v_livres)));
        v_texto := case when cardinality(v_falta) > 0
          then coalesce(public.reuniao_texto_conflito(v_id, v_falta, v_ini, v_fim), 'A sala já está reservada.') end;

        if v_id is null then
          insert into public.meetings (
            tenant_id, title, description, room_ids, salas_faltando, organizer_id, created_by,
            starts_at, ends_at, series_id, series_slot, status
          ) values (
            s.tenant_id, s.name, s.objetivo, v_livres, v_falta, s.owner_user_id, s.owner_user_id,
            v_ini, v_fim, p_series, v_slot_em, 'scheduled'
          ) returning id into v_id;
          insert into public.meeting_participants (meeting_id, user_id)
          select v_id, p.user_id from public.meeting_series_participants p where p.series_id = p_series
          on conflict do nothing;
        else
          update public.meetings m
             set title = s.name, description = s.objetivo, room_ids = v_livres, salas_faltando = v_falta,
                 organizer_id = s.owner_user_id, created_by = s.owner_user_id,
                 starts_at = v_ini, ends_at = v_fim, series_slot = v_slot_em
           where m.id = v_id
             and (m.title, m.description, m.room_ids, m.salas_faltando, m.organizer_id, m.created_by,
                  m.starts_at, m.ends_at, m.series_slot)
                 is distinct from
                 (s.name, s.objetivo, v_livres, v_falta, s.owner_user_id, s.owner_user_id,
                  v_ini, v_fim, v_slot_em);
        end if;
        exit;
      exception when exclusion_violation then
        if v_volta = 2 then raise; end if;
        -- a inclusão desta volta foi desfeita junto
        select m.id into v_id from public.meetings m where m.id = v_id;
      end;
    end loop;

    if cardinality(v_falta) > 0 then
      v_todas := v_todas || jsonb_build_object('dia', v_previsto, 'texto', v_texto);
      if not (v_falta <@ coalesce(v_faltava, '{}'::uuid[])) then
        v_novas := v_novas || to_char(v_previsto, 'DD/MM/YYYY');
        v_primeiro_texto := coalesce(v_primeiro_texto, v_texto);
      end if;
    end if;
  end loop;

  perform set_config('app.reunioes_rotina', '', true);
  perform public.reuniao_recalcular_proxima(p_series);

  -- quem está salvando já vê na tela
  if cardinality(v_novas) > 0 and s.owner_user_id is not null and s.owner_user_id is distinct from auth.uid() then
    perform public.notify_users_sistema(
      s.tenant_id, array[s.owner_user_id], 'reuniao_sem_sala',
      'Reunião com data sem sala: ' || s.name,
      case when cardinality(v_novas) = 1 then 'Falta sala em ' || v_novas[1] || '. '
           else 'Falta sala em ' || array_to_string(v_novas[1:3], ', ')
                || case when cardinality(v_novas) > 3 then ' e em mais ' || (cardinality(v_novas) - 3) || ' datas' else '' end
                || '. ' end
      || v_primeiro_texto || ' Abra a reserva em Salas de reuniões para escolher outra sala ou outro horário.'
    );
  end if;

  -- um feriado novo mudou a data de madrugada: o convite precisa acompanhar
  -- (ao salvar, a tela já reenvia o convite)
  if p_rotina and v_datas_mudaram then
    insert into public.meeting_convites_datas (series_id) values (p_series) on conflict do nothing;
  end if;

  return v_todas;
end;
$$;
revoke execute on function public.reuniao_reservar(uuid, boolean) from public, anon;

create or replace function public.sync_series_bookings(p_series uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- a guarda mora em reuniao_reservar
  perform public.reuniao_reservar(p_series);
end;
$$;
revoke execute on function public.sync_series_bookings(uuid) from public, anon;

-- Toda noite: estende as reservas, pega a sala que vagou e segue feriado novo.
-- O erro de uma reunião não para as outras.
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
end;
$$;
revoke execute on function public.topup_all_series_bookings() from public, anon, authenticated;

-- ---------------------------------------------------------------- convite

create or replace function public.reuniao_convite_pendente(p_series uuid, p_meeting uuid)
returns void
language sql
security definer
set search_path to 'public'
as $$
  insert into public.meeting_convites_datas (series_id, meeting_id) values (p_series, p_meeting)
  on conflict (series_id, meeting_id) do update set tentativas = 0, criado_em = now();
$$;
revoke execute on function public.reuniao_convite_pendente(uuid, uuid) from public, anon, authenticated;

-- O que o convite recorrente precisa para bater com a agenda: onde a repetição
-- começa e termina, as datas que não acontecem e as que mudaram de dia, horário
-- ou sala. Só o servidor lê.
create or replace function public.reuniao_convite_dados(p_series uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  s public.meeting_series;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_de date;
  v_ate date;
  v_dur interval;
  v_validos date[];
  v_primeiro date;
  v_ultimo date;
  v_excluidas jsonb;
  v_excecoes jsonb;
begin
  select * into s from public.meeting_series x where x.id = p_series;
  if s.id is null or s.base_date is null or s.start_time is null or s.periodicity = 'sob_demanda' then
    return null;
  end if;
  v_dur := make_interval(mins => coalesce(s.duration_min, 60) * case when s.duration_unit = 'h' then 60 else 1 end);
  if v_dur <= interval '0' then
    v_dur := interval '60 minutes';
  end if;
  v_de := greatest(s.base_date, s.last_slot + 1);
  v_ate := greatest(
    case when s.periodicity = 'diaria' then (v_hoje + interval '1 month')::date else (v_hoje + interval '12 months')::date end,
    s.next_date
  );

  v_validos := array(
    select a.slot from public.reuniao_agenda(p_series, v_de, v_ate) a
     where not a.cancelada and (s.last_held_on is null or a.dia > s.last_held_on)
     order by a.slot
  );
  if cardinality(v_validos) = 0 then
    return null;
  end if;
  v_primeiro := v_validos[1];
  v_ultimo := v_validos[cardinality(v_validos)];

  select coalesce(jsonb_agg((d.slot + s.start_time) at time zone 'America/Sao_Paulo' order by d.slot), '[]'::jsonb)
    into v_excluidas
    from public.reuniao_slots(s.base_date, s.periodicity, v_primeiro, v_ultimo) as d(slot)
   where not (d.slot = any(v_validos));

  select coalesce(jsonb_agg(jsonb_build_object(
           'slot', (a.slot + s.start_time) at time zone 'America/Sao_Paulo',
           'inicio', (a.dia + a.hora) at time zone 'America/Sao_Paulo',
           'fim', coalesce(case when a.movida then m.ends_at end,
                           ((a.dia + a.hora) at time zone 'America/Sao_Paulo') + v_dur),
           'salas', to_jsonb(coalesce(m.room_ids, s.room_ids))
         ) order by a.slot), '[]'::jsonb)
    into v_excecoes
    from public.reuniao_agenda(p_series, v_primeiro, v_ate) a
    left join public.meetings m on m.id = a.meeting_id
   where a.slot = any(v_validos)
     and (a.dia <> a.slot or a.hora is distinct from s.start_time
          or (m.id is not null and m.room_ids is distinct from s.room_ids));

  return jsonb_build_object(
    'inicio', (v_primeiro + s.start_time) at time zone 'America/Sao_Paulo',
    'fim', ((v_primeiro + s.start_time) at time zone 'America/Sao_Paulo') + v_dur,
    'ate', (v_ultimo + s.start_time) at time zone 'America/Sao_Paulo',
    'excluidas', v_excluidas,
    'excecoes', v_excecoes
  );
end;
$$;
revoke execute on function public.reuniao_convite_dados(uuid) from public, anon, authenticated;
grant execute on function public.reuniao_convite_dados(uuid) to service_role;

create or replace function public.reuniao_convites_datas_pegar(p_segredo text)
returns table (o_id bigint, o_series uuid, o_meeting uuid)
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_segredo is null
     or p_segredo is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  return query
  with lote as (
    select f.id from public.meeting_convites_datas f
     where f.tentativas < 5
     order by f.criado_em
     limit 20
     for update skip locked
  )
  update public.meeting_convites_datas f
     set tentativas = f.tentativas + 1
    from lote
   where f.id = lote.id
  returning f.id, f.series_id, f.meeting_id;
end;
$$;
revoke execute on function public.reuniao_convites_datas_pegar(text) from public, anon, authenticated;
grant execute on function public.reuniao_convites_datas_pegar(text) to service_role;

create or replace function public.reuniao_convites_datas_concluir(p_segredo text, p_id bigint)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_segredo is null
     or p_segredo is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  delete from public.meeting_convites_datas f where f.id = p_id;
end;
$$;
revoke execute on function public.reuniao_convites_datas_concluir(text, bigint) from public, anon, authenticated;
grant execute on function public.reuniao_convites_datas_concluir(text, bigint) to service_role;

create or replace function public.reunioes_disparar_convites()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_segredo text;
begin
  -- cinco tentativas sem sair: desiste, para a fila não crescer para sempre
  delete from public.meeting_series_convites_fila f where f.tentativas >= 5;
  delete from public.meeting_convites_datas f where f.tentativas >= 5;

  if not exists (select 1 from public.meeting_series_convites_fila)
     and not exists (select 1 from public.meeting_convites_datas) then
    return;
  end if;
  select decrypted_secret into v_segredo from vault.decrypted_secrets where name = 'push_webhook_segredo';
  if v_segredo is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://managerhub.4yousmartsolutions.com.br/api/reunioes-convites',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-segredo', v_segredo),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke execute on function public.reunioes_disparar_convites() from public, anon, authenticated;

-- ---------------------------------------------------------------- reserva avulsa

create or replace function public.create_meeting(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_tenant uuid := public.my_active_tenant();
  v_uid uuid := auth.uid();
  v_id uuid;
  v_salas uuid[];
begin
  if v_tenant is null or not coalesce(public.is_tenant_member(v_tenant), false) then
    raise exception 'Você não tem acesso a esta empresa.';
  end if;
  if coalesce(trim(p_data->>'title'),'') = '' then
    raise exception 'Informe o título da reunião.';
  end if;

  -- `room_id` sozinho é a tela aberta antes desta versão
  v_salas := case
    when p_data ? 'room_ids' then array(select x::uuid from jsonb_array_elements_text(coalesce(p_data->'room_ids', '[]'::jsonb)) x)
    when nullif(p_data->>'room_id','') is not null then array[(p_data->>'room_id')::uuid]
    else '{}'::uuid[] end;

  -- sala ocupada: meeting_reservas_sincronizar diz qual, quando e para qual reunião
  insert into public.meetings (tenant_id, title, description, room_ids, series_id, organizer_id, created_by, starts_at, ends_at)
  values (
    v_tenant,
    trim(p_data->>'title'),
    nullif(p_data->>'description',''),
    v_salas,
    (select id from public.meeting_series where id = nullif(p_data->>'series_id','')::uuid and tenant_id = v_tenant),
    v_uid, v_uid,
    (p_data->>'starts_at')::timestamptz,
    (p_data->>'ends_at')::timestamptz
  )
  returning id into v_id;

  -- participantes: só membros do tenant
  insert into public.meeting_participants (meeting_id, user_id)
  select v_id, x::uuid
  from jsonb_array_elements_text(coalesce(p_data->'participants','[]'::jsonb)) x
  where exists (select 1 from public.memberships m where m.tenant_id = v_tenant and m.user_id = x::uuid)
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.create_meeting(jsonb) from public, anon;
