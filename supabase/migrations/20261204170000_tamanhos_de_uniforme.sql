-- Tamanhos de uniforme e EPI (LUIZ, 04/12/2026).
--
-- Muitos colaboradores usam EPI e uniforme, e a empresa precisa ter mapeado o
-- tamanho de cada um (calçado, camisa, calça...). Decisões do LUIZ:
--   - o próprio colaborador informa e atualiza quando quiser, pelo menu do
--     usuário ("Meus tamanhos"), e o sistema registra quando e para qual opção;
--   - o DP (proprietário, administrador e a marca DP) também preenche ou corrige
--     no lugar da pessoa, e o histórico diz quem alterou;
--   - a lista de peças e de tamanhos é editável pelo DP (começa com a sugestão
--     abaixo);
--   - a relação de todos é lida pelo DP, Equipe de Segurança, Gerencial (empresa)
--     e gestor (a própria cadeia). Essa leitura é feita pelo servidor DEPOIS de
--     decidir o alcance; aqui a RLS só abre o que é da própria pessoa.
--
-- Escrita só por RPC (`tamanhos_salvar`, `tamanho_peca_salvar`,
-- `tamanho_pecas_ordenar`): as tabelas não têm grant de escrita para a chave
-- pública. O tamanho guardado é TEXTO: se o DP tirar uma opção da lista, quem
-- já a escolheu continua com ela até trocar (a tela avisa que saiu da lista).
-- Peça não se apaga, se desativa: o histórico continua apontando para ela.

-- ── catálogo de peças ──────────────────────────────────────────────────────
create table public.tamanho_pecas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  nome text not null,
  -- na ordem em que aparecem para escolher
  opcoes text[] not null,
  ordem integer not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tamanho_pecas_nome_preenchido check (btrim(nome) <> ''),
  constraint tamanho_pecas_com_opcoes check (cardinality(opcoes) > 0)
);
create unique index tamanho_pecas_nome_unico on public.tamanho_pecas (tenant_id, lower(btrim(nome)));

-- ── o tamanho atual de cada pessoa, por peça ───────────────────────────────
create table public.colaborador_tamanhos (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  peca_id uuid not null references public.tamanho_pecas(id) on delete cascade,
  tamanho text not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles(id) on delete set null,
  primary key (user_id, peca_id)
);
create index colaborador_tamanhos_tenant on public.colaborador_tamanhos (tenant_id);

-- ── histórico: toda troca, de quem para quem, quando e por quem ────────────
create table public.colaborador_tamanhos_historico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  peca_id uuid references public.tamanho_pecas(id) on delete set null,
  -- o nome da peça NA DATA (o DP pode renomear depois)
  peca_nome text not null,
  de text,
  para text,
  alterado_em timestamptz not null default now(),
  alterado_por uuid references public.profiles(id) on delete set null
);
create index colaborador_tamanhos_historico_pessoa
  on public.colaborador_tamanhos_historico (tenant_id, user_id, alterado_em desc);

-- ── acesso: leitura mínima, escrita só pelas funções abaixo ─────────────────
alter table public.tamanho_pecas enable row level security;
alter table public.colaborador_tamanhos enable row level security;
alter table public.colaborador_tamanhos_historico enable row level security;

revoke all on table public.tamanho_pecas from public, anon, authenticated;
revoke all on table public.colaborador_tamanhos from public, anon, authenticated;
revoke all on table public.colaborador_tamanhos_historico from public, anon, authenticated;
grant select on table public.tamanho_pecas to authenticated;
grant select on table public.colaborador_tamanhos to authenticated;
grant select on table public.colaborador_tamanhos_historico to authenticated;

-- o catálogo é da empresa: todo membro precisa dele para escolher
create policy tamanho_pecas_da_empresa on public.tamanho_pecas
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

-- os tamanhos e o histórico: só os da própria pessoa
create policy colaborador_tamanhos_os_meus on public.colaborador_tamanhos
  for select to authenticated
  using (user_id = (select auth.uid()) and public.is_tenant_member(tenant_id));

