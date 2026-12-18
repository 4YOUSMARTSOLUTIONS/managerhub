-- `seg_cnh_envio_confirmar` passa a calcular ela mesma o que o colaborador
-- corrigiu, comparando com a leitura guardada no envio, em vez de receber a
-- lista do servidor (18/12/2026). Assim o registro não depende de ninguém
-- informar certo o que mudou.
drop function if exists public.seg_cnh_envio_confirmar(uuid, uuid, text, text, date, date, text[]);

create or replace function public.seg_cnh_envio_confirmar(p_envio uuid, p_user uuid, p_numero text, p_categoria text,
  p_expedicao date, p_vencimento date)
returns text[]
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  e public.seg_cnh_envios%rowtype;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_corrigidos text[] := '{}';
  v_hist uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  select * into e from public.seg_cnh_envios where id = p_envio for update;
  if not found or e.user_id is distinct from p_user then
    raise exception 'Envio não encontrado.';
  end if;
  if e.status <> 'leitura' then
    raise exception 'Este envio já foi resolvido. Envie a CNH de novo.';
  end if;
  if e.criado_em < now() - interval '24 hours' then
    raise exception 'A leitura passou de 24 horas. Envie a CNH de novo.';
  end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = e.tenant_id and m.user_id = p_user and m.is_active) then
    raise exception 'Colaborador não encontrado.';
  end if;

  if p_numero is null or p_numero !~ '^\d{11}$' then raise exception 'Número de registro inválido.'; end if;
  if p_categoria is null or p_categoria not in ('A', 'B', 'AB', 'C', 'AC', 'D', 'AD', 'E', 'AE') then
    raise exception 'Categoria inválida.';
  end if;
  if p_expedicao is null or p_vencimento is null then raise exception 'Informe a emissão e a validade.'; end if;
  if p_expedicao > v_hoje then raise exception 'A emissão não pode ser depois de hoje.'; end if;
  if p_vencimento <= p_expedicao then raise exception 'A validade precisa ser depois da emissão.'; end if;
  if p_vencimento > p_expedicao + interval '10 years 60 days' then
    raise exception 'A validade passa de 10 anos depois da emissão. Confira as datas na sua CNH.';
  end if;

  -- o que mudou em relação à leitura (campo em branco na leitura e preenchido conta)
  if p_numero is distinct from (e.lido ->> 'numero') then v_corrigidos := array_append(v_corrigidos, 'numero'); end if;
  if p_categoria is distinct from (e.lido ->> 'categoria') then v_corrigidos := array_append(v_corrigidos, 'categoria'); end if;
  if p_expedicao::text is distinct from (e.lido ->> 'emissao') then v_corrigidos := array_append(v_corrigidos, 'emissao'); end if;
  if p_vencimento::text is distinct from (e.lido ->> 'validade') then v_corrigidos := array_append(v_corrigidos, 'validade'); end if;

  update public.seg_cnh_envios
     set status = 'aplicado', resolvido_em = now(), resolvido_por = p_user,
         lido = coalesce(lido, '{}'::jsonb) || jsonb_build_object(
           'confirmado', jsonb_build_object('numero', p_numero, 'categoria', p_categoria,
                                            'emissao', p_expedicao, 'validade', p_vencimento),
           'corrigidos', to_jsonb(v_corrigidos))
   where id = p_envio;

  update public.seg_cnh_envios
     set status = 'recusado', motivo = 'Substituído por um envio mais novo.', resolvido_em = now()
   where tenant_id = e.tenant_id and user_id = p_user and status = 'conferencia' and id <> p_envio;

  perform public.seg_cnh_gravar(e.tenant_id, p_user, p_numero, p_categoria, p_expedicao, p_vencimento,
                                'colaborador', e.arquivo_path, p_user);

  -- no histórico, o que o colaborador corrigiu e o que a IA tinha lido
  if coalesce(array_length(v_corrigidos, 1), 0) > 0 then
    select h.id into v_hist from public.seg_docs_historico h
     where h.tenant_id = e.tenant_id and h.user_id = p_user and h.tipo = 'cnh' and h.origem = 'colaborador'
       and h.em >= now() - interval '1 minute'
     order by h.em desc limit 1;
    if v_hist is not null then
      update public.seg_docs_historico
         set depois = depois || jsonb_build_object('corrigidos', to_jsonb(v_corrigidos),
                                                   'lido_pela_ia', jsonb_build_object(
                                                     'numero', e.lido ->> 'numero', 'categoria', e.lido ->> 'categoria',
                                                     'emissao', e.lido ->> 'emissao', 'validade', e.lido ->> 'validade'))
       where id = v_hist;
    end if;
  end if;
  return v_corrigidos;
end;
$function$;

revoke execute on function public.seg_cnh_envio_confirmar(uuid, uuid, text, text, date, date) from public, anon, authenticated;
grant execute on function public.seg_cnh_envio_confirmar(uuid, uuid, text, text, date, date) to service_role;

notify pgrst, 'reload schema';
