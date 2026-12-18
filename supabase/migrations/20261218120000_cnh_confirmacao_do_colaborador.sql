-- CNH: o colaborador confere e corrige o que a IA leu antes de gravar
-- (LUIZ, 18/12/2026). A validade é o dado que libera ou bloqueia a pessoa
-- para dirigir e nunca pode ficar errada; até aqui a leitura entrava sozinha,
-- sem ninguém ver.
--
-- O envio passa a ter dois passos:
--   1. a leitura guarda o envio como 'leitura' (aguardando o colaborador), sem
--      mexer no cadastro;
--   2. o colaborador confere, corrige se preciso e confirma
--      (`seg_cnh_envio_confirmar`, chamada pelo servidor com a chave de
--      serviço): aí grava, com o que a IA leu e o que ele corrigiu guardados.
-- Continua indo para a Segurança só o que já ia: leitura que falhou de vez e
-- CPF que não deu para confirmar. CPF de outra pessoa continua recusado.

alter table public.seg_cnh_envios drop constraint seg_cnh_envios_status_check;
alter table public.seg_cnh_envios add constraint seg_cnh_envios_status_check
  check (status = any (array['leitura', 'aplicado', 'conferencia', 'recusado']));

create or replace function public.seg_cnh_envio_registrar(p_tenant uuid, p_user uuid, p_arquivo text, p_arquivo_nome text,
  p_lido jsonb, p_status text, p_motivo text, p_numero text, p_categoria text, p_expedicao date, p_vencimento date)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_nome text;
  v_gestores uuid[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  if p_status not in ('leitura', 'aplicado', 'conferencia') then raise exception 'status inválido'; end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.is_active) then
    raise exception 'Colaborador não encontrado.';
  end if;

  insert into public.seg_cnh_envios (tenant_id, user_id, arquivo_path, arquivo_nome, lido, status, motivo,
                                     resolvido_em)
  values (p_tenant, p_user, p_arquivo, p_arquivo_nome, p_lido, p_status, p_motivo,
          case when p_status = 'aplicado' then now() end)
  returning id into v_id;

  -- uma leitura esperando o colaborador por vez: a mais nova vale
  update public.seg_cnh_envios
     set status = 'recusado', motivo = 'Substituído por um envio mais novo.', resolvido_em = now()
   where tenant_id = p_tenant and user_id = p_user and status = 'leitura' and id <> v_id;

  -- a conferência da Segurança só sai quando o envio novo entrou (aplicado ou
  -- conferência); uma leitura ainda não confirmada não tira o anterior da fila
  if p_status in ('aplicado', 'conferencia') then
    update public.seg_cnh_envios
       set status = 'recusado', motivo = 'Substituído por um envio mais novo.', resolvido_em = now()
     where tenant_id = p_tenant and user_id = p_user and status = 'conferencia' and id <> v_id;
  end if;

  if p_status = 'aplicado' then
    perform public.seg_cnh_gravar(p_tenant, p_user, p_numero, p_categoria, p_expedicao, p_vencimento,
                                  'colaborador', p_arquivo, p_user);
  elsif p_status = 'conferencia' then
    select full_name into v_nome from public.profiles where id = p_user;
    v_gestores := array(
      select e.user_id from public.seg_equipe e where e.tenant_id = p_tenant
      union
      select m.user_id from public.memberships m where m.tenant_id = p_tenant and m.is_active and m.is_hr);
    perform public.notify_users_sistema(p_tenant, v_gestores, 'seg_doc_envio',
      'CNH para conferir: ' || coalesce(v_nome, 'colaborador'),
      'A leitura automática não confirmou tudo. Confira o arquivo em Segurança > CNH e Toxicológico.');
  end if;
  return v_id;
end;
$function$;

