-- Feed: marcar pessoas e mencionar com @ (LUIZ, 09/12/2026).
--
-- * Marcar pessoas: "com Ana, Pedro e mais 3" na publicação (quem estava junto,
--   quem está na foto). Até 20 por publicação, só colaboradores ativos.
-- * Mencionar com @ no texto da publicação e nos comentários: o "@Nome" fica
--   em destaque e a pessoa é avisada. O texto guarda "@Nome" puro; quem foi
--   mencionado fica em feed_mencoes (a tela destaca o "@Nome" de quem está lá).
-- * Quem foi marcado ou mencionado na publicação pode se desmarcar.
-- * Aviso no sino (e no celular, pelo notifications_push) para cada pessoa
--   nova. Quem foi reconhecido já recebe o aviso do reconhecimento.
--
-- Compatível com o app publicado: feed_publicar(5), feed_editar(2) e
-- feed_comentar(2) seguem funcionando; as versões novas têm mais argumentos e
-- o PostgREST escolhe pela lista de nomes.

-- ── tabelas ────────────────────────────────────────────────────────────────
create table public.feed_marcados (
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index feed_marcados_pessoa on public.feed_marcados (user_id);

create table public.feed_mencoes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  -- nulo = no texto da publicação
  comentario_id uuid references public.feed_comentarios(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index feed_mencoes_no_post on public.feed_mencoes (post_id, user_id) where comentario_id is null;
create unique index feed_mencoes_no_comentario on public.feed_mencoes (comentario_id, user_id) where comentario_id is not null;
create index feed_mencoes_pessoa on public.feed_mencoes (user_id);

-- só pelas funções: a leitura vem pronta em feed_post_json
alter table public.feed_marcados enable row level security;
alter table public.feed_mencoes enable row level security;
revoke all on table public.feed_marcados, public.feed_mencoes from public, anon, authenticated;

-- ── helpers internos ───────────────────────────────────────────────────────
-- trecho do texto para o corpo do aviso
create or replace function public.feed_trecho(p_texto text, p_limite integer)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when coalesce(btrim(p_texto), '') = '' then null
    when char_length(p_texto) > p_limite then left(p_texto, p_limite) || '...'
    else p_texto end;
$$;

-- lista limpa de pessoas: sem nulo, sem repetir, sem quem escreve; todas ativas
create or replace function public.feed_pessoas_validas(p_tenant uuid, p_ids uuid[], p_autor uuid, p_max integer, p_oque text)
returns uuid[]
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v uuid[] := array(select distinct x from unnest(coalesce(p_ids, '{}'::uuid[])) x where x is not null and x <> p_autor);
begin
  if cardinality(v) > p_max then
    raise exception '% no máximo % pessoas.', p_oque, p_max;
  end if;
  if exists (
    select 1 from unnest(v) r
     where not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = r and m.is_active)
  ) then
    raise exception 'Só dá para marcar ou mencionar colaboradores ativos da empresa.';
  end if;
  return v;
end;
$$;

-- grava quem está marcado e quem foi mencionado no texto da publicação e
-- avisa só quem entrou agora (editar não avisa de novo quem já estava)
create or replace function public.feed_salvar_marcacoes(p_post uuid, p_marcados uuid[], p_mencoes uuid[])
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_p public.feed_posts%rowtype;
  v_marc uuid[];
  v_menc uuid[];
  v_antes uuid[];
  v_nome text;
  v_trecho text;
begin
  select * into v_p from public.feed_posts where id = p_post;
  v_marc := public.feed_pessoas_validas(v_p.tenant_id, p_marcados, v_p.autor_id, 20, 'Marque');
  v_menc := public.feed_pessoas_validas(v_p.tenant_id, p_mencoes, v_p.autor_id, 20, 'Mencione');

  v_antes := array(
    select user_id from public.feed_marcados where post_id = p_post
    union
    select user_id from public.feed_mencoes where post_id = p_post and comentario_id is null
  );

  delete from public.feed_marcados where post_id = p_post and not (user_id = any(v_marc));
  insert into public.feed_marcados (post_id, user_id, tenant_id)
  select p_post, x, v_p.tenant_id from unnest(v_marc) x
  on conflict (post_id, user_id) do nothing;

  delete from public.feed_mencoes where post_id = p_post and comentario_id is null and not (user_id = any(v_menc));
  insert into public.feed_mencoes (post_id, comentario_id, user_id, tenant_id)
  select p_post, null, x, v_p.tenant_id from unnest(v_menc) x
  on conflict (post_id, user_id) where comentario_id is null do nothing;

  -- quem saiu: o aviso ainda não lido some
  delete from public.notifications n
   where n.feed_post_id = p_post and n.type in ('feed_marcacao', 'feed_mencao') and not n.is_read
     and not (n.user_id = any(v_marc || v_menc));

  v_nome := public.feed_nome(v_p.autor_id);
  v_trecho := coalesce(public.feed_trecho(v_p.texto, 140), 'Uma foto');
  insert into public.notifications (tenant_id, user_id, type, title, body, feed_post_id)
  select v_p.tenant_id, x,
         case when x = any(v_marc) then 'feed_marcacao' else 'feed_mencao' end,
         v_nome || case when x = any(v_marc) then ' marcou você numa publicação' else ' mencionou você numa publicação' end,
         v_trecho, p_post
    from (select distinct unnest(v_marc || v_menc) x) n
   where not (x = any(v_antes))
     and not exists (select 1 from public.feed_reconhecidos r where r.post_id = p_post and r.user_id = n.x);
end;
$$;

-- ── publicar (versão com marcações) ────────────────────────────────────────
create or replace function public.feed_publicar(
  p_tenant uuid, p_texto text, p_tipo text, p_midias text[], p_reconhecidos uuid[],
  p_marcados uuid[], p_mencoes uuid[]
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_texto text := btrim(coalesce(p_texto, ''));
  v_tipo text := coalesce(nullif(btrim(p_tipo), ''), 'post');
  v_midias text[] := coalesce(p_midias, '{}');
  v_rec uuid[] := array(select distinct x from unnest(coalesce(p_reconhecidos, '{}'::uuid[])) x where x is not null);
  v_id uuid;
  v_path text;
  v_nome text;
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  if not public.feed_regras_aceitas(p_tenant, v_uid) then
    raise exception 'Aceite as Regras de uso do Feed antes de publicar.';
  end if;
  if v_tipo not in ('post', 'reconhecimento') then
    raise exception 'Tipo de publicação inválido.';
  end if;
  if char_length(v_texto) > 5000 then
    raise exception 'O texto passou de 5.000 caracteres.';
  end if;
  if cardinality(v_midias) > 4 then
    raise exception 'Uma publicação leva no máximo 4 fotos.';
  end if;
  if v_texto = '' and cardinality(v_midias) = 0 then
    raise exception 'Escreva algo ou escolha uma foto.';
  end if;
  foreach v_path in array v_midias loop
    if v_path !~ ('^' || p_tenant::text || '/' || v_uid::text || '/[^/]+$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'feed' and o.name = v_path) then
      raise exception 'Uma das fotos não chegou ao armazenamento. Escolha de novo.';
    end if;
  end loop;
  if v_tipo = 'reconhecimento' then
    if cardinality(v_rec) = 0 then
      raise exception 'Escolha quem você quer reconhecer.';
    end if;
    if v_texto = '' then
      raise exception 'Conte o motivo do reconhecimento.';
    end if;
  else
    v_rec := '{}';
  end if;
  if cardinality(v_rec) > 10 then
    raise exception 'Reconheça no máximo 10 pessoas por publicação.';
  end if;
  if v_uid = any(v_rec) then
    raise exception 'O reconhecimento é para outra pessoa.';
  end if;
  if exists (
    select 1 from unnest(v_rec) r
     where not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = r and m.is_active)
  ) then
    raise exception 'Só dá para reconhecer colaboradores ativos da empresa.';
  end if;

  insert into public.feed_posts (tenant_id, autor_id, tipo, texto)
  values (p_tenant, v_uid, v_tipo, v_texto)
  returning id into v_id;

  insert into public.feed_midias (post_id, tenant_id, path, ordem)
  select v_id, p_tenant, m.path, (m.n - 1)::smallint
    from unnest(v_midias) with ordinality as m(path, n);

  if cardinality(v_rec) > 0 then
    insert into public.feed_reconhecidos (post_id, user_id, tenant_id)
    select v_id, r, p_tenant from unnest(v_rec) r;
    v_nome := public.feed_nome(v_uid);
    insert into public.notifications (tenant_id, user_id, type, title, body, feed_post_id)
    select p_tenant, r, 'feed_reconhecimento', 'Você recebeu um reconhecimento',
           v_nome || ': ' || left(v_texto, 140) || case when char_length(v_texto) > 140 then '...' else '' end, v_id
      from unnest(v_rec) r;
  end if;

  perform public.feed_salvar_marcacoes(v_id, p_marcados, p_mencoes);
  return v_id;
end;
$$;

-- a versão antiga (app publicado) passa a ser a nova sem marcações
create or replace function public.feed_publicar(p_tenant uuid, p_texto text, p_tipo text, p_midias text[], p_reconhecidos uuid[])
returns uuid
language sql
security definer
set search_path to 'public'
as $$
  select public.feed_publicar(p_tenant, p_texto, p_tipo, p_midias, p_reconhecidos, '{}'::uuid[], '{}'::uuid[]);
$$;

-- ── editar (versão com marcações) ──────────────────────────────────────────
create or replace function public.feed_editar(p_post uuid, p_texto text, p_marcados uuid[], p_mencoes uuid[])
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_p public.feed_posts%rowtype;
  v_texto text := btrim(coalesce(p_texto, ''));
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found then
    raise exception 'Publicação não encontrada.';
  end if;
  if v_p.autor_id <> auth.uid() then
    raise exception 'Só quem publicou edita a publicação.';
  end if;
  if char_length(v_texto) > 5000 then
    raise exception 'O texto passou de 5.000 caracteres.';
  end if;
  if v_texto = '' and not exists (select 1 from public.feed_midias m where m.post_id = p_post) then
    raise exception 'A publicação ficaria vazia. Para tirá-la do ar, exclua.';
  end if;
  if v_p.tipo = 'reconhecimento' and v_texto = '' then
    raise exception 'O reconhecimento precisa do motivo.';
  end if;
  update public.feed_posts set texto = v_texto, editado_em = now() where id = p_post;
  perform public.feed_salvar_marcacoes(p_post, p_marcados, p_mencoes);
end;
$$;

-- ── comentar (versão com menções) ──────────────────────────────────────────
create or replace function public.feed_comentar(p_post uuid, p_texto text, p_mencoes uuid[])
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_p public.feed_posts%rowtype;
  v_texto text := btrim(coalesce(p_texto, ''));
  v_id uuid;
  v_total integer;
  v_titulo text;
  v_aviso uuid;
  v_menc uuid[];
  v_x uuid;
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found or not public.feed_membro(v_p.tenant_id) then
    raise exception 'Publicação não encontrada.';
  end if;
  if not public.feed_regras_aceitas(v_p.tenant_id, v_uid) then
    raise exception 'Aceite as Regras de uso do Feed antes de comentar.';
  end if;
  if v_texto = '' then
    raise exception 'Escreva o comentário.';
  end if;
  if char_length(v_texto) > 2000 then
    raise exception 'O comentário passou de 2.000 caracteres.';
  end if;
  v_menc := public.feed_pessoas_validas(v_p.tenant_id, p_mencoes, v_uid, 20, 'Mencione');

  insert into public.feed_comentarios (post_id, tenant_id, autor_id, texto)
  values (p_post, v_p.tenant_id, v_uid, v_texto)
  returning id into v_id;

  insert into public.feed_mencoes (post_id, comentario_id, user_id, tenant_id)
  select p_post, v_id, x, v_p.tenant_id from unnest(v_menc) x;

  if v_p.autor_id <> v_uid then
    select count(distinct c.autor_id) into v_total from public.feed_comentarios c
     where c.post_id = p_post and c.excluido_em is null and c.autor_id <> v_p.autor_id;
    v_titulo := public.feed_nome(v_uid) || case
      when v_total > 1 then ' e mais ' || (v_total - 1) || case when v_total = 2 then ' pessoa comentaram' else ' pessoas comentaram' end
      else ' comentou' end || ' sua publicação';
    select n.id into v_aviso from public.notifications n
     where n.user_id = v_p.autor_id and n.feed_post_id = p_post and n.type = 'feed_comentario' and not n.is_read
     limit 1;
    if v_aviso is not null then
      update public.notifications set title = v_titulo, body = left(v_texto, 140), created_at = now() where id = v_aviso;
    else
      insert into public.notifications (tenant_id, user_id, type, title, body, feed_post_id)
      values (v_p.tenant_id, v_p.autor_id, 'feed_comentario', v_titulo, left(v_texto, 140), p_post);
    end if;
  end if;

  -- mencionados no comentário (o autor da publicação já recebe o aviso do comentário);
  -- um aviso não lido por publicação, atualizado a cada nova menção
  v_titulo := public.feed_nome(v_uid) || ' mencionou você num comentário';
  foreach v_x in array v_menc loop
    continue when v_x = v_p.autor_id;
    v_aviso := null;
    select n.id into v_aviso from public.notifications n
     where n.user_id = v_x and n.feed_post_id = p_post and n.type = 'feed_mencao_comentario' and not n.is_read
     limit 1;
    if v_aviso is not null then
      update public.notifications set title = v_titulo, body = public.feed_trecho(v_texto, 140), created_at = now() where id = v_aviso;
    else
      insert into public.notifications (tenant_id, user_id, type, title, body, feed_post_id)
      values (v_p.tenant_id, v_x, 'feed_mencao_comentario', v_titulo, public.feed_trecho(v_texto, 140), p_post);
    end if;
  end loop;
  return v_id;
end;
$$;

create or replace function public.feed_comentar(p_post uuid, p_texto text)
returns uuid
language sql
security definer
set search_path to 'public'
as $$
  select public.feed_comentar(p_post, p_texto, '{}'::uuid[]);
$$;

-- ── desmarcar-se (quem foi marcado ou mencionado na publicação) ────────────
create or replace function public.feed_desmarcar(p_post uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_t uuid;
begin
  select tenant_id into v_t from public.feed_posts where id = p_post and excluido_em is null;
  if v_t is null or not public.feed_membro(v_t) then
    raise exception 'Publicação não encontrada.';
  end if;
  if not exists (select 1 from public.feed_marcados where post_id = p_post and user_id = v_uid)
     and not exists (select 1 from public.feed_mencoes where post_id = p_post and comentario_id is null and user_id = v_uid) then
    raise exception 'Você não está marcado nesta publicação.';
  end if;
  delete from public.feed_marcados where post_id = p_post and user_id = v_uid;
  delete from public.feed_mencoes where post_id = p_post and comentario_id is null and user_id = v_uid;
  delete from public.notifications
   where user_id = v_uid and feed_post_id = p_post and type in ('feed_marcacao', 'feed_mencao');
end;
$$;

-- ── leitura: marcados, mencionados e "sou marcado" ─────────────────────────
create or replace function public.feed_mencionados_json(p_post uuid, p_comentario uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'nome', coalesce(pr.full_name, 'Sem nome'))), '[]'::jsonb)
    from public.feed_mencoes m
    join public.profiles pr on pr.id = m.user_id
   where m.post_id = p_post
     and (m.comentario_id = p_comentario or (p_comentario is null and m.comentario_id is null));
$$;

create or replace function public.feed_post_json(p_post uuid, p_eu uuid, p_modera boolean)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'id', p.id, 'tipo', p.tipo, 'texto', p.texto, 'fixado', p.fixado,
    'criadoEm', p.created_at, 'editadoEm', p.editado_em,
    'autor', jsonb_build_object(
      'id', p.autor_id, 'nome', coalesce(pr.full_name, 'Sem nome'), 'avatar', pr.avatar_url,
      'setor', (select d.name from public.memberships m join public.departments d on d.id = m.department_id
                 where m.tenant_id = p.tenant_id and m.user_id = p.autor_id order by m.created_at limit 1)),
    'midias', coalesce((select jsonb_agg(md.path order by md.ordem) from public.feed_midias md where md.post_id = p.id), '[]'::jsonb),
    'reconhecidos', coalesce((select jsonb_agg(jsonb_build_object('id', r.user_id, 'nome', coalesce(rp.full_name, 'Sem nome')) order by rp.full_name)
                                from public.feed_reconhecidos r join public.profiles rp on rp.id = r.user_id
                               where r.post_id = p.id), '[]'::jsonb),
    'marcados', coalesce((select jsonb_agg(jsonb_build_object('id', k.user_id, 'nome', coalesce(kp.full_name, 'Sem nome'), 'avatar', kp.avatar_url) order by kp.full_name)
                            from public.feed_marcados k join public.profiles kp on kp.id = k.user_id
                           where k.post_id = p.id), '[]'::jsonb),
    'mencionados', public.feed_mencionados_json(p.id, null),
    'souMarcado', p.autor_id <> p_eu and (
      exists (select 1 from public.feed_marcados k where k.post_id = p.id and k.user_id = p_eu)
      or exists (select 1 from public.feed_mencoes k where k.post_id = p.id and k.comentario_id is null and k.user_id = p_eu)),
    'curtidas', (select count(*) from public.feed_curtidas c where c.post_id = p.id),
    'curtidoPorMim', exists (select 1 from public.feed_curtidas c where c.post_id = p.id and c.user_id = p_eu),
    'comentarios', (select count(*) from public.feed_comentarios k where k.post_id = p.id and k.excluido_em is null),
    'ultimosComentarios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', u.id, 'texto', u.texto, 'criadoEm', u.created_at,
               'autor', jsonb_build_object('id', u.autor_id, 'nome', coalesce(up.full_name, 'Sem nome'), 'avatar', up.avatar_url),
               'mencionados', public.feed_mencionados_json(p.id, u.id),
               'podeExcluir', u.autor_id = p_eu or p_modera)
             order by u.created_at)
        from (select k.id, k.texto, k.created_at, k.autor_id
                from public.feed_comentarios k
               where k.post_id = p.id and k.excluido_em is null
               order by k.created_at desc
               limit 3) u
        left join public.profiles up on up.id = u.autor_id
    ), '[]'::jsonb),
    'podeEditar', p.autor_id = p_eu,
    'podeExcluir', p.autor_id = p_eu or p_modera,
    'podeFixar', p_modera
  )
  from public.feed_posts p
  left join public.profiles pr on pr.id = p.autor_id
  where p.id = p_post;
