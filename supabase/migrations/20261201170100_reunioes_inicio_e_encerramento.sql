-- Reuniões: início com a própria reserva e encerramento sem perda (LUIZ, 01/12/2026)
--
-- Casos reais:
--   * 24/11, RPS FINANCEIRO: a reserva avulsa feita para ela mesma barrou o início;
--   * 25/11 (8 vezes) e 01/12, RPS DISTRIBUIÇÃO: recusa com a mensagem em inglês
--     da trava do banco. Em 01/12, o conflito era com a própria reserva;
--   * 01/12, TEAM ROOM - MANHÃ: encerrada sozinha às 14:40, com a pessoa ainda
--     preenchendo. As 3 tentativas de finalizar foram recusadas, a tela seguiu
--     dizendo "Rascunho salvo" e as anotações se perderam.
--
-- Também corrigido aqui:
--   * reunião que passava do horário e encostava na reserva seguinte da mesma sala
--     não encerrava (a trava recusava), e no encerramento automático isso pararia
--     o de todas;
--   * as datas usavam o dia em UTC: depois das 21h, a reunião ficava no dia seguinte.

alter table public.meeting_occurrences
  -- encerrada pelo sistema, com o registro ainda por concluir
  add column if not exists registro_pendente boolean not null default false,
  add column if not exists aviso_encerramento_em timestamptz;

-- ---------------------------------------------------------------- início

