-- Reunião encerrada pelo sistema grava e confirma o registro (LUIZ, 03/12/2026).
--
-- Desde 01/12 o encerramento automático (3 vezes o tempo previsto) parava o
-- relógio, liberava a sala e guardava o rascunho, mas deixava o registro
-- "por concluir" até o dono abrir e clicar em Concluir registro. O LUIZ
-- preferiu gravar e confirmar com o que estiver no rascunho: anotações,
-- decisões, transcrição, presença e as ações anotadas.
--
-- As ações são criadas em nome de quem iniciou a reunião (ou do dono), como
-- se ele tivesse concluído. A que não puder ser criada (sem responsável, sem
-- prazo, sem solicitante) fica no rascunho, e só nesse caso o registro segue
-- "por concluir", com as que faltam, para o dono corrigir.
--
-- Partes:
--   1. `acao_criar(tenant, pessoa, dados)`: o corpo de `create_action`, com a
--      empresa e a pessoa recebidas (a rotina não tem sessão). `create_action`
--      passa a chamá-la com a sessão de quem cria, sem mudar o comportamento.
--   2. `reuniao_concluir_pelo_sistema(ocorrencia)`: cria as ações do rascunho
--      e confirma o registro.
--   3. `auto_finish_overdue_meetings`: chama a 2 e avisa o que foi feito.
--   4. `reuniao_salvar_rascunho`: a mensagem para quem estava com a tela aberta.
--   5. Os registros que já estavam por concluir passam pela regra nova.

-- 1. Criar ação com empresa e pessoa explícitas ------------------------------------