$$;

create or replace function public.feed_comentarios_do_post(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_t uuid;
  v_modera boolean;
begin
  select tenant_id into v_t from public.feed_posts where id = p_post and excluido_em is null;
  if v_t is null or not public.feed_membro(v_t) then
    raise exception 'Publicação não encontrada.';
  end if;
  v_modera := public.feed_modera(v_t);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'texto', c.texto, 'criadoEm', c.created_at,
             'autor', jsonb_build_object('id', c.autor_id, 'nome', coalesce(pr.full_name, 'Sem nome'), 'avatar', pr.avatar_url),
             'mencionados', public.feed_mencionados_json(p_post, c.id),
             'podeExcluir', c.autor_id = auth.uid() or v_modera)
           order by c.created_at)
      from public.feed_comentarios c
      left join public.profiles pr on pr.id = c.autor_id
     where c.post_id = p_post and c.excluido_em is null
  ), '[]'::jsonb);
end;
$$;

-- ── privilégios ────────────────────────────────────────────────────────────
revoke execute on function public.feed_trecho(text, integer) from public, anon, authenticated;
revoke execute on function public.feed_pessoas_validas(uuid, uuid[], uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.feed_salvar_marcacoes(uuid, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.feed_mencionados_json(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.feed_post_json(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.feed_publicar(uuid, text, text, text[], uuid[], uuid[], uuid[]) from public, anon;
revoke execute on function public.feed_publicar(uuid, text, text, text[], uuid[]) from public, anon;
revoke execute on function public.feed_editar(uuid, text, uuid[], uuid[]) from public, anon;
revoke execute on function public.feed_comentar(uuid, text, uuid[]) from public, anon;
revoke execute on function public.feed_comentar(uuid, text) from public, anon;
revoke execute on function public.feed_desmarcar(uuid) from public, anon;
revoke execute on function public.feed_comentarios_do_post(uuid) from public, anon;
grant execute on function public.feed_publicar(uuid, text, text, text[], uuid[], uuid[], uuid[]) to authenticated;
grant execute on function public.feed_publicar(uuid, text, text, text[], uuid[]) to authenticated;
grant execute on function public.feed_editar(uuid, text, uuid[], uuid[]) to authenticated;
grant execute on function public.feed_comentar(uuid, text, uuid[]) to authenticated;
grant execute on function public.feed_comentar(uuid, text) to authenticated;
grant execute on function public.feed_desmarcar(uuid) to authenticated;
grant execute on function public.feed_comentarios_do_post(uuid) to authenticated;

notify pgrst, 'reload schema';
