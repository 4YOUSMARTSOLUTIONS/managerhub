-- Perfil do colaborador e diretório "Pessoas" (LUIZ, 09/12/2026).
--
-- Decisões dele: e-mail só o CORPORATIVO (domínios de importacao_config; 199
-- dos 315 ativos têm e-mail pessoal no cadastro e ele não aparece); ramal e
-- "Sobre mim" preenchidos pelo próprio colaborador; "Chamar no chat";
-- diretório com a empresa toda (como o Feed, sem o seletor de unidade).
--
-- Nunca sai daqui: CPF, telefone, nascimento com ano, e-mail pessoal,
-- matrícula, férias, absenteísmo, metas, RV. Aniversário só dia e mês.
-- Desligado: só nome e foto (as publicações antigas seguem no Feed).

-- ── ramal e "Sobre mim" ────────────────────────────────────────────────────
create table public.perfil_publico (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  ramal text,
  sobre_mim text,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id),
  constraint perfil_publico_ramal check (ramal is null or ramal ~ '^[0-9][0-9 ()+./-]{0,19}$'),
  constraint perfil_publico_sobre check (sobre_mim is null or char_length(sobre_mim) <= 300)
);
alter table public.perfil_publico enable row level security;
revoke all on table public.perfil_publico from public, anon, authenticated;

-- ── o perfil de uma pessoa ─────────────────────────────────────────────────
create or replace function public.pessoa_perfil(p_tenant uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_m public.memberships%rowtype;
  v_p public.profiles%rowtype;
  v_pp public.perfil_publico%rowtype;
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  select * into v_m from public.memberships
   where tenant_id = p_tenant and user_id = p_user
   order by is_active desc, created_at desc limit 1;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  select * into v_p from public.profiles where id = p_user;

  if not v_m.is_active then
    return jsonb_build_object('id', p_user, 'nome', coalesce(v_p.full_name, 'Sem nome'), 'avatar', v_p.avatar_url, 'ativo', false);
  end if;

  select * into v_pp from public.perfil_publico where tenant_id = p_tenant and user_id = p_user;

  return jsonb_build_object(
    'id', p_user,
    'nome', coalesce(v_p.full_name, 'Sem nome'),
    'avatar', v_p.avatar_url,
    'ativo', true,
    'souEu', p_user = auth.uid(),
    'cargo', (select name from public.positions where id = v_m.position_id),
    'setor', (select name from public.departments where id = v_m.department_id),
    'subsetor', (select name from public.subdepartments where id = v_m.subdepartment_id),
    'unidades', coalesce((select jsonb_agg(u.name order by u.name)
                            from public.membership_units mu join public.units u on u.id = mu.unit_id
                           where mu.membership_id = v_m.id), '[]'::jsonb),
    'gestor', (select jsonb_build_object('id', g.id, 'nome', coalesce(g.full_name, 'Sem nome'), 'avatar', g.avatar_url)
                 from public.profiles g where g.id = v_m.manager_id),
    'desde', v_m.admission_date,
    'aniversario', case when v_p.birth_date is null then null else to_char(v_p.birth_date, 'MM-DD') end,
    'email', case when public.email_corporativo(p_tenant, v_p.email) then lower(btrim(v_p.email)) end,
    'ramal', v_pp.ramal,
    'sobreMim', v_pp.sobre_mim,
    'equipe', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.user_id, 'nome', coalesce(ep.full_name, 'Sem nome'), 'avatar', ep.avatar_url,
                                          'cargo', (select name from public.positions where id = e.position_id))
                       order by ep.full_name)
        from public.memberships e join public.profiles ep on ep.id = e.user_id
       where e.tenant_id = p_tenant and e.manager_id = p_user and e.is_active and e.user_id <> p_user
    ), '[]'::jsonb),
    'publicacoes', (select count(*) from public.feed_posts f
                     where f.tenant_id = p_tenant and f.autor_id = p_user and f.excluido_em is null),
    'reconhecimentos', (select count(*) from public.feed_reconhecidos r join public.feed_posts f on f.id = r.post_id
                         where f.tenant_id = p_tenant and r.user_id = p_user and f.excluido_em is null)
  );
end;
$$;

