-- Comunicados (LUIZ, 04/12/2026).
--
-- O proprietário e o administrador escrevem um comunicado (título, banner,
-- texto e um botão opcional) e disparam para um público: todos, ou um recorte
-- por nível, função, unidade ou pessoas (a mesma regra dos Formulários). Cada
-- pessoa recebe um aviso no sininho (e no celular, pelo gatilho que já existe
-- em `notifications`), e clicar abre o comunicado no meio da tela.
--
-- Decisões do LUIZ:
--   - só proprietário e administrador criam, enviam, corrigem e retiram;
--   - "destaque" opcional: abre sozinho na próxima vez que a pessoa entrar;
--   - a lista fica no menu do usuário (Comunicados);
--   - e-mail opcional por comunicado, para quem tem e-mail cadastrado.
--
-- O público é fotografado no envio (comunicado_destinatarios): quem entrar
-- depois não recebe um comunicado antigo. `visto_em` é quando a pessoa ABRIU o
-- comunicado; é o que o acompanhamento conta.
--
-- Escrita só pelas funções abaixo. O banner mora no bucket privado
-- `comunicados`, sem policy: o servidor grava e assina o link.

-- ── tabelas ────────────────────────────────────────────────────────────────
create table public.comunicados (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  titulo text not null,
  texto text not null default '',
  banner_path text,
  botao_rotulo text,
  -- caminho do portal ("/ferias") ou ação da tela ("acao:meus_tamanhos"); nunca link de fora
  botao_destino text,
  destaque boolean not null default false,
  por_email boolean not null default false,
  publico_todos boolean not null default true,
  publico_niveis uuid[] not null default '{}',
  publico_cargos uuid[] not null default '{}',
  publico_pessoas uuid[] not null default '{}',
  unidades uuid[] not null default '{}',
  status text not null default 'rascunho',
  enviado_em timestamptz,
  enviado_por uuid references public.profiles(id) on delete set null,
  editado_em timestamptz,
  retirado_em timestamptz,
  retirado_por uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comunicados_titulo check (btrim(titulo) <> ''),
  constraint comunicados_status check (status in ('rascunho', 'enviado', 'retirado')),
  constraint comunicados_botao check (
    (botao_rotulo is null and botao_destino is null)
    or (btrim(botao_rotulo) <> '' and botao_destino ~ '^(/[A-Za-z0-9/_?=&-]*|acao:[a-z_]+)$')
  )
);
create index comunicados_tenant on public.comunicados (tenant_id, created_at desc);

create table public.comunicado_destinatarios (
  comunicado_id uuid not null references public.comunicados(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  visto_em timestamptz,
  email_em timestamptz,
  primary key (comunicado_id, user_id)
);
create index comunicado_destinatarios_pessoa on public.comunicado_destinatarios (user_id, visto_em);

-- o aviso do sininho aponta para o comunicado (retirar o comunicado tira o aviso)
alter table public.notifications
  add column comunicado_id uuid references public.comunicados(id) on delete cascade;
create index notifications_comunicado on public.notifications (comunicado_id) where comunicado_id is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comunicados', 'comunicados', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- ── leitura ────────────────────────────────────────────────────────────────
alter table public.comunicados enable row level security;
alter table public.comunicado_destinatarios enable row level security;
revoke all on table public.comunicados from public, anon, authenticated;
revoke all on table public.comunicado_destinatarios from public, anon, authenticated;
grant select on table public.comunicados to authenticated;
grant select on table public.comunicado_destinatarios to authenticated;

-- quem gere vê todos da empresa; quem recebeu vê o que lhe foi enviado e não foi retirado
create policy comunicados_leitura on public.comunicados
  for select to authenticated
  using (
    public.has_tenant_role(tenant_id, '{owner,admin}'::public.member_role[])
    or (status = 'enviado' and exists (
      select 1 from public.comunicado_destinatarios d
       where d.comunicado_id = comunicados.id and d.user_id = (select auth.uid())
    ))
  );

create policy comunicado_destinatarios_leitura on public.comunicado_destinatarios
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_tenant_role(tenant_id, '{owner,admin}'::public.member_role[])
  );

