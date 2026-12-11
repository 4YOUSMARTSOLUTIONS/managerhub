-- "CNH e Toxicológico" com T maiúsculo (LUIZ, 11/12/2026) também nos avisos
-- do sininho e do e-mail que o banco monta.
do $do$
declare
  f text;
  v_def text;
begin
  foreach f in array array[
    'public.seg_docs_avisar(date)',
    'public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date)'] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if position('CNH e toxicológico' in v_def) = 0 then raise exception 'texto não encontrado em %', f; end if;
    execute replace(v_def, 'CNH e toxicológico', 'CNH e Toxicológico');
  end loop;
end $do$;
revoke execute on function public.seg_docs_avisar(date) from public, anon, authenticated;
revoke execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) to service_role;
