-- Completar o registro de uma reunião encerrada pelo sistema (LUIZ, 18/12/2026).
--
-- Caso real: a OBZ de 18/12 passou de 3 vezes o tempo previsto e o sistema
-- encerrou às 15h15 com o rascunho vazio. Não havia como incluir depois as
-- anotações, as decisões e as ações.
--
-- `reuniao_reabrir_registro` devolve o registro ao estado "por concluir", o
-- mesmo de quando o sistema encerra e alguma ação não pôde ser criada: a tela
-- de concluir já aceita anotações, decisões, transcrição, presença e ações, e
-- não mexe no horário, na duração nem na próxima data.
--   - só reunião encerrada pelo sistema (auto_finished);
--   - até 48 horas depois do encerramento;
--   - quem registrou, o dono da reunião, o proprietário ou o administrador, e
--     que possa operar a reunião (é a regra de quem conclui);
--   - o rascunho volta com o que já estava gravado, inclusive a presença;
--   - fica registrado quem reabriu e quando ("Completado depois").

alter table public.meeting_occurrences
  add column if not exists registro_reaberto_por uuid references public.profiles(id) on delete set null,
  add column if not exists registro_reaberto_em timestamptz;

create or replace function public.reuniao_reabrir_registro(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_occ public.meeting_occurrences;
  v_serie public.meeting_series;
  v_draft jsonb;
begin
  if v_uid is null then raise exception 'Sessão expirada. Faça login novamente.'; end if;
  select * into v_occ from public.meeting_occurrences o where o.id = p_id and o.deleted_at is null for update;
  if v_occ.id is null then raise exception 'Registro não encontrado.'; end if;
  select * into v_serie from public.meeting_series s where s.id = v_occ.series_id;
  if not public.is_tenant_member(v_occ.tenant_id) then raise exception 'Registro não encontrado.'; end if;

  if v_occ.status <> 'finished' or not coalesce(v_occ.auto_finished, false) then
    raise exception 'Só o registro de uma reunião encerrada pelo sistema pode ser completado depois.';
  end if;
  if v_occ.registro_pendente then
    raise exception 'Este registro já está aberto para concluir. Use Concluir registro na lista.';
  end if;
  if v_occ.ended_at is null or v_occ.ended_at < now() - interval '48 hours' then
    raise exception 'O prazo para completar o registro é de 48 horas depois do encerramento.';
  end if;
  if not (v_occ.registered_by = v_uid
          or v_serie.owner_user_id = v_uid
          or public.has_tenant_role(v_occ.tenant_id, array['owner', 'admin']::public.member_role[])) then
    raise exception 'Quem completa o registro é quem registrou a reunião, o dono dela, o proprietário ou o administrador.';
  end if;
  if not public.pode_operar_serie(v_serie) then
    raise exception 'Você não participa desta reunião.';
  end if;

  -- o rascunho com o que já está gravado: a tela abre preenchida
  v_draft := jsonb_build_object(
    'notes', coalesce(v_occ.notes, ''),
    'decisions', coalesce(v_occ.decisions, ''),
    'transcript', coalesce(v_occ.transcript, ''),
    'attendees', coalesce((select jsonb_agg(a.user_id order by a.user_id) from public.meeting_attendance a
                            where a.occurrence_id = v_occ.id), '[]'::jsonb),
    'present', coalesce((select jsonb_object_agg(a.user_id, a.present) from public.meeting_attendance a
                          where a.occurrence_id = v_occ.id), '{}'::jsonb),
    'advance', false,
    'aiDraft', '',
    'collected', '[]'::jsonb);

  update public.meeting_occurrences
     set registro_pendente = true,
         draft = v_draft,
         registro_reaberto_por = v_uid,
         registro_reaberto_em = now()
   where id = v_occ.id;

  return v_draft;
end;
$function$;

revoke execute on function public.reuniao_reabrir_registro(uuid) from public, anon;
grant execute on function public.reuniao_reabrir_registro(uuid) to authenticated;

notify pgrst, 'reload schema';
