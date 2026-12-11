-- CNH: um envio novo do colaborador fecha o anterior que esperava conferência
-- (LUIZ, 11/12/2026). Sem isso, quem manda de novo (por exemplo, depois da
-- correção da leitura de PDF) deixava o envio velho parado em "Envios para
-- conferir".

do $do$
declare
  v_def text := pg_get_functiondef(
    'public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date)'::regprocedure);
  v_ancora text := $a$  returning id into v_id;
$a$;
begin
  if position(v_ancora in v_def) = 0 then
    raise exception 'âncora não encontrada em seg_cnh_envio_registrar';
  end if;
  execute replace(v_def, v_ancora, v_ancora || $a$
  update public.seg_cnh_envios
     set status = 'recusado', motivo = 'Substituído por um envio mais novo.', resolvido_em = now()
   where tenant_id = p_tenant and user_id = p_user and status = 'conferencia' and id <> v_id;
$a$);
end $do$;

revoke execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) to service_role;
