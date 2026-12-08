-- Regras de uso do Feed (LUIZ, 08/12/2026). A tela "Início" passou a se chamar
-- Feed, e as "regras de convivência" viraram as Regras de uso do Feed, com texto
-- novo (Código de Conduta, Ouvidoria, uso fora do horário).
--
-- O aceite passa a ser POR VERSÃO do texto: mudou o texto (está no app, em
-- src/components/inicio/RegrasDeUso.tsx), sobe-se public.feed_regras_versao()
-- numa migração e todos aceitam de novo. Cada aceite fica guardado com a data,
-- uma linha por versão (é o registro de quem aceitou o quê, e quando).
--
-- O aceite passa a valer também para COMENTAR: comentário é conteúdo publicado.
-- Curtir não pede aceite.
--
-- A tabela estava vazia quando isto foi escrito (ninguém tinha aceitado ainda).

alter table public.feed_regras_aceite add column versao integer not null default 1;
alter table public.feed_regras_aceite drop constraint feed_regras_aceite_pkey;
alter table public.feed_regras_aceite add primary key (tenant_id, user_id, versao);

-- a versão em vigor do texto; subir junto com o texto do app
create or replace function public.feed_regras_versao()
returns integer
language sql
immutable
set search_path to 'public'
as $$ select 1 $$;

-- aceitou a versão em vigor? (interno: as RPCs de escrita perguntam isto)
create or replace function public.feed_regras_aceitas(p_tenant uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.feed_regras_aceite a
     where a.tenant_id = p_tenant and a.user_id = p_user and a.versao = public.feed_regras_versao()
  );
$$;

create or replace function public.feed_aceitar_regras(p_tenant uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  insert into public.feed_regras_aceite (tenant_id, user_id, versao)
  values (p_tenant, auth.uid(), public.feed_regras_versao())
  on conflict (tenant_id, user_id, versao) do nothing;
end;
$$;

-- o que a tela precisa: a versão em vigor e quando a pessoa a aceitou (null = não aceitou)
create or replace function public.feed_minhas_regras(p_tenant uuid)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select jsonb_build_object(
    'versao', public.feed_regras_versao(),
    'aceitoEm', (
      select a.aceito_em from public.feed_regras_aceite a
       where a.tenant_id = p_tenant and a.user_id = auth.uid() and a.versao = public.feed_regras_versao()
    )
  );
$$;

-- publicar e comentar conferem a versão em vigor; os avisos falam em Feed
do $$
declare
  v_def text;
  v_novo text;
begin
  -- feed_publicar: a mesma conferência, agora pela versão
  v_def := pg_get_functiondef('public.feed_publicar(uuid, text, text, text[], uuid[])'::regprocedure);
  v_novo := replace(v_def,
    $a$  if not exists (select 1 from public.feed_regras_aceite a where a.tenant_id = p_tenant and a.user_id = v_uid) then
    raise exception 'Aceite as regras de convivência antes de publicar.';
  end if;$a$,
    $b$  if not public.feed_regras_aceitas(p_tenant, v_uid) then
    raise exception 'Aceite as Regras de uso do Feed antes de publicar.';
  end if;$b$);
  if v_novo = v_def then raise exception 'feed_publicar: trecho do aceite não encontrado'; end if;
  execute v_novo;

  -- feed_comentar: passa a pedir o aceite
  v_def := pg_get_functiondef('public.feed_comentar(uuid, text)'::regprocedure);
  v_novo := replace(v_def,
    $a$  if v_texto = '' then
    raise exception 'Escreva o comentário.';
  end if;$a$,
    $b$  if not public.feed_regras_aceitas(v_p.tenant_id, v_uid) then
    raise exception 'Aceite as Regras de uso do Feed antes de comentar.';
  end if;
  if v_texto = '' then
    raise exception 'Escreva o comentário.';
  end if;$b$);
  if v_novo = v_def then raise exception 'feed_comentar: trecho do texto não encontrado'; end if;
  execute v_novo;

  -- feed_denunciar: o título do aviso a quem modera
  v_def := pg_get_functiondef('public.feed_denunciar(uuid, uuid, text)'::regprocedure);
  v_novo := replace(v_def,
    $a$case when p_comentario is null then 'Publicação denunciada no Início' else 'Comentário denunciado no Início' end$a$,
    $b$case when p_comentario is null then 'Publicação denunciada no Feed' else 'Comentário denunciado no Feed' end$b$);
  if v_novo = v_def then raise exception 'feed_denunciar: título do aviso não encontrado'; end if;
  execute v_novo;
end $$;

revoke execute on function public.feed_regras_aceitas(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.feed_aceitar_regras(uuid) from public, anon;
grant execute on function public.feed_aceitar_regras(uuid) to authenticated;
revoke execute on function public.feed_minhas_regras(uuid) from public, anon;
grant execute on function public.feed_minhas_regras(uuid) to authenticated;
revoke execute on function public.feed_regras_versao() from public, anon;
grant execute on function public.feed_regras_versao() to authenticated;
revoke execute on function public.feed_publicar(uuid, text, text, text[], uuid[]) from public, anon;
revoke execute on function public.feed_comentar(uuid, text) from public, anon;
revoke execute on function public.feed_denunciar(uuid, uuid, text) from public, anon;

notify pgrst, 'reload schema';
