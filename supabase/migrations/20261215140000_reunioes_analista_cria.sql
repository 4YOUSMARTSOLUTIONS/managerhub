-- O nível Analista também cria reuniões (LUIZ, 15/12/2026). Até aqui criavam
-- proprietário, administrador, Gerencial e os níveis Coordenação e Supervisão.
--
-- Checklists não precisam de migração: o nível mínimo é configuração da empresa
-- (`checklist_config.nivel_minimo_id`) e foi trocado de Supervisão para Analista
-- nos dados. Formulários já eram de qualquer pessoa ativa (`formulario_criar`).
do $$
declare
  v_def text := pg_get_functiondef('public.pode_criar_reuniao(uuid)'::regprocedure);
  v_ancora text := 'public.mh_norm(h.name) in (''coordenacao'', ''supervisao'')';
begin
  if (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 then
    raise exception 'âncora não encontrada uma única vez em pode_criar_reuniao';
  end if;
  execute replace(v_def, v_ancora, 'public.mh_norm(h.name) in (''coordenacao'', ''supervisao'', ''analista'')');

  v_def := pg_get_functiondef('public.save_meeting_series(jsonb)'::regprocedure);
  v_ancora := '-- proprietário, administrador, gerencial, Coordenação e Supervisão';
  if (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 then
    raise exception 'âncora não encontrada uma única vez em save_meeting_series';
  end if;
  execute replace(v_def, v_ancora, '-- proprietário, administrador, gerencial, Coordenação, Supervisão e Analista');
end $$;

revoke execute on function public.pode_criar_reuniao(uuid) from public, anon;
revoke execute on function public.save_meeting_series(jsonb) from public, anon;

notify pgrst, 'reload schema';