-- Inicia a reunião (e antecipa, quando a próxima ainda não chegou).
--   * usa a reserva da própria reunião e, se mudar de sala, libera a anterior;
--   * reserva avulsa de quem está iniciando: devolve {"reserva": {...}} para a
--     tela perguntar, e só usa se vier em `p_reserva`;
--   * reserva de outra reunião: recusa dizendo qual e até quando.
-- Devolve {"ocorrencia": id}.
create or replace function public.reuniao_iniciar(
  p_series uuid,
  p_salas uuid[] default '{}'::uuid[],
  p_link text default null,
  p_antecipar boolean default false,
  p_proxima date default null,
  p_hora time without time zone default null,
  p_reserva uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.meeting_series;
  v_uid uuid := auth.uid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_salas uuid[] := coalesce(array_remove(p_salas, null), '{}'::uuid[]);
  v_min int;
  v_fim timestamptz;
  v_occ uuid;
  v_slot date;
  v_dia date;
  v_seguinte date;
  v_avanca boolean := true;
  v_escolha date;
  v_escolha_hora time;
  v_propria uuid;
  v_avulsa uuid;
  v_avulsa_dados jsonb;
  v_liberar uuid[];
  v_reserva uuid;
  v_antes jsonb := '[]'::jsonb;
begin
  select * into s from public.meeting_series x where x.id = p_series and x.deleted_at is null;
  if s.id is null then raise exception 'Reunião não encontrada'; end if;
  if not coalesce(public.pode_operar_serie(s), false) then raise exception 'Você não participa desta reunião'; end if;

  -- a mesma trava das reservas: dois cliques ao mesmo tempo não iniciam duas vezes
  perform pg_advisory_xact_lock(hashtext('series_bookings:' || p_series::text));
  select * into s from public.meeting_series x where x.id = p_series;

  select o.id into v_occ from public.meeting_occurrences o
   where o.series_id = s.id and o.status = 'in_progress' and o.deleted_at is null
   order by o.started_at desc limit 1;
  if v_occ is not null then
    return jsonb_build_object('ocorrencia', v_occ);
  end if;

  if s.next_date is not null and s.next_date > v_hoje and not coalesce(p_antecipar, false) then
    raise exception 'A próxima reunião está agendada para %. Atualize a tela para antecipar.', to_char(s.next_date, 'DD/MM/YYYY');
  end if;

  -- qual data da agenda esta reunião cumpre
  if s.next_date is not null and s.next_date > v_hoje then
    if p_proxima is null then raise exception 'Informe a data da próxima reunião.'; end if;
    if p_proxima <= v_hoje then raise exception 'A próxima reunião precisa ser depois de hoje.'; end if;
    if p_hora is not null and to_char(p_hora, 'HH24:MI') is distinct from to_char(s.start_time, 'HH24:MI') then
      v_escolha_hora := p_hora;
    end if;
    if s.periodicity = 'sob_demanda' or s.base_date is null then
      v_escolha := p_proxima;
    else
      select n.slot, n.dia into v_slot, v_dia
        from public.reuniao_proxima_apos(s.id, s.last_slot, s.last_held_on) n;
      select n.dia into v_seguinte from public.reuniao_proxima_apos(s.id, v_slot, v_dia) n;
      if p_proxima = v_dia then
        -- a prevista continua de pé: esta é uma reunião a mais
        v_slot := null;
        v_avanca := false;
      elsif p_proxima is distinct from v_seguinte then
        -- fora da agenda: a conta recomeça na data escolhida
        v_escolha := p_proxima;
        if p_proxima < v_dia then
          v_slot := null;
        end if;
      end if;
    end if;
  elsif s.periodicity <> 'sob_demanda' and s.base_date is not null then
    -- a mais recente que já venceu: atraso de semanas não conta como a mais antiga
    select a.slot, a.dia into v_slot, v_dia
      from public.reuniao_agenda(s.id, greatest(s.base_date, s.last_slot + 1), v_hoje + 60) a
     where not a.cancelada and a.dia <= v_hoje
       and (s.last_held_on is null or a.dia > s.last_held_on)
     order by a.dia desc, a.slot desc
     limit 1;
  end if;

  v_min := coalesce(s.duration_min * case when s.duration_unit = 'h' then 60 else 1 end, 60);
  if v_min <= 0 then v_min := 60; end if;
  v_fim := now() + make_interval(mins => v_min);

  -- a reserva desta reunião: a da data que ela cumpre, ou a de hoje
  select m.id into v_propria from public.meetings m
   where m.series_id = s.id and m.status = 'scheduled'
     and ((m.starts_at at time zone 'America/Sao_Paulo')::date = v_hoje
          or tstzrange(m.starts_at, m.ends_at) && tstzrange(now(), v_fim)
          or coalesce((m.series_slot at time zone 'America/Sao_Paulo')::date = v_slot, false))
   order by coalesce((m.series_slot at time zone 'America/Sao_Paulo')::date = v_slot, false) desc,
            abs(extract(epoch from (m.starts_at - now())))
   limit 1;

  if p_reserva is not null then
    select m.id into v_avulsa from public.meetings m
     where m.id = p_reserva and m.tenant_id = s.tenant_id and m.series_id is null
       and m.status = 'scheduled'
       and (m.created_by = v_uid or m.organizer_id = v_uid)
       and tstzrange(m.starts_at, m.ends_at) && tstzrange(now(), v_fim);
    if v_avulsa is null then
      raise exception 'Essa reserva não está mais disponível. Atualize a tela e tente de novo.';
    end if;
  elsif cardinality(v_salas) > 0 then
    select jsonb_build_object(
             'id', m.id,
             'titulo', m.title,
             'sala', public.reuniao_nome_sala(x.room_id),
             'inicio', m.starts_at,
             'fim', m.ends_at)
      into v_avulsa_dados
      from public.meeting_reservas x
      join public.meetings m on m.id = x.meeting_id
     where x.room_id = any(v_salas)
       and x.periodo && tstzrange(now(), v_fim)
       and m.tenant_id = s.tenant_id and m.series_id is null and m.status = 'scheduled'
       and (m.created_by = v_uid or m.organizer_id = v_uid)
     order by lower(x.periodo)
     limit 1;
    if v_avulsa_dados is not null then
      return jsonb_build_object('reserva', v_avulsa_dados);
    end if;
  end if;

  -- outra reserva desta mesma reunião no horário, e a avulsa quando já há a da
  -- própria reunião: as duas liberam a sala
  v_liberar := array(
    select m.id from public.meetings m
     where m.series_id = s.id and m.status = 'scheduled'
       and m.id is distinct from v_propria
       and tstzrange(m.starts_at, m.ends_at) && tstzrange(now(), v_fim)
  );
  if v_propria is not null and v_avulsa is not null then
    v_liberar := v_liberar || v_avulsa;
  end if;
  v_reserva := coalesce(v_propria, v_avulsa);

  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'antes', jsonb_build_object(
           'status', m.status, 'starts_at', m.starts_at, 'ends_at', m.ends_at,
           'room_ids', to_jsonb(m.room_ids), 'salas_faltando', to_jsonb(m.salas_faltando),
           'series_id', m.series_id, 'series_detached', m.series_detached))), '[]'::jsonb)
    into v_antes
    from public.meetings m
   where m.id = v_reserva or m.id = any(v_liberar);

  perform set_config('app.reunioes_rotina', '1', true);

  update public.meetings m set status = 'cancelled', series_detached = true where m.id = any(v_liberar);

  if v_reserva is not null then
    update public.meetings m
       set series_id = s.id, status = 'in_progress', room_ids = v_salas,
           starts_at = now(), ends_at = v_fim, series_detached = true
     where m.id = v_reserva;
  elsif cardinality(v_salas) > 0 then
    insert into public.meetings (tenant_id, title, room_ids, organizer_id, created_by, starts_at, ends_at,
                                 status, series_id, series_detached)
    values (s.tenant_id, s.name, v_salas, v_uid, v_uid, now(), v_fim, 'in_progress', s.id, true)
    returning id into v_reserva;
  end if;

  insert into public.meeting_occurrences (
    tenant_id, series_id, occurred_on, started_at, status, registered_by, room_ids, meeting_link,
    booking_meeting_id, advance_on_finish, slot_on, next_choice, next_choice_time
  ) values (
    s.tenant_id, s.id, v_hoje, now(), 'in_progress', v_uid, v_salas, nullif(trim(p_link), ''),
    v_reserva, v_avanca, v_slot, v_escolha, v_escolha_hora
  ) returning id into v_occ;

  insert into public.meeting_occurrence_reservas (occurrence_id, meeting_id, antes)
  select v_occ, (e->>'id')::uuid, e->'antes' from jsonb_array_elements(v_antes) e;

  perform set_config('app.reunioes_rotina', '', true);
  return jsonb_build_object('ocorrencia', v_occ);
