-- Rede social na tela Início (LUIZ, 07/12/2026), fase 1.
--
-- O Início deixa de ser um Dashboard vazio: banner de comunicados, saudação, o
-- feed (publicações com fotos, curtidas, comentários e reconhecimentos) e uma
-- lateral (reuniões, comunicados, aniversariantes, pendências).
--
-- Decisões do LUIZ:
--   - todos veem o Início, inclusive o nível Operacional;
--   - todos publicam, com moderação: proprietário e administrador excluem o que
--     for de outros, fixam no topo e recebem as denúncias;
--   - aniversariantes com dia e mês, nunca o ano;
--   - até 4 fotos por publicação (vídeo fica para depois), tipo "Reconhecer
--     alguém" com aviso no sino, curtidas e comentários com aviso AGRUPADO no
--     sino (um aviso não lido por publicação, atualizado), sem e-mail;
--   - regras de convivência aceitas antes da primeira publicação.
--
-- Escrita só pelas funções abaixo (guarda no corpo). Fotos no bucket privado
-- `feed`, servidas por link assinado. Excluir é lógico (excluido_em): some do
-- feed e dos avisos, o registro fica.

-- ── tabelas ────────────────────────────────────────────────────────────────
create table public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  autor_id uuid not null references public.profiles(id) on delete cascade,
  tipo text not null default 'post',
  texto text not null default '',
  fixado boolean not null default false,
  fixado_em timestamptz,
  editado_em timestamptz,
  excluido_em timestamptz,
  excluido_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint feed_posts_tipo check (tipo in ('post', 'reconhecimento')),
  constraint feed_posts_texto check (char_length(texto) <= 5000)
);
create index feed_posts_recentes on public.feed_posts (tenant_id, created_at desc) where excluido_em is null;

create table public.feed_midias (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  path text not null,
  ordem smallint not null default 0,
  created_at timestamptz not null default now()
);
create index feed_midias_post on public.feed_midias (post_id, ordem);

create table public.feed_reconhecidos (
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  primary key (post_id, user_id)
);
create index feed_reconhecidos_pessoa on public.feed_reconhecidos (user_id);

create table public.feed_curtidas (
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index feed_curtidas_pessoa on public.feed_curtidas (user_id);

create table public.feed_comentarios (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  autor_id uuid not null references public.profiles(id) on delete cascade,
  texto text not null,
  excluido_em timestamptz,
  excluido_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint feed_comentarios_texto check (btrim(texto) <> '' and char_length(texto) <= 2000)
);
create index feed_comentarios_post on public.feed_comentarios (post_id, created_at);

create table public.feed_denuncias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  comentario_id uuid references public.feed_comentarios(id) on delete cascade,
  denunciante_id uuid references public.profiles(id) on delete set null,
  motivo text,
  created_at timestamptz not null default now()
);