create or replace function public.acao_criar(p_tenant uuid, p_uid uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid := p_tenant;
  v_uid uuid := p_uid;
  v_action uuid;
  v_dem uuid;
  v_dem_ids uuid[] := '{}';
  v_dem_n int := 0;
  v_due date := nullif(p_data->>'due_date','')::date;
  d jsonb;
  v_sdpo boolean := coalesce((p_data->>'is_sdpo')::boolean, false);
begin
  if jsonb_array_length(coalesce(p_data->'demandas','[]'::jsonb)) = 0 then
    raise exception 'Informe ao menos uma ação';
  end if;

  insert into public.actions (
    tenant_id, is_sdpo, pilar_id, secao_id, bloco_id, item_id, programa_id,
    meeting_series_id, occurrence_id, kpi_id, tool_id, unit_id, department_id, subdepartment_id,
    requester_id, problem_statement, due_date, priority, created_by
  ) values (
    v_tenant, v_sdpo,
    case when v_sdpo then (select id from public.sdpo_pilares where id = nullif(p_data->>'pilar_id','')::uuid and tenant_id = v_tenant) end,
    case when v_sdpo then coalesce(
      (select i.secao_id from public.sdpo_itens i where i.id = nullif(p_data->>'item_id','')::uuid and i.tenant_id = v_tenant),
      (select b.secao_id from public.sdpo_blocos b where b.id = nullif(p_data->>'bloco_id','')::uuid and b.tenant_id = v_tenant)
    ) end,
    case when v_sdpo then (select id from public.sdpo_blocos where id = nullif(p_data->>'bloco_id','')::uuid and tenant_id = v_tenant) end,
    case when v_sdpo then (select id from public.sdpo_itens where id = nullif(p_data->>'item_id','')::uuid and tenant_id = v_tenant) end,
    case when v_sdpo then coalesce(
      (select i.programa_id from public.sdpo_itens i where i.id = nullif(p_data->>'item_id','')::uuid and i.tenant_id = v_tenant),
      (select b.programa_id from public.sdpo_blocos b where b.id = nullif(p_data->>'bloco_id','')::uuid and b.tenant_id = v_tenant)
    ) end,
    (select id from public.meeting_series where id = nullif(p_data->>'meeting_series_id','')::uuid and tenant_id = v_tenant),
    (select id from public.meeting_occurrences where id = nullif(p_data->>'occurrence_id','')::uuid and tenant_id = v_tenant),
    (select id from public.action_kpis where id = nullif(p_data->>'kpi_id','')::uuid and tenant_id = v_tenant),
    (select id from public.action_tools where id = nullif(p_data->>'tool_id','')::uuid and tenant_id = v_tenant),
    (select id from public.units where id = nullif(p_data->>'unit_id','')::uuid and tenant_id = v_tenant),
    (select id from public.departments where id = nullif(p_data->>'department_id','')::uuid and tenant_id = v_tenant),
    (select id from public.subdepartments where id = nullif(p_data->>'subdepartment_id','')::uuid and tenant_id = v_tenant),
    (select m.user_id from public.memberships m where m.user_id = nullif(p_data->>'requester_id','')::uuid and m.tenant_id = v_tenant),
    nullif(trim(p_data->>'problem_statement'), ''),
    v_due, coalesce((p_data->>'priority')::public.priority_level, 'medium'), v_uid
  ) returning id into v_action;

  for d in select * from jsonb_array_elements(p_data->'demandas')
  loop
    if coalesce(trim(d->>'description'),'') = '' then continue; end if;
    v_dem_n := v_dem_n + 1;
    if (select count(*) from jsonb_array_elements_text(coalesce(d->'assignees','[]'::jsonb)) x
         where exists (select 1 from public.memberships m where m.tenant_id = v_tenant and m.user_id = x::uuid)) = 0 then
      raise exception 'Informe ao menos um responsável na demanda %', v_dem_n;
    end if;
    insert into public.action_demandas (action_id, tenant_id, description, due_date)
    values (v_action, v_tenant, trim(d->>'description'), v_due)
    returning id into v_dem;
    v_dem_ids := array_append(v_dem_ids, v_dem);
    insert into public.action_demanda_assignees (demanda_id, user_id)
    select v_dem, x::uuid from jsonb_array_elements_text(coalesce(d->'assignees','[]'::jsonb)) x
    where exists (select 1 from public.memberships m where m.tenant_id = v_tenant and m.user_id = x::uuid)
    on conflict do nothing;
    insert into public.demanda_events (tenant_id, demanda_id, type, actor_id, body)
    values (v_tenant, v_dem, 'created', v_uid, trim(d->>'description'));
  end loop;

  insert into public.action_cc (action_id, user_id)
  select v_action, x::uuid from jsonb_array_elements_text(coalesce(p_data->'cc','[]'::jsonb)) x
  where exists (select 1 from public.memberships m where m.tenant_id = v_tenant and m.user_id = x::uuid)
  on conflict do nothing;

  return jsonb_build_object('action_id', v_action, 'demanda_ids', to_jsonb(v_dem_ids));
end;
$function$;

revoke execute on function public.acao_criar(uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function public.create_action(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  return public.acao_criar(public.my_active_tenant(), auth.uid(), p_data);
end;
$function$;

revoke execute on function public.create_action(jsonb) from public, anon;
grant execute on function public.create_action(jsonb) to authenticated;

-- 2. Concluir o registro pelo sistema -------------------------------------------------
--
-- Valida cada ação do rascunho como a tela valida (`createAction`): ao menos
-- uma demanda descrita, solicitante, prazo e, no SDPO, pilar, seção e item.
-- Cada uma em bloco próprio: a que falha não desfaz as outras.

create or replace function public.reuniao_concluir_pelo_sistema(p_occ uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_occ public.meeting_occurrences;
  v_quem uuid;
  v_draft jsonb;
  v_restantes jsonb := '[]'::jsonb;
  v_criadas int := 0;
  c jsonb;
  p jsonb;
begin
  select * into v_occ from public.meeting_occurrences o
   where o.id = p_occ and o.deleted_at is null for update;
  if v_occ.id is null or v_occ.status <> 'finished' or not v_occ.registro_pendente then
    return jsonb_build_object('criadas', 0, 'faltam', 0);
  end if;

  select coalesce(v_occ.registered_by, s.owner_user_id) into v_quem
    from public.meeting_series s where s.id = v_occ.series_id;
  v_draft := coalesce(v_occ.draft, '{}'::jsonb);

  if jsonb_typeof(v_draft->'collected') = 'array' then
    for c in select e from jsonb_array_elements(v_draft->'collected') e loop
      p := coalesce(c->'payload', '{}'::jsonb);
      if v_quem is null
         or coalesce(p->>'requester_id', '') = ''
         or coalesce(p->>'due_date', '') = ''
         or not exists (select 1 from jsonb_array_elements(coalesce(p->'demandas', '[]'::jsonb)) d
                         where coalesce(trim(d->>'description'), '') <> '')
         or (coalesce((p->>'is_sdpo')::boolean, false)
             and (coalesce(p->>'pilar_id', '') = '' or coalesce(p->>'secao_id', '') = '' or coalesce(p->>'item_id', '') = '')) then
        v_restantes := v_restantes || jsonb_build_array(c);
        continue;
      end if;
      begin
        perform public.acao_criar(v_occ.tenant_id, v_quem, p || jsonb_build_object('occurrence_id', v_occ.id));
        v_criadas := v_criadas + 1;
      exception when others then
        raise warning 'reuniao_concluir_pelo_sistema %: ação não criada: %', v_occ.id, sqlerrm;
        v_restantes := v_restantes || jsonb_build_array(c);
      end;
    end loop;
  end if;

  if jsonb_array_length(v_restantes) = 0 then
    update public.meeting_occurrences set registro_pendente = false, draft = null where id = v_occ.id;
  else
    -- o rascunho continua inteiro (a tela relê anotações e presença dele), só
    -- com as ações que faltam
    update public.meeting_occurrences
       set draft = jsonb_set(v_draft, '{collected}', v_restantes)
     where id = v_occ.id;
  end if;

  return jsonb_build_object('criadas', v_criadas, 'faltam', jsonb_array_length(v_restantes));
end;
$function$;

revoke execute on function public.reuniao_concluir_pelo_sistema(uuid) from public, anon, authenticated;

-- 3. O encerramento automático grava o registro ---------------------------------------

create or replace function public.auto_finish_overdue_meetings()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r record;
  v_count int := 0;
  v_draft jsonb;
  v_limite timestamptz;
  v_hora text;
  v_res jsonb;
  v_criadas int;
  v_faltam int;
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

        -- grava e confirma o registro com o que estava preenchido (LUIZ, 03/12/2026)
        v_res := public.reuniao_concluir_pelo_sistema(r.id);
        v_criadas := coalesce((v_res->>'criadas')::int, 0);
        v_faltam := coalesce((v_res->>'faltam')::int, 0);
        v_hora := to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI');

        if v_faltam = 0 then
          perform public.notify_users_sistema(
            r.tenant_id, array[r.registered_by, r.owner_user_id], 'reuniao_encerrada',
            'Reunião encerrada pelo sistema: ' || r.name,
            'Ela passou de 3 vezes o tempo previsto. O sistema encerrou às ' || v_hora
              || ' e gravou o registro com o que estava preenchido'
              || case when v_criadas = 1 then ', criando a ação anotada.'
                      when v_criadas > 1 then ', criando as ' || v_criadas || ' ações anotadas.'
                      else '.' end
          );
        else
          perform public.notify_users_sistema(
            r.tenant_id, array[r.registered_by, r.owner_user_id], 'reuniao_encerrada',
            'Conclua o registro: ' || r.name,
            'O sistema encerrou a reunião às ' || v_hora || ' e gravou o registro com o que estava preenchido, mas '
              || case when v_faltam = 1 then 'uma ação anotada não pôde ser criada'
                      else v_faltam || ' ações anotadas não puderam ser criadas' end
              || ' (falta responsável, prazo ou solicitante). Abra Reuniões para corrigir e concluir.'
          );
        end if;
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
            || ' e grava o registro com o que estiver preenchido.'
        );
      end if;
    exception when others then
      raise warning 'auto_finish_overdue_meetings %: %', r.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$function$;

revoke execute on function public.auto_finish_overdue_meetings() from public, anon, authenticated;

-- 4. Quem estava com a tela aberta -----------------------------------------------------

create or replace function public.reuniao_salvar_rascunho(p_id uuid, p_draft jsonb)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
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
  if v_occ.auto_finished then
    raise exception 'O sistema encerrou esta reunião às % e gravou o registro com o que estava salvo até ali. O que foi digitado depois não entrou: copie o texto antes de sair.',
      to_char(v_occ.ended_at at time zone 'America/Sao_Paulo', 'HH24:MI');
  end if;
  raise exception 'Esta reunião já foi encerrada, e o que você preencheu não foi salvo. Copie o texto antes de sair.';
end;
$function$;

revoke execute on function public.reuniao_salvar_rascunho(uuid, jsonb) from public, anon;
grant execute on function public.reuniao_salvar_rascunho(uuid, jsonb) to authenticated;

-- 5. Os que já estavam por concluir -----------------------------------------------------

select public.reuniao_concluir_pelo_sistema(o.id)
  from public.meeting_occurrences o
 where o.registro_pendente and o.status = 'finished' and o.deleted_at is null;