end;
$$;
revoke execute on function public.reuniao_iniciar(uuid, uuid[], text, boolean, date, time without time zone, uuid) from public, anon;

-- A data que vem depois da prevista: é a sugestão ao antecipar.
create or replace function public.reuniao_seguinte(p_series uuid)
returns date
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  s public.meeting_series;
  v_slot date;
  v_dia date;
  v_seguinte date;
begin
  select * into s from public.meeting_series x where x.id = p_series and x.deleted_at is null;
  if s.id is null or not coalesce(public.pode_operar_serie(s), false) then
    return null;
  end if;
  select n.slot, n.dia into v_slot, v_dia
    from public.reuniao_proxima_apos(s.id, s.last_slot, s.last_held_on) n;
  if v_dia is null then
    return null;
  end if;
  select n.dia into v_seguinte from public.reuniao_proxima_apos(s.id, v_slot, v_dia) n;
  return v_seguinte;
end;
$$;
revoke execute on function public.reuniao_seguinte(uuid) from public, anon;

-- As três assinaturas antigas seguem valendo para quem está com a versão anterior.
create or replace function public.start_meeting_occurrence(
  p_series_id uuid, p_room_id uuid default null::uuid, p_link text default null::text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v jsonb;
begin
  -- a guarda mora em reuniao_iniciar
  v := public.reuniao_iniciar(p_series_id, array_remove(array[p_room_id], null), p_link);
  if v ? 'reserva' then
    raise exception 'A sala % já está com a sua reserva "%". Atualize a tela e tente de novo para usá-la.',
      v->'reserva'->>'sala', v->'reserva'->>'titulo';
  end if;
  return (v->>'ocorrencia')::uuid;
end;
$$;
revoke execute on function public.start_meeting_occurrence(uuid, uuid, text) from public, anon;

create or replace function public.start_meeting_occurrence(p_series_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- a guarda mora em reuniao_iniciar
  return (public.reuniao_iniciar(p_series_id)->>'ocorrencia')::uuid;
end;
$$;
revoke execute on function public.start_meeting_occurrence(uuid) from public, anon;

create or replace function public.anticipate_meeting_occurrence(
  p_series_id uuid, p_room_id uuid default null::uuid, p_link text default null::text,
  p_next_date date default null::date, p_next_time time without time zone default null::time without time zone)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v jsonb;
begin
  -- a guarda mora em reuniao_iniciar
  v := public.reuniao_iniciar(p_series_id, array_remove(array[p_room_id], null), p_link, true, p_next_date, p_next_time);
  if v ? 'reserva' then
    raise exception 'A sala % já está com a sua reserva "%". Atualize a tela e tente de novo para usá-la.',
      v->'reserva'->>'sala', v->'reserva'->>'titulo';
  end if;
  return (v->>'ocorrencia')::uuid;
end;
$$;
revoke execute on function public.anticipate_meeting_occurrence(uuid, uuid, text, date, time without time zone) from public, anon;

-- ---------------------------------------------------------------- cancelamento

-- Devolve as reservas que o início usou ou liberou. A sala que outra reunião
-- pegou nesse meio tempo não volta.
create or replace function public.reuniao_devolver_reservas(p_occ uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_ini timestamptz;
  v_fim timestamptz;
  v_salas uuid[];
  v_livres uuid[];
  v_destacada boolean;
begin
  update public.meetings m set status = 'cancelled'
   where m.id in (select x.meeting_id from public.meeting_occurrence_reservas x where x.occurrence_id = p_occ)
     and m.status <> 'cancelled';

  for r in
    select x.meeting_id, x.antes from public.meeting_occurrence_reservas x
     where x.occurrence_id = p_occ order by x.id
  loop
    v_ini := (r.antes->>'starts_at')::timestamptz;
    v_fim := (r.antes->>'ends_at')::timestamptz;
    v_destacada := (r.antes->>'series_detached')::boolean;
    v_salas := array(select x::uuid from jsonb_array_elements_text(r.antes->'room_ids') x);
    v_livres := public.reuniao_salas_livres(r.meeting_id, v_salas, v_ini, v_fim);
    update public.meetings m
       set status = (r.antes->>'status')::public.meeting_status,
           starts_at = v_ini,
           ends_at = v_fim,
           room_ids = v_livres,
           salas_faltando = array(
             select x::uuid from jsonb_array_elements_text(r.antes->'salas_faltando') x
             union
             select t.sala from unnest(v_salas) t(sala) where not (t.sala = any(v_livres))
           ),
           series_id = (r.antes->>'series_id')::uuid,
           series_detached = v_destacada
     where m.id = r.meeting_id;
  end loop;

  delete from public.meeting_occurrence_reservas x where x.occurrence_id = p_occ;
end;
$$;
revoke execute on function public.reuniao_devolver_reservas(uuid) from public, anon, authenticated;

create or replace function public.cancel_meeting_occurrence(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_occ public.meeting_occurrences;
begin
  select * into v_occ from public.meeting_occurrences o where o.id = p_id for update;
  if v_occ.id is null then raise exception 'Ocorrência não encontrada'; end if;
  if not exists (select 1 from public.meeting_series s where s.id = v_occ.series_id and public.pode_operar_serie(s)) then
    raise exception 'Você não participa desta reunião';
  end if;
  if v_occ.status <> 'in_progress' then raise exception 'Esta reunião não está em andamento.'; end if;

  perform set_config('app.reunioes_rotina', '1', true);
  update public.meeting_occurrences set status = 'cancelled', ended_at = now(), draft = null where id = v_occ.id;
  if exists (select 1 from public.meeting_occurrence_reservas x
              where x.occurrence_id = v_occ.id and x.meeting_id = v_occ.booking_meeting_id) then
    -- a reserva já existia: volta a valer para quando a reunião acontecer
    update public.meeting_occurrences set booking_meeting_id = null where id = v_occ.id;
  else
    update public.meetings m set status = 'cancelled'
     where m.id = v_occ.booking_meeting_id and m.tenant_id = v_occ.tenant_id;
  end if;
  perform public.reuniao_devolver_reservas(v_occ.id);
  perform set_config('app.reunioes_rotina', '', true);
  perform public.reuniao_recalcular_proxima(v_occ.series_id);
end;
$$;
revoke execute on function public.cancel_meeting_occurrence(uuid) from public, anon;

-- ---------------------------------------------------------------- encerramento

-- Fecha a reserva no horário real, sem invadir a próxima da mesma sala.
create or replace function public.reuniao_fechar_reserva(p_meeting uuid, p_tenant uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  perform set_config('app.reunioes_rotina', '1', true);
  update public.meetings m
     set status = 'done',
         ends_at = greatest(
           m.starts_at + interval '1 minute',
           least(now(), (
             select min(lower(x.periodo)) from public.meeting_reservas x
              where x.room_id = any(m.room_ids) and x.meeting_id <> m.id and lower(x.periodo) >= m.starts_at
           ))
         )
   where m.id = p_meeting and m.tenant_id = p_tenant and m.status <> 'cancelled';
  perform set_config('app.reunioes_rotina', '', true);
end;
$$;
revoke execute on function public.reuniao_fechar_reserva(uuid, uuid) from public, anon, authenticated;

-- Depois de encerrar: qual é a próxima, e o convite que precisa acompanhar.
create or replace function public.reuniao_avancar(p_occ uuid, p_avancar boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  o public.meeting_occurrences;
  s public.meeting_series;
  v_convite boolean := false;
begin
  select * into o from public.meeting_occurrences x where x.id = p_occ;
  select * into s from public.meeting_series x where x.id = o.series_id;
  if s.id is null then
    return;
  end if;

  if o.next_choice is not null then
    update public.meeting_series x
       set base_date = o.next_choice, last_slot = null, last_held_on = null,
           next_date = o.next_choice, next_time = null,
           start_time = coalesce(o.next_choice_time, x.start_time)
     where x.id = s.id;
    v_convite := true;
  else
    if coalesce(p_avancar, true) and o.advance_on_finish and s.periodicity <> 'sob_demanda' then
      update public.meeting_series x
         set base_date = coalesce(x.base_date, x.next_date, o.occurred_on),
             last_slot = greatest(x.last_slot, o.slot_on),
             last_held_on = greatest(x.last_held_on, o.occurred_on)
       where x.id = s.id;
    end if;
    if o.next_choice_time is not null then
      update public.meeting_series x set start_time = o.next_choice_time where x.id = s.id;
      v_convite := true;
    end if;
  end if;
  perform public.reuniao_recalcular_proxima(s.id);

  if s.auto_book and s.is_active then
    begin
      perform public.reuniao_reservar(s.id);
    exception when others then
      -- a ata já está salva: a rotina da noite acerta as reservas
      raise warning 'reuniao_avancar %: %', s.id, sqlerrm;
    end;
    if v_convite then
      perform public.reuniao_convite_pendente(s.id, null);
    elsif o.slot_on is not null and public.reuniao_dia_util(s.tenant_id, o.slot_on) > o.occurred_on
          and exists (select 1 from public.meetings m where m.id = o.booking_meeting_id and m.series_slot is not null) then
      -- antecipada: no Outlook ela ainda está na data prevista
      perform public.reuniao_convite_pendente(s.id, o.booking_meeting_id);
    end if;
  end if;
end;
$$;
revoke execute on function public.reuniao_avancar(uuid, boolean) from public, anon, authenticated;

-- Finaliza a reunião em andamento ou conclui o registro da que o sistema
-- encerrou (nesse caso, horário, duração e próxima data já estão certos).
create or replace function public.finish_meeting_occurrence(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_occ public.meeting_occurrences;
  v_andamento boolean;
begin
  select * into v_occ from public.meeting_occurrences o
   where o.id = (p_data->>'occurrence_id')::uuid and o.deleted_at is null for update;
  if v_occ.id is null then raise exception 'Ocorrência não encontrada'; end if;
  if not exists (select 1 from public.meeting_series s where s.id = v_occ.series_id and public.pode_operar_serie(s)) then
    raise exception 'Você não participa desta reunião';
  end if;
  v_andamento := v_occ.status = 'in_progress';
  if not v_andamento and not (v_occ.status = 'finished' and v_occ.registro_pendente) then
    raise exception 'Esta reunião já foi encerrada e o registro já foi concluído. Atualize a tela para ver.';
  end if;

  update public.meeting_occurrences
     set status = 'finished',
         ended_at = case when v_andamento then now() else ended_at end,
         duration_seconds = case when v_andamento
           then greatest(0, extract(epoch from (now() - coalesce(v_occ.started_at, now())))::int)
           else duration_seconds end,
         notes = nullif(p_data->>'notes',''),
         decisions = nullif(p_data->>'decisions',''),
         transcript = nullif(p_data->>'transcript',''),
         registro_pendente = false,
         draft = null
   where id = v_occ.id;

  delete from public.meeting_attendance where occurrence_id = v_occ.id;
  insert into public.meeting_attendance (occurrence_id, user_id, present)
  select v_occ.id, (x->>'user_id')::uuid, coalesce((x->>'present')::boolean, true)
  from jsonb_array_elements(coalesce(p_data->'attendance','[]'::jsonb)) x
  on conflict do nothing;

  if v_andamento then
    if v_occ.booking_meeting_id is not null then
      perform public.reuniao_fechar_reserva(v_occ.booking_meeting_id, v_occ.tenant_id);
    end if;
    perform public.reuniao_avancar(v_occ.id, coalesce((p_data->>'advance_next')::boolean, true));
  end if;

  return v_occ.id;
end;
$$;
revoke execute on function public.finish_meeting_occurrence(jsonb) from public, anon;

-- Guarda o que a pessoa preencheu. Devolve 'andamento' ou, se o sistema já
-- encerrou a reunião, 'pendente': o texto também vai para o registro, para não
-- se perder se ninguém concluir. Registro já concluído recusa: antes, a tela
-- dizia "salvo" e o banco descartava.
create or replace function public.reuniao_salvar_rascunho(p_id uuid, p_draft jsonb)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_occ public.meeting_occurrences;
begin
  select * into v_occ from public.meeting_occurrences o where o.id = p_id and o.deleted_at is null for update;
  if v_occ.id is null then raise exception 'Ocorrência não encontrada'; end if;
  if not exists (select 1 from public.meeting_series s where s.id = v_occ.series_id and public.pode_operar_serie(s)) then
    raise exception 'Você não participa desta reunião';
  end if;

  if v_occ.status = 'in_progress' then
    update public.meeting_occurrences set draft = p_draft where id = p_id;
    return 'andamento';
  end if;
  if v_occ.status = 'finished' and v_occ.registro_pendente then
    update public.meeting_occurrences
       set draft = p_draft,
           notes = coalesce(nullif(p_draft->>'notes',''), notes),
           decisions = coalesce(nullif(p_draft->>'decisions',''), decisions),
           transcript = coalesce(nullif(p_draft->>'transcript',''), transcript)
     where id = p_id;
    return 'pendente';
  end if;
  raise exception 'Esta reunião já foi encerrada, e o que você preencheu não foi salvo. Copie o texto antes de sair.';
end;
$$;
revoke execute on function public.reuniao_salvar_rascunho(uuid, jsonb) from public, anon;

create or replace function public.save_occurrence_draft(p_id uuid, p_draft jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- a guarda mora em reuniao_salvar_rascunho
  perform public.reuniao_salvar_rascunho(p_id, p_draft);
end;
$$;
revoke execute on function public.save_occurrence_draft(uuid, jsonb) from public, anon;

-- A cada 5 minutos. Passou de 3x a duração prevista: encerra e guarda o
-- rascunho inteiro (com as ações, que só são criadas ao concluir o registro).
-- 15 minutos antes, avisa quem iniciou e o dono. O erro de uma não para as outras.
create or replace function public.auto_finish_overdue_meetings()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_count int := 0;
  v_draft jsonb;
  v_limite timestamptz;
  v_hora text;
  v_acoes int;
begin
  for r in
    select o.id, o.tenant_id, o.started_at, o.draft, o.booking_meeting_id, o.aviso_encerramento_em, o.registered_by,
           s.name, s.owner_user_id,
           (s.duration_min * case when s.duration_unit = 'h' then 60 else 1 end) as previsto
      from public.meeting_occurrences o
      join public.meeting_series s on s.id = o.series_id
     where o.status = 'in_progress' and o.deleted_at is null
       and o.started_at is not null and coalesce(s.duration_min, 0) > 0
  loop
    begin
      v_limite := r.started_at + make_interval(mins => 3 * r.previsto);

      if now() > v_limite then
        -- o rascunho pode ter mudado desde a leitura da lista
        select o.draft into v_draft from public.meeting_occurrences o
         where o.id = r.id and o.status = 'in_progress' for update;
        continue when not found;
        v_draft := coalesce(v_draft, '{}'::jsonb);

        update public.meeting_occurrences
           set status = 'finished', ended_at = now(), auto_finished = true, registro_pendente = true,
               notes = coalesce(nullif(v_draft->>'notes',''), notes),
               decisions = coalesce(nullif(v_draft->>'decisions',''), decisions),
               transcript = coalesce(nullif(v_draft->>'transcript',''), transcript),
               duration_seconds = greatest(0, extract(epoch from (now() - r.started_at))::int)
         where id = r.id;

        if jsonb_typeof(v_draft->'attendees') = 'array' then
          insert into public.meeting_attendance (occurrence_id, user_id, present)
          select r.id, uid::uuid, coalesce((v_draft->'present'->>uid)::boolean, true)
          from jsonb_array_elements_text(v_draft->'attendees') as t(uid)
          on conflict do nothing;
        end if;

        if r.booking_meeting_id is not null then
          perform public.reuniao_fechar_reserva(r.booking_meeting_id, r.tenant_id);
        end if;
        perform public.reuniao_avancar(r.id, coalesce((v_draft->>'advance')::boolean, true));

        v_acoes := case when jsonb_typeof(v_draft->'collected') = 'array' then jsonb_array_length(v_draft->'collected') else 0 end;
        perform public.notify_users_sistema(
          r.tenant_id, array[r.registered_by, r.owner_user_id], 'reuniao_encerrada',
          'Conclua o registro: ' || r.name,
          'O sistema encerrou a reunião às ' || to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI')
            || ', e o que foi preenchido está guardado. '
            || case when v_acoes = 1 then 'A ação anotada só será criada quando o registro for concluído em Reuniões.'
                    when v_acoes > 1 then 'As ' || v_acoes || ' ações anotadas só serão criadas quando o registro for concluído em Reuniões.'
                    else 'Abra Reuniões para concluir.' end
        );
        v_count := v_count + 1;

      elsif r.aviso_encerramento_em is null
            and now() >= greatest(r.started_at + make_interval(mins => r.previsto), v_limite - interval '15 minutes') then
        -- a rotina roda de 5 em 5 minutos: encerra na primeira depois do limite
        v_hora := to_char((date_bin('5 minutes', v_limite, timestamptz '2026-01-01 00:00:00+00') + interval '5 minutes')
                          at time zone 'America/Sao_Paulo', 'HH24:MI');
        update public.meeting_occurrences set aviso_encerramento_em = now() where id = r.id;
        perform public.notify_users_sistema(
          r.tenant_id, array[r.registered_by, r.owner_user_id], 'reuniao_encerra',
          'A reunião vai encerrar às ' || v_hora || ': ' || r.name,
          'Ela passou do tempo previsto. Finalize em Reuniões, ou o sistema encerra às ' || v_hora
            || ' e guarda o que foi preenchido.'
        );
      end if;
    exception when others then
      raise warning 'auto_finish_overdue_meetings %: %', r.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.auto_finish_overdue_meetings() from public, anon, authenticated;

-- ---------------------------------------------------------------- registro direto

-- Só a data muda de regra: usa o dia de Brasília e a próxima sai da agenda.
do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.register_meeting_occurrence(jsonb)'::regprocedure);

  v_novo := replace(v_def,
    $a$  v_when date := coalesce((p_data->>'occurred_on')::date, current_date);$a$,
    $a$  v_when date := coalesce((p_data->>'occurred_on')::date, (now() at time zone 'America/Sao_Paulo')::date);$a$);
  if v_novo = v_def then raise exception 'âncora da data padrão não encontrada'; end if;
  v_def := v_novo;

  v_novo := replace(v_def,
    $a$  if v_when > current_date then raise$a$,
    $a$  if v_when > (now() at time zone 'America/Sao_Paulo')::date then raise$a$);
  if v_novo = v_def then raise exception 'âncora da data futura não encontrada'; end if;
  v_def := v_novo;

  v_novo := regexp_replace(v_def,
    $a$    update public\.meeting_series set next_date = greatest\(.*?where id = v_series\.id;$a$,
    $b$    update public.meeting_series x
       set base_date = coalesce(x.base_date, x.next_date, v_when),
           last_held_on = greatest(x.last_held_on, v_when)
     where x.id = v_series.id;
    perform public.reuniao_recalcular_proxima(v_series.id);$b$);
  if v_novo = v_def then raise exception 'âncora da próxima data não encontrada'; end if;

  execute v_novo;
end;
$do$;
revoke execute on function public.register_meeting_occurrence(jsonb) from public, anon;

-- ---------------------------------------------------------------- cadastro

do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.save_meeting_series(jsonb)'::regprocedure);

  v_novo := replace(v_def,
    $a$  v_depois uuid[];
begin$a$,
    $a$  v_depois uuid[];
  v_informada date := nullif(p_data->>'next_date','')::date;
  v_proxima date;
  v_periodicidade public.meeting_periodicity;
  v_base date;
  -- `room_id` sozinho é a tela aberta antes das salas por unidade: só troca a principal
  v_salas uuid[] := array(select x::uuid from jsonb_array_elements_text(coalesce(p_data->'room_ids','[]'::jsonb)) x);
begin$a$);
  if v_novo = v_def then raise exception 'âncora das variáveis não encontrada'; end if;
  v_def := v_novo;

  -- criação
  v_novo := replace(v_def,
    $a$      objetivo, owner, owner_user_id, room_id, is_online, participants_text,
      duration_min, duration_unit,$a$,
    $a$      objetivo, owner, owner_user_id, room_id, room_ids, base_date, is_online, participants_text,
      duration_min, duration_unit,$a$);
  if v_novo = v_def then raise exception 'âncora das colunas não encontrada'; end if;
  v_def := v_novo;

  v_novo := replace(v_def,
    $a$      nullif(p_data->>'room_id','')::uuid, coalesce((p_data->>'is_online')::boolean, false),
      nullif(p_data->>'participants_text',''),
      nullif(p_data->>'duration_min','')::int, coalesce$a$,
    $a$      case when p_data ? 'room_ids' then v_salas[1] else nullif(p_data->>'room_id','')::uuid end,
      v_salas, v_informada, coalesce((p_data->>'is_online')::boolean, false),
      nullif(p_data->>'participants_text',''),
      nullif(p_data->>'duration_min','')::int, coalesce$a$);
  if v_novo = v_def then raise exception 'âncora dos valores não encontrada'; end if;
  v_def := v_novo;

  -- edição
  v_novo := replace(v_def,
    $a$      raise exception 'Você não tem permissão para editar esta reunião';
    end if;
    update public.meeting_series set$a$,
    $a$      raise exception 'Você não tem permissão para editar esta reunião';
    end if;

    select s.next_date, s.periodicity, s.base_date into v_proxima, v_periodicidade, v_base
      from public.meeting_series s where s.id = v_id for update;
    -- a tela mostrava outra data, a pessoa não mexeu nela e a reunião avançou
    -- nesse meio tempo: vale a data de agora
    if p_data ? 'next_date_antes' and v_informada is not distinct from nullif(p_data->>'next_date_antes','')::date then
      v_informada := v_proxima;
    end if;
    if v_base is null or v_informada is distinct from v_proxima
       or coalesce((p_data->>'periodicity')::public.meeting_periodicity, v_periodicidade) <> v_periodicidade then
      -- data nova: a conta recomeça nela. Só a frequência mudou: recomeça na
      -- data prevista da próxima, sem o feriado
      if v_base is not null and v_informada is not distinct from v_proxima then
        select coalesce(n.slot, v_informada) into v_base
          from (select 1) u
          left join public.meeting_series s on s.id = v_id
          left join lateral public.reuniao_proxima_apos(s.id, s.last_slot, s.last_held_on) n on true;
      else
        v_base := v_informada;
      end if;
      update public.meeting_series set base_date = v_base, last_slot = null, last_held_on = null where id = v_id;
      -- uma reserva movida ou cancelada à mão nessa data volta a seguir a agenda
      perform set_config('app.reunioes_rotina', '1', true);
      update public.meetings m
         set series_detached = false, status = 'scheduled', room_ids = '{}'::uuid[]
       where m.series_id = v_id and m.series_slot is not null and m.series_detached
         and m.status in ('scheduled', 'cancelled') and m.starts_at > now()
         and (m.series_slot at time zone 'America/Sao_Paulo')::date = v_base;
      perform set_config('app.reunioes_rotina', '', true);
    end if;

    update public.meeting_series set$a$);
  if v_novo = v_def then raise exception 'âncora da edição não encontrada'; end if;
  v_def := v_novo;

  v_novo := replace(v_def,
    $a$      next_date = nullif(p_data->>'next_date','')::date,
      start_time = nullif$a$,
    $a$      next_date = v_informada,
      next_time = null,
      start_time = nullif$a$);
  if v_novo = v_def then raise exception 'âncora da próxima data não encontrada'; end if;
  v_def := v_novo;

  v_novo := replace(v_def,
    $a$      room_id = nullif(p_data->>'room_id','')::uuid,
      is_online$a$,
    $a$      room_ids = case when p_data ? 'room_ids' then v_salas else room_ids end,
      room_id = case when p_data ? 'room_ids' then room_id else nullif(p_data->>'room_id','')::uuid end,
      is_online$a$);
  if v_novo = v_def then raise exception 'âncora da sala não encontrada'; end if;
  v_def := v_novo;

  v_novo := replace(v_def,
    $a$  select s.tenant_id into v_tenant from public.meeting_series s where s.id = v_id;$a$,
    $a$  perform public.reuniao_recalcular_proxima(v_id);

  select s.tenant_id into v_tenant from public.meeting_series s where s.id = v_id;$a$);
  if v_novo = v_def then raise exception 'âncora do recálculo não encontrada'; end if;

  execute v_novo;
end;
$do$;
revoke execute on function public.save_meeting_series(jsonb) from public, anon;

notify pgrst, 'reload schema';