create trigger audit_comunicados
  after insert or update or delete on public.comunicados
  for each row execute function public.audit_trigger();

-- ── público: a regra dos Formulários ───────────────────────────────────────
-- Interna: só as funções abaixo chamam.
create or replace function public.comunicado_publico_ids(p_comunicado uuid)
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select distinct m.user_id
  from public.comunicados c
  join public.memberships m on m.tenant_id = c.tenant_id
  where c.id = p_comunicado
    and m.is_active
    and (m.dismissed_at is null or m.dismissed_at > (now() at time zone 'America/Sao_Paulo')::date)
    and (
      m.user_id = any(c.publico_pessoas)
      or (
        (c.publico_todos or m.hierarchy_level_id = any(c.publico_niveis) or m.position_id = any(c.publico_cargos))
        and (
          cardinality(c.unidades) = 0
          or exists (
            select 1 from public.membership_units mu
            where mu.membership_id = m.id and mu.unit_id = any(c.unidades)
          )
        )
      )
    );
$$;

-- ── salvar (rascunho, ou correção de um já enviado) ─────────────────────────
-- p_dados: titulo, texto, banner_path, botao_rotulo, botao_destino, destaque,
-- por_email, publico_todos, publico_niveis, publico_cargos, publico_pessoas, unidades.
-- Depois de enviado, só o conteúdo muda (título, texto, banner e botão): o
-- público, o destaque e o e-mail já foram usados no envio.
create or replace function public.comunicado_salvar(p_tenant uuid, p_id uuid, p_dados jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_atual public.comunicados%rowtype;
  v_titulo text := btrim(coalesce(p_dados ->> 'titulo', ''));
  v_texto text := coalesce(p_dados ->> 'texto', '');
  v_banner text := nullif(btrim(coalesce(p_dados ->> 'banner_path', '')), '');
  v_rotulo text := nullif(btrim(coalesce(p_dados ->> 'botao_rotulo', '')), '');
  v_destino text := nullif(btrim(coalesce(p_dados ->> 'botao_destino', '')), '');
  v_id uuid;
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só o proprietário e o administrador escrevem comunicados.';
  end if;
  if v_titulo = '' then
    raise exception 'Dê um título ao comunicado.';
  end if;
  if (v_rotulo is null) <> (v_destino is null) then
    raise exception 'O botão precisa de um texto e de um destino.';
  end if;
  if v_banner is not null and (
    v_banner !~ ('^' || p_tenant::text || '/[^/]+$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'comunicados' and o.name = v_banner)
  ) then
    raise exception 'A imagem do banner não chegou ao armazenamento. Envie de novo.';
  end if;

  if p_id is null then
    insert into public.comunicados (
      tenant_id, titulo, texto, banner_path, botao_rotulo, botao_destino, destaque, por_email,
      publico_todos, publico_niveis, publico_cargos, publico_pessoas, unidades, created_by
    ) values (
      p_tenant, v_titulo, v_texto, v_banner, v_rotulo, v_destino,
      coalesce((p_dados ->> 'destaque')::boolean, false),
      coalesce((p_dados ->> 'por_email')::boolean, false),
      coalesce((p_dados ->> 'publico_todos')::boolean, true),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_niveis'))::uuid[], '{}'),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_cargos'))::uuid[], '{}'),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_pessoas'))::uuid[], '{}'),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'unidades'))::uuid[], '{}'),
      v_uid
    ) returning id into v_id;
    return v_id;
  end if;

  select * into v_atual from public.comunicados where id = p_id and tenant_id = p_tenant for update;
  if not found then
    raise exception 'Comunicado não encontrado.';
  end if;
  if v_atual.status = 'retirado' then
    raise exception 'Este comunicado foi retirado e não pode mais ser alterado.';
  end if;

  if v_atual.status = 'rascunho' then
    update public.comunicados set
      titulo = v_titulo, texto = v_texto, banner_path = v_banner,
      botao_rotulo = v_rotulo, botao_destino = v_destino,
      destaque = coalesce((p_dados ->> 'destaque')::boolean, false),
      por_email = coalesce((p_dados ->> 'por_email')::boolean, false),
      publico_todos = coalesce((p_dados ->> 'publico_todos')::boolean, true),
      publico_niveis = coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_niveis'))::uuid[], '{}'),
      publico_cargos = coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_cargos'))::uuid[], '{}'),
      publico_pessoas = coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_pessoas'))::uuid[], '{}'),
      unidades = coalesce(array(select jsonb_array_elements_text(p_dados -> 'unidades'))::uuid[], '{}'),
      updated_at = now()
    where id = p_id;
  else
    update public.comunicados set
      titulo = v_titulo, texto = v_texto, banner_path = v_banner,
      botao_rotulo = v_rotulo, botao_destino = v_destino,
      editado_em = now(), updated_at = now()
    where id = p_id;
    -- o aviso no sininho acompanha o título
    update public.notifications set title = v_titulo where comunicado_id = p_id and title <> v_titulo;
  end if;
  return p_id;
