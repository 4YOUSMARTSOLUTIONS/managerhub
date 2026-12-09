-- "Ver como" (LUIZ, 09/12/2026): o Proprietário vê o sistema com o acesso de
-- um colaborador, por 30 minutos, somente leitura, sem avisar a pessoa e com
-- registro em Logs do sistema.
--
-- Como funciona, sem chave nova e sem entrar na conta da pessoa:
--  * ver_como_iniciar grava a sessão (30 min) e devolve um código; o servidor
--    guarda o código num cookie e o manda no cabeçalho `x-ver-como` de toda
--    consulta ao banco.
--  * O gancho `ver_como_antes_da_consulta` (pgrst.db_pre_request) roda antes de
--    cada consulta: com o cabeçalho, confere que quem pede é o MESMO
--    Proprietário que abriu a sessão (o token de login dele) e que ela vale.
--    Então troca a identidade da consulta (auth.uid() passa a ser a pessoa) e
--    trava a transação em SOMENTE LEITURA: nem rotina interna grava.
--  * Sem cabeçalho, código inválido, vencido ou de outra pessoa: a consulta
--    segue como o próprio usuário, sem erro.

-- ── as sessões ─────────────────────────────────────────────────────────────
create table public.ver_como_sessoes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  por_id uuid not null references public.profiles(id) on delete cascade,
  alvo_id uuid not null references public.profiles(id) on delete cascade,
  -- o que os Logs do sistema mostram ("Ver como FULANO")
  label text not null,
  token_hash text not null unique,
  criada_em timestamptz not null default now(),
  expira_em timestamptz not null,
  encerrada_em timestamptz
);
create index ver_como_sessoes_abertas on public.ver_como_sessoes (por_id) where encerrada_em is null;
alter table public.ver_como_sessoes enable row level security;
revoke all on table public.ver_como_sessoes from public, anon, authenticated;

create trigger audit_ver_como_sessoes
  after insert or update on public.ver_como_sessoes
  for each row execute function public.audit_trigger();

-- ── abrir (só o Proprietário, sem estar já num Ver como) ───────────────────
create or replace function public.ver_como_iniciar(p_tenant uuid, p_alvo uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_nome text;
begin
  if coalesce(current_setting('app.ver_como_sessao', true), '') <> '' then
    raise exception 'Saia do Ver como antes de abrir outro.';
  end if;
  if v_uid is null or not exists (
    select 1 from public.memberships m
     where m.tenant_id = p_tenant and m.user_id = v_uid and m.role = 'owner' and m.is_active
  ) then
    raise exception 'Só o Proprietário usa o Ver como.';
  end if;
  if p_alvo is null or p_alvo = v_uid then
    raise exception 'Escolha outra pessoa.';
  end if;
  if not exists (
    select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_alvo and m.is_active
  ) then
    raise exception 'Só dá para ver como colaboradores ativos da empresa.';
  end if;
  select coalesce(nullif(btrim(full_name), ''), 'Sem nome') into v_nome from public.profiles where id = p_alvo;

  -- uma sessão aberta por vez
  update public.ver_como_sessoes set encerrada_em = now()
   where por_id = v_uid and encerrada_em is null;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.ver_como_sessoes (tenant_id, por_id, alvo_id, label, token_hash, expira_em)
  values (p_tenant, v_uid, p_alvo, 'Ver como ' || v_nome,
          encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '30 minutes');
  return v_token;
end;
$$;

-- ── encerrar (chamado SEM o cabeçalho: como o próprio Proprietário) ────────
create or replace function public.ver_como_encerrar(p_token text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.ver_como_sessoes set encerrada_em = now()
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and por_id = auth.uid() and encerrada_em is null;
end;
$$;

-- ── validar o código (lê o login REAL, antes da troca) ─────────────────────
create or replace function public.ver_como_validar(p_token text)
returns table (sessao uuid, por uuid, alvo uuid, alvo_email text, expira_em timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $$
  select s.id, s.por_id, s.alvo_id, u.email::text, s.expira_em
    from public.ver_como_sessoes s
    left join auth.users u on u.id = s.alvo_id
   where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and s.por_id = nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
     and s.encerrada_em is null
     and s.expira_em > now()
     and exists (select 1 from public.memberships m
                  where m.tenant_id = s.tenant_id and m.user_id = s.por_id and m.role = 'owner' and m.is_active)
     and exists (select 1 from public.memberships m
                  where m.tenant_id = s.tenant_id and m.user_id = s.alvo_id and m.is_active)
   limit 1;
$$;

-- ── o gancho de toda consulta (SECURITY INVOKER: roda como quem consulta) ──
-- Sem cabeçalho volta na hora (o caminho de todo mundo). A troca e a trava
-- ficam FORA de bloco de exceção: o Postgres desfaz ajustes feitos dentro de
-- um bloco desses ao sair dele.
create or replace function public.ver_como_antes_da_consulta()
returns void
language plpgsql
security invoker
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_cab text := current_setting('request.headers', true);
  v_tok text;
  r record;
begin
  if v_cab is null or v_cab = '' or position('x-ver-como' in v_cab) = 0 then
    return;
  end if;
  if current_user <> 'authenticated' then
    return;
  end if;
  v_tok := v_cab::json ->> 'x-ver-como';
  if v_tok is null or v_tok = '' then
    return;
  end if;
  begin
    select * into r from public.ver_como_validar(v_tok);
  exception when others then
    return;
  end;
  if r.alvo is null then
    return;
  end if;
  perform set_config('app.ver_como_sessao', r.sessao::text, true);
  perform set_config('app.ver_como_por', r.por::text, true);
  perform set_config('app.ver_como_expira', to_char(r.expira_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), true);
  perform set_config('request.jwt.claims',
    (coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      || jsonb_build_object('sub', r.alvo, 'email', r.alvo_email))::text, true);
  perform set_config('request.jwt.claim.sub', r.alvo::text, true);
  perform set_config('transaction_read_only', 'on', true);
end;
$$;

-- ── o app pergunta se a consulta está num Ver como ─────────────────────────
create or replace function public.ver_como_atual()
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select case when coalesce(current_setting('app.ver_como_sessao', true), '') = '' then null
    else jsonb_build_object(
      'sessao', current_setting('app.ver_como_sessao', true),
      'por', current_setting('app.ver_como_por', true),
      'alvo', auth.uid(),
      'alvoEmail', auth.jwt() ->> 'email',
      'alvoNome', (select full_name from public.profiles where id = auth.uid()),
      'expira', current_setting('app.ver_como_expira', true))
  end;
$$;

-- ── privilégios ────────────────────────────────────────────────────────────
revoke execute on function public.ver_como_iniciar(uuid, uuid) from public, anon;
revoke execute on function public.ver_como_encerrar(text) from public, anon;
revoke execute on function public.ver_como_validar(text) from public, anon;
grant execute on function public.ver_como_iniciar(uuid, uuid) to authenticated;
grant execute on function public.ver_como_encerrar(text) to authenticated;
grant execute on function public.ver_como_validar(text) to authenticated;
-- o gancho roda em TODA consulta, de qualquer papel: sem segredo, só invoker
grant execute on function public.ver_como_antes_da_consulta() to anon, authenticated, service_role;
grant execute on function public.ver_como_atual() to authenticated;

-- ── liga o gancho ──────────────────────────────────────────────────────────
alter role authenticator set pgrst.db_pre_request = 'public.ver_como_antes_da_consulta';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