create table public.feed_regras_aceite (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  aceito_em timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

-- o aviso do sino aponta para a publicação (excluir a publicação tira o aviso)
alter table public.notifications
  add column feed_post_id uuid references public.feed_posts(id) on delete cascade;
create index notifications_feed_post on public.notifications (feed_post_id) where feed_post_id is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feed', 'feed', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- ── leitura: só membros da empresa; escrita só pelas funções ───────────────
alter table public.feed_posts enable row level security;
alter table public.feed_midias enable row level security;
alter table public.feed_reconhecidos enable row level security;
alter table public.feed_curtidas enable row level security;
alter table public.feed_comentarios enable row level security;
alter table public.feed_denuncias enable row level security;
alter table public.feed_regras_aceite enable row level security;

revoke all on table public.feed_posts, public.feed_midias, public.feed_reconhecidos, public.feed_curtidas,
  public.feed_comentarios, public.feed_denuncias, public.feed_regras_aceite from public, anon, authenticated;
grant select on table public.feed_posts, public.feed_midias, public.feed_reconhecidos, public.feed_curtidas,
  public.feed_comentarios, public.feed_regras_aceite to authenticated;

create policy feed_posts_leitura on public.feed_posts for select to authenticated
  using (excluido_em is null and public.is_tenant_member(tenant_id));
create policy feed_midias_leitura on public.feed_midias for select to authenticated
  using (public.is_tenant_member(tenant_id));
create policy feed_reconhecidos_leitura on public.feed_reconhecidos for select to authenticated
  using (public.is_tenant_member(tenant_id));
create policy feed_curtidas_leitura on public.feed_curtidas for select to authenticated
  using (public.is_tenant_member(tenant_id));
create policy feed_comentarios_leitura on public.feed_comentarios for select to authenticated
  using (excluido_em is null and public.is_tenant_member(tenant_id));
create policy feed_regras_aceite_proprio on public.feed_regras_aceite for select to authenticated
  using (user_id = (select auth.uid()));

-- ── guardas ────────────────────────────────────────────────────────────────
-- membro ATIVO da empresa (is_tenant_member não olha is_active)
create or replace function public.feed_membro(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.is_super_admin() or exists (
    select 1 from public.memberships m
     where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
  );
$$;

create or replace function public.feed_modera(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]);
$$;

-- nome de quem age, para os avisos
create or replace function public.feed_nome(p_user uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(nullif(btrim(p.full_name), ''), 'Alguém') from public.profiles p where p.id = p_user;
$$;

-- ── regras de convivência ──────────────────────────────────────────────────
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
  insert into public.feed_regras_aceite (tenant_id, user_id) values (p_tenant, auth.uid())
  on conflict (tenant_id, user_id) do nothing;
end;
$$;

-- ── publicar ───────────────────────────────────────────────────────────────
-- p_midias: caminhos no bucket `feed` (`<tenant>/<autor>/<arquivo>`), na ordem.
create or replace function public.feed_publicar(
  p_tenant uuid, p_texto text, p_tipo text, p_midias text[], p_reconhecidos uuid[]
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
  if not exists (select 1 from public.feed_regras_aceite a where a.tenant_id = p_tenant and a.user_id = v_uid) then
    raise exception 'Aceite as regras de convivência antes de publicar.';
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

  return v_id;
end;
$$;

-- ── editar o texto (só o autor) ────────────────────────────────────────────
create or replace function public.feed_editar(p_post uuid, p_texto text)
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
end;
$$;

-- ── excluir (o autor ou quem modera) ───────────────────────────────────────
create or replace function public.feed_excluir(p_post uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_p public.feed_posts%rowtype;
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found then
    raise exception 'Publicação não encontrada.';
  end if;
  if v_p.autor_id <> auth.uid() and not public.feed_modera(v_p.tenant_id) then
    raise exception 'Só quem publicou, o proprietário ou o administrador excluem a publicação.';
  end if;
  update public.feed_posts set excluido_em = now(), excluido_por = auth.uid(), fixado = false where id = p_post;
  delete from public.notifications where feed_post_id = p_post;
end;
$$;

-- ── fixar no topo (quem modera) ────────────────────────────────────────────
create or replace function public.feed_fixar(p_post uuid, p_fixar boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_p public.feed_posts%rowtype;
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found then
    raise exception 'Publicação não encontrada.';
  end if;
  if not public.feed_modera(v_p.tenant_id) then
    raise exception 'Só o proprietário ou o administrador fixam publicações.';
  end if;
  update public.feed_posts
     set fixado = coalesce(p_fixar, false), fixado_em = case when coalesce(p_fixar, false) then now() end
   where id = p_post;
end;
$$;

-- ── curtir / descurtir; devolve o total ────────────────────────────────────
-- O autor recebe UM aviso não lido por publicação, atualizado a cada curtida
-- ("Ana e mais 5 curtiram"), para o sino não encher.
create or replace function public.feed_curtir(p_post uuid, p_curtir boolean)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_p public.feed_posts%rowtype;
  v_total integer;
  v_titulo text;
  v_aviso uuid;
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found or not public.feed_membro(v_p.tenant_id) then
    raise exception 'Publicação não encontrada.';
  end if;

  if coalesce(p_curtir, false) then
    insert into public.feed_curtidas (post_id, user_id, tenant_id) values (p_post, v_uid, v_p.tenant_id)
    on conflict (post_id, user_id) do nothing;
  else
    delete from public.feed_curtidas where post_id = p_post and user_id = v_uid;
  end if;
  select count(*) into v_total from public.feed_curtidas where post_id = p_post;

  if coalesce(p_curtir, false) and v_p.autor_id <> v_uid then
    v_titulo := public.feed_nome(v_uid) || case
      when v_total > 1 then ' e mais ' || (v_total - 1) || case when v_total = 2 then ' pessoa curtiram' else ' pessoas curtiram' end
      else ' curtiu' end || ' sua publicação';
    select n.id into v_aviso from public.notifications n
     where n.user_id = v_p.autor_id and n.feed_post_id = p_post and n.type = 'feed_curtida' and not n.is_read
     limit 1;
    if v_aviso is not null then
      update public.notifications set title = v_titulo, created_at = now() where id = v_aviso;
    else
      insert into public.notifications (tenant_id, user_id, type, title, body, feed_post_id)
      values (v_p.tenant_id, v_p.autor_id, 'feed_curtida', v_titulo,
              coalesce(nullif(left(v_p.texto, 120), ''), 'Sua foto'), p_post);
    end if;
  end if;
  return v_total;
end;
$$;

-- ── comentar ───────────────────────────────────────────────────────────────
create or replace function public.feed_comentar(p_post uuid, p_texto text)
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
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found or not public.feed_membro(v_p.tenant_id) then
    raise exception 'Publicação não encontrada.';
  end if;
  if v_texto = '' then
    raise exception 'Escreva o comentário.';
  end if;
  if char_length(v_texto) > 2000 then
    raise exception 'O comentário passou de 2.000 caracteres.';
  end if;
  insert into public.feed_comentarios (post_id, tenant_id, autor_id, texto)
  values (p_post, v_p.tenant_id, v_uid, v_texto)
  returning id into v_id;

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
  return v_id;
end;
$$;

-- ── excluir comentário (quem comentou ou quem modera) ──────────────────────
create or replace function public.feed_excluir_comentario(p_comentario uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c public.feed_comentarios%rowtype;
begin
  select * into v_c from public.feed_comentarios where id = p_comentario and excluido_em is null;
  if not found then
    raise exception 'Comentário não encontrado.';
  end if;
  if v_c.autor_id <> auth.uid() and not public.feed_modera(v_c.tenant_id) then
    raise exception 'Só quem comentou, o proprietário ou o administrador excluem o comentário.';
  end if;
  update public.feed_comentarios set excluido_em = now(), excluido_por = auth.uid() where id = p_comentario;
end;
$$;

-- ── denunciar (avisa quem modera) ──────────────────────────────────────────
create or replace function public.feed_denunciar(p_post uuid, p_comentario uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_p public.feed_posts%rowtype;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  select * into v_p from public.feed_posts where id = p_post and excluido_em is null;
  if not found or not public.feed_membro(v_p.tenant_id) then
    raise exception 'Publicação não encontrada.';
  end if;
  if p_comentario is not null and not exists (
    select 1 from public.feed_comentarios c where c.id = p_comentario and c.post_id = p_post and c.excluido_em is null
  ) then
    raise exception 'Comentário não encontrado.';
  end if;
  insert into public.feed_denuncias (tenant_id, post_id, comentario_id, denunciante_id, motivo)
  values (v_p.tenant_id, p_post, p_comentario, auth.uid(), left(v_motivo, 500));

  insert into public.notifications (tenant_id, user_id, type, title, body, feed_post_id)
  select v_p.tenant_id, m.user_id, 'feed_denuncia',
         case when p_comentario is null then 'Publicação denunciada no Início' else 'Comentário denunciado no Início' end,
         coalesce(v_motivo, 'Sem motivo informado.'), p_post
    from public.memberships m
   where m.tenant_id = v_p.tenant_id and m.is_active and m.role in ('owner', 'admin')
     and m.user_id <> auth.uid();
end;
$$;

-- ── leitura do feed ────────────────────────────────────────────────────────
-- Uma publicação no formato da tela.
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
    'curtidas', (select count(*) from public.feed_curtidas c where c.post_id = p.id),
    'curtidoPorMim', exists (select 1 from public.feed_curtidas c where c.post_id = p.id and c.user_id = p_eu),
    'comentarios', (select count(*) from public.feed_comentarios k where k.post_id = p.id and k.excluido_em is null),
    'podeEditar', p.autor_id = p_eu,
    'podeExcluir', p.autor_id = p_eu or p_modera,
    'podeFixar', p_modera
  )
  from public.feed_posts p
  left join public.profiles pr on pr.id = p.autor_id
  where p.id = p_post;
$$;

-- Uma página: as fixadas vêm só na primeira; depois, das mais novas para as mais
-- antigas, a partir de `p_antes` (o cursor é a data da última da página).
create or replace function public.feed_pagina(p_tenant uuid, p_antes timestamptz default null, p_limite integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_eu uuid := auth.uid();
  v_modera boolean;
  v_lim integer := least(greatest(coalesce(p_limite, 10), 1), 30);
  v_fixadas jsonb := '[]'::jsonb;
  v_lista jsonb;
  v_cursor timestamptz;
  v_mais boolean;
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  v_modera := public.feed_modera(p_tenant);

  if p_antes is null then
    select coalesce(jsonb_agg(public.feed_post_json(p.id, v_eu, v_modera) order by p.fixado_em desc), '[]'::jsonb)
      into v_fixadas
      from public.feed_posts p
     where p.tenant_id = p_tenant and p.excluido_em is null and p.fixado;
  end if;

  select coalesce(jsonb_agg(public.feed_post_json(x.id, v_eu, v_modera) order by x.created_at desc), '[]'::jsonb),
         min(x.created_at)
    into v_lista, v_cursor
    from (
      select p.id, p.created_at
        from public.feed_posts p
       where p.tenant_id = p_tenant and p.excluido_em is null and not p.fixado
         and (p_antes is null or p.created_at < p_antes)
       order by p.created_at desc
       limit v_lim
    ) x;

  -- há mais depois desta página?
  select count(*) > v_lim into v_mais from (
    select 1 from public.feed_posts p
     where p.tenant_id = p_tenant and p.excluido_em is null and not p.fixado
       and (p_antes is null or p.created_at < p_antes)
     limit v_lim + 1
  ) t;

  return jsonb_build_object('fixadas', v_fixadas, 'itens', v_lista, 'cursor', v_cursor, 'haMais', v_mais);
end;
$$;

-- Uma publicação só (o aviso do sino abre ela).
create or replace function public.feed_publicacao(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_t uuid;
begin
  select tenant_id into v_t from public.feed_posts where id = p_post and excluido_em is null;
  if v_t is null or not public.feed_membro(v_t) then
    return null;
  end if;
  return public.feed_post_json(p_post, auth.uid(), public.feed_modera(v_t));
end;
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
             'podeExcluir', c.autor_id = auth.uid() or v_modera)
           order by c.created_at)
      from public.feed_comentarios c
      left join public.profiles pr on pr.id = c.autor_id
     where c.post_id = p_post and c.excluido_em is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.feed_curtidas_do_post(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_t uuid;
begin
  select tenant_id into v_t from public.feed_posts where id = p_post and excluido_em is null;
  if v_t is null or not public.feed_membro(v_t) then
    raise exception 'Publicação não encontrada.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.user_id, 'nome', coalesce(pr.full_name, 'Sem nome'), 'avatar', pr.avatar_url)
           order by c.created_at desc)
      from public.feed_curtidas c left join public.profiles pr on pr.id = c.user_id
     where c.post_id = p_post
  ), '[]'::jsonb);
end;
$$;

-- Quantas publicações de outras pessoas chegaram depois de `p_desde`.
create or replace function public.feed_novas_desde(p_tenant uuid, p_desde timestamptz)
returns integer
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.feed_membro(p_tenant) then
    return 0;
  end if;
  return (select count(*) from public.feed_posts p
           where p.tenant_id = p_tenant and p.excluido_em is null
             and p.created_at > p_desde and p.autor_id <> auth.uid());
end;
$$;

-- ── lateral: aniversariantes e tempo de casa nos próximos dias ─────────────
-- Do nascimento sai só o dia e o mês (nunca o ano). 29/02 vira 28/02 em ano
-- que não é bissexto. Tempo de casa só a partir de 1 ano.
create or replace function public.inicio_datas_proximas(p_tenant uuid, p_dias integer default 7)
returns table (user_id uuid, nome text, avatar text, dia date, tipo text, anos integer)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_fim date := v_hoje + least(greatest(coalesce(p_dias, 7), 0), 31);
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  return query
  with ativos as (
    select distinct on (m.user_id) m.user_id as uid, m.admission_date, p.full_name, p.avatar_url, p.birth_date
      from public.memberships m join public.profiles p on p.id = m.user_id
     where m.tenant_id = p_tenant and m.is_active
     order by m.user_id, m.created_at
  ),
  anos as (select generate_series(extract(year from v_hoje)::int, extract(year from v_fim)::int) as ano),
  datas as (
    select a.uid, a.full_name, a.avatar_url, 'aniversario'::text as tipo, null::int as anos,
           make_date(an.ano, extract(month from a.birth_date)::int,
             least(extract(day from a.birth_date)::int,
                   extract(day from (make_date(an.ano, extract(month from a.birth_date)::int, 1) + interval '1 month - 1 day'))::int)) as dia
      from ativos a cross join anos an where a.birth_date is not null
    union all
    select a.uid, a.full_name, a.avatar_url, 'empresa', an.ano - extract(year from a.admission_date)::int,
           make_date(an.ano, extract(month from a.admission_date)::int,
             least(extract(day from a.admission_date)::int,
                   extract(day from (make_date(an.ano, extract(month from a.admission_date)::int, 1) + interval '1 month - 1 day'))::int))
      from ativos a cross join anos an
     where a.admission_date is not null and an.ano - extract(year from a.admission_date)::int >= 1
  )
  select d.uid, d.full_name, d.avatar_url, d.dia, d.tipo, d.anos
    from datas d
   where d.dia between v_hoje and v_fim
   order by d.dia, d.tipo, d.full_name;
end;
$$;

revoke execute on function public.feed_membro(uuid) from public, anon, authenticated;
revoke execute on function public.feed_modera(uuid) from public, anon, authenticated;
revoke execute on function public.feed_nome(uuid) from public, anon, authenticated;
revoke execute on function public.feed_post_json(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.feed_aceitar_regras(uuid) from public, anon;
revoke execute on function public.feed_publicar(uuid, text, text, text[], uuid[]) from public, anon;
revoke execute on function public.feed_editar(uuid, text) from public, anon;
revoke execute on function public.feed_excluir(uuid) from public, anon;
revoke execute on function public.feed_fixar(uuid, boolean) from public, anon;
revoke execute on function public.feed_curtir(uuid, boolean) from public, anon;
revoke execute on function public.feed_comentar(uuid, text) from public, anon;
revoke execute on function public.feed_excluir_comentario(uuid) from public, anon;
revoke execute on function public.feed_denunciar(uuid, uuid, text) from public, anon;
revoke execute on function public.feed_pagina(uuid, timestamptz, integer) from public, anon;
revoke execute on function public.feed_publicacao(uuid) from public, anon;
revoke execute on function public.feed_comentarios_do_post(uuid) from public, anon;
revoke execute on function public.feed_curtidas_do_post(uuid) from public, anon;
revoke execute on function public.feed_novas_desde(uuid, timestamptz) from public, anon;
revoke execute on function public.inicio_datas_proximas(uuid, integer) from public, anon;
grant execute on function public.feed_aceitar_regras(uuid) to authenticated;
grant execute on function public.feed_publicar(uuid, text, text, text[], uuid[]) to authenticated;
grant execute on function public.feed_editar(uuid, text) to authenticated;
grant execute on function public.feed_excluir(uuid) to authenticated;
grant execute on function public.feed_fixar(uuid, boolean) to authenticated;
grant execute on function public.feed_curtir(uuid, boolean) to authenticated;
grant execute on function public.feed_comentar(uuid, text) to authenticated;
grant execute on function public.feed_excluir_comentario(uuid) to authenticated;
grant execute on function public.feed_denunciar(uuid, uuid, text) to authenticated;
grant execute on function public.feed_pagina(uuid, timestamptz, integer) to authenticated;
grant execute on function public.feed_publicacao(uuid) to authenticated;
grant execute on function public.feed_comentarios_do_post(uuid) to authenticated;
grant execute on function public.feed_curtidas_do_post(uuid) to authenticated;
grant execute on function public.feed_novas_desde(uuid, timestamptz) to authenticated;
grant execute on function public.inicio_datas_proximas(uuid, integer) to authenticated;

-- ── aviso no celular: tocar abre a publicação ──────────────────────────────
-- `push_para_enviar` passa a devolver também `feed_post_id` (no fim). Mudar o
-- retorno exige derrubar e recriar; o corpo é o mesmo.
drop function public.push_para_enviar(text, uuid[]);

create function public.push_para_enviar(p_segredo text, p_ids uuid[])
returns table (
  notification_id uuid, type text, title text, body text, demanda_id uuid, planner_board_id uuid, ticket_id uuid,
  endpoint text, p256dh text, chave_auth text, sessao_viva boolean, comunicado_id uuid, feed_post_id uuid
)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if p_segredo is null or p_segredo is distinct from (
    select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_segredo'
  ) then
    raise exception 'Chamada recusada.' using errcode = '42501';
  end if;

  return query
  with reivindicadas as (
    insert into push_enviadas (notification_id)
    select n.id from notifications n
     where n.id = any (p_ids[1:1000]) and n.created_at > now() - interval '15 minutes'
    on conflict do nothing
    returning push_enviadas.notification_id
  )
  select n.id, n.type, n.title, n.body, n.demanda_id, n.planner_board_id, n.ticket_id, s.endpoint, s.p256dh, s.auth,
         (l.limite is null or s.ativo_em > now() - make_interval(mins => l.limite)),
         n.comunicado_id, n.feed_post_id
    from reivindicadas r
    join notifications n on n.id = r.notification_id
    join push_inscricoes s on s.user_id = n.user_id
    cross join lateral (select inatividade_de(n.tenant_id, n.user_id) as limite) l;
end $function$;

revoke execute on function public.push_para_enviar(text, uuid[]) from public, anon, authenticated;
grant execute on function public.push_para_enviar(text, uuid[]) to service_role;

notify pgrst, 'reload schema';
