-- A ação de que a pessoa participa aparece mesmo sendo de outra unidade (14/12/2026, LUIZ).
--
-- Quem tem acesso a uma unidade só fica com o recorte preso nela. A ação da FILIAL em que
-- alguém da MATRIZ é responsável sumia da tela: o Feed e o e-mail cobravam duas atrasadas
-- e a lista mostrava uma, sem ter como trocar de unidade.
--
-- `allowed` traz as unidades que a pessoa pode escolher no seletor do topo (a página
-- manda). Fora delas, entra a ação em que ela é responsável, solicitante, criadora ou está
-- em cópia. Para quem alcança a unidade, o seletor continua mandando.
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.search_action_ids(jsonb, integer, integer)'::regprocedure);
  v_novo := replace(v_def, '      then (select array_agg(v::uuid) from jsonb_array_elements_text(p_filters->''units'') v) end as units
',  '      then (select array_agg(v::uuid) from jsonb_array_elements_text(p_filters->''units'') v) end as units,
    case when jsonb_typeof(p_filters->''allowed'') = ''array''
      then (select array_agg(v::uuid) from jsonb_array_elements_text(p_filters->''allowed'') v) end as allowed
');
  if v_novo = v_def then raise exception 'âncora 1 de search_action_ids'; end if;
  v_def := v_novo;
  v_novo := replace(v_def, 'and (f.units is null or a.unit_id is null or a.unit_id = any(f.units))',
'and (f.units is null or a.unit_id is null or a.unit_id = any(f.units)
         -- de unidade que a pessoa não alcança, mas da qual ela participa
         or (a.unit_id <> all(f.allowed)
             and (a.requester_id = ctx.uid
                  or a.created_by = ctx.uid
                  or a.id in (select c.action_id from public.action_cc c where c.user_id = ctx.uid)
                  or a.id in (select d5.action_id from public.action_demandas d5
                              join public.action_demanda_assignees x5 on x5.demanda_id = d5.id
                              where x5.user_id = ctx.uid))))');
  if v_novo = v_def then raise exception 'âncora 2 de search_action_ids'; end if;
  execute v_novo;
end $$;
revoke execute on function public.search_action_ids(jsonb, integer, integer) from public, anon;
