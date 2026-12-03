-- Comentário de ação com anexos (LUIZ, 03/12/2026).
--
-- Quem trata a ação passa a poder mandar imagens e documentos junto do
-- comentário. O arquivo é um anexo da ação como os outros (mesmo bucket, mesma
-- tabela, mesma regra de leitura: `can_view_action`), mas marcado com o
-- comentário de onde veio (`event_id`). Aparece no histórico, embaixo do texto,
-- e não na lista de anexos do cadastro da ação.
--
-- Quem grava:
--   - o servidor sobe o arquivo (service role), porque a policy do bucket só
--     deixa gravar quem gere a ação, e o responsável também comenta;
--   - `demanda_comentar` confere tudo de novo e grava o comentário e os anexos
--     na mesma transação: quem vê a ação, caminho dentro da pasta da ação,
--     objeto existente no bucket e ainda sem dono.

-- 1. De qual comentário veio o anexo ---------------------------------------------

alter table public.action_attachments
  add column if not exists event_id uuid references public.demanda_events(id) on delete cascade;
create index if not exists action_attachments_event_idx
  on public.action_attachments (event_id) where event_id is not null;

-- 2. Comentar, com ou sem anexos ---------------------------------------------------
--
-- `p_anexos`: [{ path, filename, size, contentType }], já no bucket
-- action-attachments, em `<empresa>/<ação>/<arquivo>`. O texto continua
-- obrigatório: o histórico, o e-mail e a exportação leem o comentário.
-- Os nomes dos arquivos vão em `meta.anexos`, que o aviso por e-mail lê.

create or replace function public.demanda_comentar(p_demanda uuid, p_body text, p_anexos jsonb default '[]'::jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_tenant uuid;
  v_action uuid;
  v_requester uuid;
  v_desc text;
  v_event uuid;
  v_rec uuid[];
  v_anexos jsonb := coalesce(p_anexos, '[]'::jsonb);
  v_nomes jsonb;
  x jsonb;
  v_path text;
begin
  select d.tenant_id, d.action_id, a.requester_id, d.description
    into v_tenant, v_action, v_requester, v_desc
    from public.action_demandas d
    join public.actions a on a.id = d.action_id
   where d.id = p_demanda;
  if v_tenant is null then
    raise exception 'Ação não encontrada';
  end if;
  if not public.is_tenant_member(v_tenant)
     or not exists (select 1 from public.actions a where a.id = v_action and public.can_view_action(a.*)) then
    raise exception 'Sem permissão';
  end if;
  if coalesce(trim(p_body), '') = '' then
    raise exception 'Comentário vazio';
  end if;
  if jsonb_typeof(v_anexos) <> 'array' then
    raise exception 'Anexos inválidos';
  end if;
  if jsonb_array_length(v_anexos) > 10 then
    raise exception 'No máximo 10 arquivos por comentário.';
  end if;

  for x in select e from jsonb_array_elements(v_anexos) e loop
    v_path := x ->> 'path';
    if v_path is null
       or v_path !~ ('^' || v_tenant::text || '/' || v_action::text || '/[^/]+$') then
      raise exception 'Anexo inválido';
    end if;
    if coalesce(trim(x ->> 'filename'), '') = '' then
      raise exception 'Anexo sem nome';
    end if;
    if not exists (select 1 from storage.objects o
                    where o.bucket_id = 'action-attachments' and o.name = v_path) then
      raise exception 'O arquivo % não chegou ao armazenamento. Envie de novo.', x ->> 'filename';
    end if;
    if exists (select 1 from public.action_attachments a where a.path = v_path) then
      raise exception 'Anexo já registrado';
    end if;
  end loop;

  select coalesce(jsonb_agg(e ->> 'filename'), '[]'::jsonb) into v_nomes
    from jsonb_array_elements(v_anexos) e;

  insert into public.demanda_events (tenant_id, demanda_id, type, actor_id, body, meta)
  values (v_tenant, p_demanda, 'comment', v_uid, trim(p_body),
          case when jsonb_array_length(v_anexos) > 0 then jsonb_build_object('anexos', v_nomes) else '{}'::jsonb end)
  returning id into v_event;

  insert into public.action_attachments
    (action_id, demanda_id, event_id, tenant_id, path, filename, size, content_type, uploaded_by)
  select v_action, p_demanda, v_event, v_tenant, e ->> 'path', trim(e ->> 'filename'),
         nullif(e ->> 'size', '')::bigint, nullif(e ->> 'contentType', ''), v_uid
    from jsonb_array_elements(v_anexos) e;

  -- o mesmo aviso do comentário de sempre (com o e-mail ligado, sai pelos avisos)
  v_rec := array(select distinct u from unnest(
      array(select user_id from public.action_demanda_assignees where demanda_id = p_demanda)
      || array[v_requester]
      || array(select user_id from public.action_cc where action_id = v_action)) u
    where u is not null and u <> v_uid);
  perform public.notify_users(v_tenant, v_rec, 'comment', 'Novo comentário', v_desc, p_demanda);

  return v_event;
end;
$function$;

revoke execute on function public.demanda_comentar(uuid, text, jsonb) from public, anon;
grant execute on function public.demanda_comentar(uuid, text, jsonb) to authenticated;

-- 3. A lista de ações mostra só os anexos do cadastro -----------------------------
--
-- O anexo de comentário mora no histórico. Na lista e no quadro "Anexos" do
-- painel ele apareceria duas vezes, fora do contexto do comentário.

do $patch$
declare
  v_def text := pg_get_functiondef('public.acoes_da_pagina(uuid[])'::regprocedure);
  v_de text := E'from public.action_attachments an\n   where an.action_id in (select v.id from vis v)';
  v_para text := E'from public.action_attachments an\n   where an.action_id in (select v.id from vis v)\n     and an.event_id is null';
begin
  if position(v_de in v_def) = 0 then
    raise exception 'acoes_da_pagina mudou: trecho dos anexos não encontrado';
  end if;
  execute replace(v_def, v_de, v_para);
end;
$patch$;

revoke execute on function public.acoes_da_pagina(uuid[]) from public, anon;

-- 4. O e-mail do comentário diz que há anexos -------------------------------------

do $patch$
declare
  v_def text := pg_get_functiondef(
    (select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'avisos_processar_acao'));
  v_de text := $$jsonb_build_object('evento', 'comentario', 'texto', m.texto)$$;
  v_para text := $$jsonb_build_object('evento', 'comentario', 'texto', m.texto, 'anexos', m.meta -> 'anexos')$$;
begin
  if position(v_de in v_def) = 0 then
    raise exception 'avisos_processar_acao mudou: trecho do comentário não encontrado';
  end if;
  execute replace(v_def, v_de, v_para);
end;
$patch$;

do $revoke$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'avisos_processar_acao' loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.f);
  end loop;
end;
$revoke$;

notify pgrst, 'reload schema';