-- O colaborador confirmou (e talvez corrigiu) o que a IA leu.
create or replace function public.seg_cnh_envio_confirmar(p_envio uuid, p_user uuid, p_numero text, p_categoria text,
  p_expedicao date, p_vencimento date, p_corrigidos text[])
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  e public.seg_cnh_envios%rowtype;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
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

  -- as mesmas regras da tela, aqui de novo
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

  update public.seg_cnh_envios
     set status = 'aplicado', resolvido_em = now(), resolvido_por = p_user,
         lido = coalesce(lido, '{}'::jsonb) || jsonb_build_object(
           'confirmado', jsonb_build_object('numero', p_numero, 'categoria', p_categoria,
                                            'emissao', p_expedicao, 'validade', p_vencimento),
           'corrigidos', to_jsonb(coalesce(p_corrigidos, '{}'::text[])))
   where id = p_envio;

  update public.seg_cnh_envios
     set status = 'recusado', motivo = 'Substituído por um envio mais novo.', resolvido_em = now()
   where tenant_id = e.tenant_id and user_id = p_user and status = 'conferencia' and id <> p_envio;

  perform public.seg_cnh_gravar(e.tenant_id, p_user, p_numero, p_categoria, p_expedicao, p_vencimento,
                                'colaborador', e.arquivo_path, p_user);

  -- no histórico, o que o colaborador corrigiu em relação à leitura
  if coalesce(array_length(p_corrigidos, 1), 0) > 0 then
    select h.id into v_hist from public.seg_docs_historico h
     where h.tenant_id = e.tenant_id and h.user_id = p_user and h.tipo = 'cnh' and h.origem = 'colaborador'
       and h.em >= now() - interval '1 minute'
     order by h.em desc limit 1;
    if v_hist is not null then
      update public.seg_docs_historico
         set depois = depois || jsonb_build_object('corrigidos', to_jsonb(p_corrigidos),
                                                   'lido_pela_ia', jsonb_build_object(
                                                     'numero', e.lido ->> 'numero', 'categoria', e.lido ->> 'categoria',
                                                     'emissao', e.lido ->> 'emissao', 'validade', e.lido ->> 'validade'))
       where id = v_hist;
    end if;
  end if;
end;
$function$;

-- A tela do colaborador: a leitura que espera a confirmação dele volta junto.
create or replace function public.seg_doc_minha(p_tenant uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select case when not public.is_tenant_member(p_tenant) then null else (
    select jsonb_build_object(
      'hoje', (now() at time zone 'America/Sao_Paulo')::date,
      'funcao', po.name,
      'exige_cnh', coalesce(f.exige_cnh, false),
      'categoria_minima', f.categoria_minima,
      'exige_toxicologico', coalesce(f.exige_toxicologico, false),
      'cnh', (select jsonb_build_object('numero', c.numero, 'categoria', c.categoria, 'expedicao', c.expedicao,
                                        'vencimento', c.vencimento, 'origem', c.origem, 'atualizado_em', c.atualizado_em, 'tem_arquivo', c.arquivo_path is not null)
                from public.seg_cnh c where c.tenant_id = p_tenant and c.user_id = m.user_id),
      'toxicologico', (select jsonb_build_object('data_exame', t.data_exame, 'vencimento', t.vencimento,
                                                 'origem', t.origem, 'atualizado_em', t.atualizado_em)
                from public.seg_toxicologico t where t.tenant_id = p_tenant and t.user_id = m.user_id),
      'ultimo_envio', (select jsonb_build_object('id', e.id, 'status', e.status, 'motivo', e.motivo, 'criado_em', e.criado_em,
                                                 'resolvido_em', e.resolvido_em,
                                                 'lido', case when e.status = 'leitura' and e.criado_em >= now() - interval '24 hours'
                                                              then e.lido end)
                         from public.seg_cnh_envios e
                        where e.tenant_id = p_tenant and e.user_id = m.user_id
                        order by e.criado_em desc limit 1))
      from public.memberships m
      left join public.positions po on po.id = m.position_id
      left join public.seg_doc_funcoes f on f.tenant_id = p_tenant and f.funcao = public.seg_funcao_base(po.name)
     where m.tenant_id = p_tenant and m.user_id = (select auth.uid())
     limit 1)
  end;
$function$;

revoke execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) from public, anon, authenticated;
revoke execute on function public.seg_cnh_envio_confirmar(uuid, uuid, text, text, date, date, text[]) from public, anon, authenticated;
grant execute on function public.seg_cnh_envio_confirmar(uuid, uuid, text, text, date, date, text[]) to service_role;
revoke execute on function public.seg_doc_minha(uuid) from public, anon;

notify pgrst, 'reload schema';