create policy colaborador_tamanhos_historico_os_meus on public.colaborador_tamanhos_historico
  for select to authenticated
  using (user_id = (select auth.uid()) and public.is_tenant_member(tenant_id));

-- o que o DP muda no catálogo vai para os Logs do sistema
create trigger audit_tamanho_pecas
  after insert or update or delete on public.tamanho_pecas
  for each row execute function public.audit_trigger();

-- ── gravar tamanhos (o próprio colaborador ou o DP) ────────────────────────
-- p_tamanhos: { "<peca_id>": "M" | null }. Só as peças enviadas são tocadas;
-- null ou vazio limpa. Devolve quantas mudaram (as iguais não geram histórico).
create or replace function public.tamanhos_salvar(p_tenant uuid, p_user uuid, p_tamanhos jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_eh_dp boolean;
  v_chave text;
  v_peca public.tamanho_pecas%rowtype;
  v_novo text;
  v_atual text;
  v_n integer := 0;
begin
  if v_uid is null then
    raise exception 'Sessão expirada. Entre de novo.';
  end if;
  if p_tenant is null or p_user is null or jsonb_typeof(p_tamanhos) is distinct from 'object' then
    raise exception 'Tamanhos inválidos.';
  end if;

  v_eh_dp := public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[]);
  if p_user = v_uid then
    if not v_eh_dp and not exists (
      select 1 from public.memberships m
       where m.tenant_id = p_tenant and m.user_id = v_uid and m.is_active
    ) then
      raise exception 'Você não tem vínculo ativo nesta empresa.';
    end if;
  else
    if not v_eh_dp then
      raise exception 'Só o departamento pessoal altera os tamanhos de outra pessoa.';
    end if;
    if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_user) then
      raise exception 'Colaborador não encontrado nesta empresa.';
    end if;
  end if;

  for v_chave in select jsonb_object_keys(p_tamanhos) loop
    if v_chave !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Peça inválida.';
    end if;
    select * into v_peca from public.tamanho_pecas p where p.id = v_chave::uuid and p.tenant_id = p_tenant;
    if not found then
      raise exception 'Peça não encontrada.';
    end if;

    v_novo := nullif(btrim(p_tamanhos ->> v_chave), '');
    select t.tamanho into v_atual
      from public.colaborador_tamanhos t
     where t.user_id = p_user and t.peca_id = v_peca.id;

    -- igual ao que já está (inclusive uma opção que saiu da lista): nada a fazer
    if v_atual is not distinct from v_novo then
      continue;
    end if;
    if v_novo is not null then
      if not v_peca.ativo then
        raise exception '% não está mais em uso.', v_peca.nome;
      end if;
      if not (v_novo = any(v_peca.opcoes)) then
        raise exception 'O tamanho % não está entre as opções de %.', v_novo, v_peca.nome;
      end if;
    end if;

    if v_novo is null then
      delete from public.colaborador_tamanhos where user_id = p_user and peca_id = v_peca.id;
    else
      insert into public.colaborador_tamanhos (tenant_id, user_id, peca_id, tamanho, atualizado_em, atualizado_por)
      values (p_tenant, p_user, v_peca.id, v_novo, now(), v_uid)
      on conflict (user_id, peca_id) do update
        set tamanho = excluded.tamanho,
            atualizado_em = excluded.atualizado_em,
            atualizado_por = excluded.atualizado_por;
    end if;

    insert into public.colaborador_tamanhos_historico (tenant_id, user_id, peca_id, peca_nome, de, para, alterado_por)
    values (p_tenant, p_user, v_peca.id, v_peca.nome, v_atual, v_novo, v_uid);
    v_n := v_n + 1;
  end loop;

  return v_n;
end;
$$;