end;
$$;

-- ── enviar ─────────────────────────────────────────────────────────────────
-- Fotografa o público, cria um aviso por pessoa e marca o envio. Devolve
-- quantos receberam e, se o comunicado vai por e-mail, a lista de endereços
-- (o e-mail sai do servidor do app).
create or replace function public.comunicado_enviar(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_c public.comunicados%rowtype;
  v_n integer;
  v_resumo text;
begin
  select * into v_c from public.comunicados where id = p_id for update;
  if not found or not public.has_tenant_role(v_c.tenant_id, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só o proprietário e o administrador enviam comunicados.';
  end if;
  if v_c.status <> 'rascunho' then
    raise exception 'Este comunicado já foi enviado.';
  end if;
  if btrim(v_c.texto) = '' and v_c.banner_path is null then
    raise exception 'Escreva o texto ou ponha uma imagem antes de enviar.';
  end if;

  insert into public.comunicado_destinatarios (comunicado_id, user_id, tenant_id)
  select p_id, u, v_c.tenant_id from public.comunicado_publico_ids(p_id) as x(u);
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Ninguém está no público escolhido.';
  end if;

  -- a linha do sininho: o começo do texto, sem as marcações
  v_resumo := btrim(regexp_replace(regexp_replace(v_c.texto, '!\[[^\]]*\]\([^)]*\)|[*_#>`]|\[|\]\([^)]*\)', '', 'g'), '\s+', ' ', 'g'));
  v_resumo := case when v_resumo = '' then 'Toque para abrir o comunicado.'
                   when length(v_resumo) > 140 then left(v_resumo, 137) || '...'
                   else v_resumo end;

  insert into public.notifications (tenant_id, user_id, type, title, body, comunicado_id)
  select v_c.tenant_id, d.user_id, 'comunicado', v_c.titulo, v_resumo, p_id
    from public.comunicado_destinatarios d where d.comunicado_id = p_id;

  update public.comunicados
     set status = 'enviado', enviado_em = now(), enviado_por = v_uid, updated_at = now()
   where id = p_id;

  return jsonb_build_object(
    'destinatarios', v_n,
    'emails', case when v_c.por_email then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', p.id, 'email', btrim(p.email)))
        from public.comunicado_destinatarios d
        join public.profiles p on p.id = d.user_id
       where d.comunicado_id = p_id and coalesce(btrim(p.email), '') like '%@%'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- quem recebeu por e-mail (o servidor registra depois que o envio sai)
create or replace function public.comunicado_registrar_emails(p_id uuid, p_users uuid[])
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not exists (
    select 1 from public.comunicados c
     where c.id = p_id and public.has_tenant_role(c.tenant_id, '{owner,admin}'::public.member_role[])
  ) then
    raise exception 'Só o proprietário e o administrador enviam comunicados.';
  end if;
  update public.comunicado_destinatarios
     set email_em = now()
   where comunicado_id = p_id and user_id = any(p_users) and email_em is null;
end;
$$;

-- ── retirar (some do sininho e da lista de quem recebeu) ───────────────────
create or replace function public.comunicado_retirar(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c public.comunicados%rowtype;
begin
  select * into v_c from public.comunicados where id = p_id for update;
  if not found or not public.has_tenant_role(v_c.tenant_id, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só o proprietário e o administrador retiram comunicados.';
  end if;
  if v_c.status <> 'enviado' then
    raise exception 'Só um comunicado enviado pode ser retirado.';
  end if;
  update public.comunicados
     set status = 'retirado', retirado_em = now(), retirado_por = auth.uid(), updated_at = now()
   where id = p_id;
  delete from public.notifications where comunicado_id = p_id;
end;
$$;

-- ── apagar um rascunho (o banner o servidor apaga do armazenamento) ───────
create or replace function public.comunicado_apagar(p_id uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c public.comunicados%rowtype;
begin
  select * into v_c from public.comunicados where id = p_id for update;
  if not found or not public.has_tenant_role(v_c.tenant_id, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só o proprietário e o administrador apagam comunicados.';
  end if;
  if v_c.status <> 'rascunho' then
    raise exception 'Só um rascunho pode ser apagado. Um comunicado enviado se retira.';
  end if;
  delete from public.comunicados where id = p_id;
  return v_c.banner_path;
end;
$$;

-- ── a pessoa abriu o comunicado ────────────────────────────────────────────
create or replace function public.comunicado_marcar_visto(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;
  update public.comunicado_destinatarios
     set visto_em = now()
   where comunicado_id = p_id and user_id = v_uid and visto_em is null;
  update public.notifications
     set is_read = true
   where comunicado_id = p_id and user_id = v_uid and not is_read;
end;
$$;

-- ── painel de quem gere: quantos receberam e quantos viram ─────────────────
create or replace function public.comunicados_painel(p_tenant uuid)
returns table (comunicado_id uuid, destinatarios integer, vistos integer, emails integer)
language sql
stable
security definer
set search_path to 'public'
as $$
  select d.comunicado_id, count(*)::int, count(d.visto_em)::int, count(d.email_em)::int
    from public.comunicado_destinatarios d
   where d.tenant_id = p_tenant
     and public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[])
   group by d.comunicado_id;
$$;

revoke execute on function public.comunicado_publico_ids(uuid) from public, anon, authenticated;
revoke execute on function public.comunicado_salvar(uuid, uuid, jsonb) from public, anon;
revoke execute on function public.comunicado_enviar(uuid) from public, anon;
revoke execute on function public.comunicado_registrar_emails(uuid, uuid[]) from public, anon;
revoke execute on function public.comunicado_retirar(uuid) from public, anon;
revoke execute on function public.comunicado_apagar(uuid) from public, anon;
revoke execute on function public.comunicado_marcar_visto(uuid) from public, anon;
revoke execute on function public.comunicados_painel(uuid) from public, anon;
grant execute on function public.comunicado_salvar(uuid, uuid, jsonb) to authenticated;
grant execute on function public.comunicado_enviar(uuid) to authenticated;
grant execute on function public.comunicado_registrar_emails(uuid, uuid[]) to authenticated;
grant execute on function public.comunicado_retirar(uuid) to authenticated;
grant execute on function public.comunicado_apagar(uuid) to authenticated;
grant execute on function public.comunicado_marcar_visto(uuid) to authenticated;
grant execute on function public.comunicados_painel(uuid) to authenticated;

notify pgrst, 'reload schema';
