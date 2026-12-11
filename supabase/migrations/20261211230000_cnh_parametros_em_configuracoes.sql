-- CNH e Toxicológico: os parâmetros saem da tela da Segurança e vão para
-- Configurações > Segurança (LUIZ, 11/12/2026). A leitura dos parâmetros do
-- resumo passa a trazer também o estado dos avisos, para a subaba carregar
-- tudo sozinha.
do $do$
declare
  v_def text := pg_get_functiondef('public.seg_docs_resumo_ler(uuid)'::regprocedure);
  a text := $a$  return jsonb_build_object(
    'equipe_seguranca',$a$;
begin
  if position(a in v_def) = 0 then raise exception 'âncora não encontrada em seg_docs_resumo_ler'; end if;
  execute replace(v_def, a, $a$  return jsonb_build_object(
    'avisos_desde', (select c.avisos_desde from public.seg_docs_config c where c.tenant_id = p_tenant),
    'equipe_seguranca',$a$);
end $do$;
revoke execute on function public.seg_docs_resumo_ler(uuid) from public, anon;
grant execute on function public.seg_docs_resumo_ler(uuid) to authenticated;
notify pgrst, 'reload schema';