-- ── o diretório: os ativos da empresa toda ─────────────────────────────────
create or replace function public.pessoas_diretorio(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.user_id, 'nome', coalesce(p.full_name, 'Sem nome'), 'avatar', p.avatar_url,
             'cargo', (select name from public.positions where id = a.position_id),
             'setor', (select name from public.departments where id = a.department_id),
             'subsetor', (select name from public.subdepartments where id = a.subdepartment_id),
             'unidades', coalesce((select jsonb_agg(u.name order by u.name)
                                     from public.membership_units mu join public.units u on u.id = mu.unit_id
                                    where mu.membership_id = a.id), '[]'::jsonb),
             'email', case when public.email_corporativo(p_tenant, p.email) then lower(btrim(p.email)) end,
             'ramal', pp.ramal)
           order by p.full_name)
      from (select distinct on (m.user_id) m.*
              from public.memberships m
             where m.tenant_id = p_tenant and m.is_active
             order by m.user_id, m.created_at desc) a
      join public.profiles p on p.id = a.user_id
      left join public.perfil_publico pp on pp.tenant_id = p_tenant and pp.user_id = a.user_id
  ), '[]'::jsonb);
end;
$$;

-- ── o próprio colaborador grava ramal e "Sobre mim" ────────────────────────
create or replace function public.perfil_publico_salvar(p_tenant uuid, p_ramal text, p_sobre text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_ramal text := nullif(btrim(coalesce(p_ramal, '')), '');
  v_sobre text := nullif(btrim(coalesce(p_sobre, '')), '');
begin
  if v_uid is null or not exists (
    select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = v_uid and m.is_active
  ) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  if v_ramal is not null and v_ramal !~ '^[0-9][0-9 ()+./-]{0,19}$' then
    raise exception 'O ramal leva só números (até 20 caracteres).';
  end if;
  if v_sobre is not null and char_length(v_sobre) > 300 then
    raise exception 'O "Sobre mim" passou de 300 caracteres.';
  end if;
  insert into public.perfil_publico (tenant_id, user_id, ramal, sobre_mim, updated_at)
  values (p_tenant, v_uid, v_ramal, v_sobre, now())
  on conflict (tenant_id, user_id) do update
    set ramal = excluded.ramal, sobre_mim = excluded.sobre_mim, updated_at = now();
end;
$$;

-- ── as publicações de uma pessoa no Feed (as dela ou as que a reconhecem) ──
create or replace function public.feed_pagina_da_pessoa(p_tenant uuid, p_user uuid, p_filtro text, p_antes timestamptz, p_limite integer)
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
  v_lista jsonb;
  v_cursor timestamptz;
  v_mais boolean;
begin
  if not public.feed_membro(p_tenant) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  if p_filtro not in ('autor', 'reconhecido') then
    raise exception 'Filtro inválido.';
  end if;
  v_modera := public.feed_modera(p_tenant);

  with alvo as (
    select p.id, p.created_at
      from public.feed_posts p
     where p.tenant_id = p_tenant and p.excluido_em is null
       and (p_antes is null or p.created_at < p_antes)
       and case p_filtro
             when 'autor' then p.autor_id = p_user
             else exists (select 1 from public.feed_reconhecidos r where r.post_id = p.id and r.user_id = p_user)
           end
  )
  select coalesce(jsonb_agg(public.feed_post_json(x.id, v_eu, v_modera) order by x.created_at desc), '[]'::jsonb),
         min(x.created_at),
         (select count(*) from alvo) > v_lim
    into v_lista, v_cursor, v_mais
    from (select * from alvo order by created_at desc limit v_lim) x;

  return jsonb_build_object('fixadas', '[]'::jsonb, 'itens', v_lista, 'cursor', v_cursor, 'haMais', v_mais);
end;
$$;

-- ── privilégios ────────────────────────────────────────────────────────────
revoke execute on function public.pessoa_perfil(uuid, uuid) from public, anon;
revoke execute on function public.pessoas_diretorio(uuid) from public, anon;
revoke execute on function public.perfil_publico_salvar(uuid, text, text) from public, anon;
revoke execute on function public.feed_pagina_da_pessoa(uuid, uuid, text, timestamptz, integer) from public, anon;
grant execute on function public.pessoa_perfil(uuid, uuid) to authenticated;
grant execute on function public.pessoas_diretorio(uuid) to authenticated;
grant execute on function public.perfil_publico_salvar(uuid, text, text) to authenticated;
grant execute on function public.feed_pagina_da_pessoa(uuid, uuid, text, timestamptz, integer) to authenticated;

notify pgrst, 'reload schema';