-- ── catálogo: criar ou alterar uma peça (DP) ───────────────────────────────
-- p_id null cria no fim da lista. As opções chegam na ordem de exibição; vazias
-- saem e repetidas (sem diferença de caixa) ficam só na primeira.
create or replace function public.tamanho_peca_salvar(
  p_tenant uuid, p_id uuid, p_nome text, p_opcoes text[], p_ativo boolean default true
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_opcoes text[];
  v_id uuid;
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[]) then
    raise exception 'Só o departamento pessoal altera as peças e os tamanhos.';
  end if;
  if v_nome = '' then
    raise exception 'Informe o nome da peça.';
  end if;

  select array_agg(s.o order by s.n) into v_opcoes
    from (
      select distinct on (lower(btrim(x))) btrim(x) as o, n
        from unnest(coalesce(p_opcoes, '{}'::text[])) with ordinality as u(x, n)
       where btrim(coalesce(x, '')) <> ''
       order by lower(btrim(x)), n
    ) s;
  if coalesce(cardinality(v_opcoes), 0) = 0 then
    raise exception 'Informe ao menos um tamanho.';
  end if;

  if exists (
    select 1 from public.tamanho_pecas p
     where p.tenant_id = p_tenant and lower(btrim(p.nome)) = lower(v_nome) and p.id is distinct from p_id
  ) then
    raise exception 'Já existe uma peça com esse nome.';
  end if;

  if p_id is null then
    insert into public.tamanho_pecas (tenant_id, nome, opcoes, ordem, ativo)
    values (p_tenant, v_nome, v_opcoes,
            coalesce((select max(p.ordem) from public.tamanho_pecas p where p.tenant_id = p_tenant), 0) + 1,
            coalesce(p_ativo, true))
    returning id into v_id;
  else
    update public.tamanho_pecas
       set nome = v_nome, opcoes = v_opcoes, ativo = coalesce(p_ativo, true), updated_at = now()
     where id = p_id and tenant_id = p_tenant
    returning id into v_id;
    if v_id is null then
      raise exception 'Peça não encontrada.';
    end if;
  end if;
  return v_id;
end;
$$;

-- ── catálogo: ordem de exibição (DP) ───────────────────────────────────────
create or replace function public.tamanho_pecas_ordenar(p_tenant uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[]) then
    raise exception 'Só o departamento pessoal altera as peças e os tamanhos.';
  end if;
  update public.tamanho_pecas p
     set ordem = x.n, updated_at = now()
    from unnest(p_ids) with ordinality as x(id, n)
   where p.id = x.id and p.tenant_id = p_tenant and p.ordem is distinct from x.n;
end;
$$;

revoke execute on function public.tamanhos_salvar(uuid, uuid, jsonb) from public, anon;
revoke execute on function public.tamanho_peca_salvar(uuid, uuid, text, text[], boolean) from public, anon;
revoke execute on function public.tamanho_pecas_ordenar(uuid, uuid[]) from public, anon;
grant execute on function public.tamanhos_salvar(uuid, uuid, jsonb) to authenticated;
grant execute on function public.tamanho_peca_salvar(uuid, uuid, text, text[], boolean) to authenticated;
grant execute on function public.tamanho_pecas_ordenar(uuid, uuid[]) to authenticated;

-- ── a lista sugerida, para cada empresa ────────────────────────────────────
insert into public.tamanho_pecas (tenant_id, nome, opcoes, ordem)
select t.id, x.nome, x.opcoes, x.ordem
  from public.tenants t
 cross join (values
   ('Camisa / camiseta', array['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG'], 1),
   ('Calça', array(select g::text from generate_series(36, 56, 2) g), 2),
   ('Calçado / botina', array(select g::text from generate_series(33, 46) g), 3),
   ('Jaqueta / blusa de frio', array['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG'], 4),
   ('Luva', array['P', 'M', 'G', 'XG'], 5)
 ) as x(nome, opcoes, ordem)
on conflict do nothing;

notify pgrst, 'reload schema';
