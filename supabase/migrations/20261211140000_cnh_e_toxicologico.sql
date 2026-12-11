-- CNH e toxicológico (LUIZ, 11/12/2026), no grupo Segurança.
--
-- Controle da CNH (número, categoria, expedição, vencimento) e do exame
-- toxicológico (data e vencimento) de quem conduz veículo, com alertas antes
-- de vencer. Decisões:
--   * quem precisa é decidido pela FUNÇÃO BASE (o nome da função sem o nível:
--     "MOTORISTA PLENO" -> "MOTORISTA"), em parâmetros da Segurança; nível
--     novo criado pela importação já entra na regra;
--   * a CNH vem da importação do Domínio (colunas CNH, Categoria, Expedição CNH,
--     Vencimento) e nunca volta atrás: só grava quando o vencimento que chega é
--     mais novo que o do sistema;
--   * Segurança, DP e owner/admin registram e corrigem; o colaborador envia o
--     PDF da CNH digital, a IA lê e o servidor grava (ou manda para conferir);
--   * acesso: Segurança, DP e owner/admin veem tudo, com o número; o gestor vê a
--     situação da cadeia, sem o número; o colaborador vê a própria;
--   * o resultado do toxicológico NÃO é guardado (dado de saúde): só datas.
--
-- Dado pessoal: as tabelas ficam fora da chave pública (sem grant, sem policy);
-- tudo passa por função SECURITY DEFINER com guarda no corpo (AGENTS.md).

-- ---------------------------------------------------------------------------
-- tabelas
-- ---------------------------------------------------------------------------

create table public.seg_cnh (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  numero text check (numero is null or numero ~ '^\d{11,12}$'),
  categoria text check (categoria is null or categoria ~ '^(A|B|C|D|E|AB|AC|AD|AE)$'),
  expedicao date,
  vencimento date,
  origem text not null check (origem in ('importacao', 'inventario', 'manual', 'colaborador')),
  arquivo_path text,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles(id) on delete set null,
  unique (tenant_id, user_id)
);

create table public.seg_toxicologico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  data_exame date,
  vencimento date not null,
  origem text not null check (origem in ('inventario', 'manual', 'colaborador')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles(id) on delete set null,
  unique (tenant_id, user_id),
  check (data_exame is null or data_exame <= vencimento)
);

-- toda troca, de qualquer origem, com o antes e o depois
create table public.seg_docs_historico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tipo text not null check (tipo in ('cnh', 'toxicologico')),
  antes jsonb,
  depois jsonb,
  origem text not null,
  por uuid references public.profiles(id) on delete set null,
  em timestamptz not null default now()
);
create index seg_docs_historico_pessoa on public.seg_docs_historico (tenant_id, user_id, em desc);

-- quem precisa de quê, pela função base
create table public.seg_doc_funcoes (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  funcao text not null,
  exige_cnh boolean not null default false,
  categoria_minima text check (categoria_minima is null or categoria_minima in ('A', 'B', 'C', 'D', 'E')),
  exige_toxicologico boolean not null default false,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles(id) on delete set null,
  primary key (tenant_id, funcao)
);

-- avisos automáticos: desligados até a Segurança ligar (a base pode estar velha)
create table public.seg_docs_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  avisos_desde date,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles(id) on delete set null
);

-- PDF (ou foto) da CNH enviado pelo próprio colaborador
create table public.seg_cnh_envios (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  arquivo_path text not null,
  arquivo_nome text,
  lido jsonb,
  status text not null check (status in ('aplicado', 'conferencia', 'recusado')),
  motivo text,
  criado_em timestamptz not null default now(),
  resolvido_por uuid references public.profiles(id) on delete set null,
  resolvido_em timestamptz
);
create index seg_cnh_envios_conferir on public.seg_cnh_envios (tenant_id, status, criado_em desc);
create index seg_cnh_envios_pessoa on public.seg_cnh_envios (tenant_id, user_id, criado_em desc);

-- trava dos avisos: um por (pessoa, documento, vencimento, marco, destinatário)
create table public.seg_docs_avisos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  tipo text not null check (tipo in ('cnh', 'toxicologico', 'resumo')),
  vencimento date,
  marco text not null,
  para uuid not null references public.profiles(id) on delete cascade,
  papel text not null check (papel in ('colaborador', 'gestor', 'seguranca')),
  titulo text not null,
  corpo text not null,
  criado_em timestamptz not null default now(),
  email_em timestamptz,
  unique nulls not distinct (tenant_id, user_id, tipo, vencimento, marco, para)
);
create index seg_docs_avisos_email on public.seg_docs_avisos (criado_em) where email_em is null;

do $$
declare t text;
begin
  foreach t in array array['seg_cnh', 'seg_toxicologico', 'seg_docs_historico', 'seg_doc_funcoes',
                           'seg_docs_config', 'seg_cnh_envios', 'seg_docs_avisos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- o arquivo da CNH: bucket privado, sem policy; o servidor grava e assina
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('seg-documentos', 'seg-documentos', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- regras puras (sem acesso a dado: sem SECURITY DEFINER)
-- ---------------------------------------------------------------------------

-- "MOTORISTA PLENO" -> "MOTORISTA"; "SUPERVISOR(A) DE DISTRIBUIÇÃO JUNIOR" -> "SUPERVISOR(A) DE DISTRIBUIÇÃO"
create or replace function public.seg_funcao_base(p text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
           when coalesce(array_length(w, 1), 0) > 1
            and translate(w[array_length(w, 1)], 'ÚÊÉÛ', 'UEEU')
                in ('I', 'II', 'III', 'IV', 'V', 'JR', 'JUNIOR', 'PLENO', 'SENIOR', 'MASTER')
           then array_to_string(w[1:array_length(w, 1) - 1], ' ')
           else array_to_string(w, ' ')
         end
    from (select regexp_split_to_array(upper(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))), ' ') as w) x
   where btrim(coalesce(p, '')) <> '';
$$;

-- a categoria da CNH atende a mínima? (C, D e E incluem B; E inclui D e C)
create or replace function public.cnh_categoria_atende(p_cat text, p_min text)
returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_min is null then true
    when p_cat is null then false
    when p_min = 'A' then position('A' in p_cat) > 0
    else coalesce((select max(case l when 'B' then 1 when 'C' then 2 when 'D' then 3 when 'E' then 4 end)
                     from regexp_split_to_table(p_cat, '') l), 0)
         >= case p_min when 'B' then 1 when 'C' then 2 when 'D' then 3 when 'E' then 4 else 99 end
  end;
$$;

-- ---------------------------------------------------------------------------
-- quem gere: Equipe de Segurança, DP e owner/admin
-- ---------------------------------------------------------------------------

create or replace function public.seg_docs_pode_gerir(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.is_super_admin()
      or public.pode_tratar_seguranca(p_tenant)
      or public.has_tenant_role(p_tenant, '{hr}'::public.member_role[]);
$$;
revoke execute on function public.seg_docs_pode_gerir(uuid) from public, anon;
grant execute on function public.seg_docs_pode_gerir(uuid) to authenticated;

-- grava a CNH com o histórico (interno: quem chama já conferiu a alçada)
create or replace function public.seg_cnh_gravar(
  p_tenant uuid, p_user uuid, p_numero text, p_categoria text, p_expedicao date, p_vencimento date,
  p_origem text, p_arquivo text, p_por uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_antes jsonb;
  v_depois jsonb;
begin
  select jsonb_build_object('numero', c.numero, 'categoria', c.categoria, 'expedicao', c.expedicao,
                            'vencimento', c.vencimento, 'origem', c.origem)
    into v_antes
    from public.seg_cnh c where c.tenant_id = p_tenant and c.user_id = p_user;

  insert into public.seg_cnh as c (tenant_id, user_id, numero, categoria, expedicao, vencimento, origem, arquivo_path, atualizado_em, atualizado_por)
  values (p_tenant, p_user, p_numero, p_categoria, p_expedicao, p_vencimento, p_origem, p_arquivo, now(), p_por)
  on conflict (tenant_id, user_id) do update
     set numero = excluded.numero, categoria = excluded.categoria, expedicao = excluded.expedicao,
         vencimento = excluded.vencimento, origem = excluded.origem,
         arquivo_path = coalesce(excluded.arquivo_path, c.arquivo_path),
         atualizado_em = now(), atualizado_por = excluded.atualizado_por;

  v_depois := jsonb_build_object('numero', p_numero, 'categoria', p_categoria, 'expedicao', p_expedicao,
                                 'vencimento', p_vencimento, 'origem', p_origem);
  if v_antes is distinct from v_depois then
    insert into public.seg_docs_historico (tenant_id, user_id, tipo, antes, depois, origem, por)
    values (p_tenant, p_user, 'cnh', v_antes, v_depois, p_origem, p_por);
  end if;
end;
$$;
revoke execute on function public.seg_cnh_gravar(uuid, uuid, text, text, date, date, text, text, uuid) from public, anon, authenticated;

create or replace function public.seg_toxicologico_gravar(
  p_tenant uuid, p_user uuid, p_data_exame date, p_vencimento date, p_origem text, p_por uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_antes jsonb;
  v_depois jsonb;
begin
  select jsonb_build_object('data_exame', t.data_exame, 'vencimento', t.vencimento, 'origem', t.origem)
    into v_antes
    from public.seg_toxicologico t where t.tenant_id = p_tenant and t.user_id = p_user;

  insert into public.seg_toxicologico as t (tenant_id, user_id, data_exame, vencimento, origem, atualizado_em, atualizado_por)
  values (p_tenant, p_user, p_data_exame, p_vencimento, p_origem, now(), p_por)
  on conflict (tenant_id, user_id) do update
     set data_exame = excluded.data_exame, vencimento = excluded.vencimento, origem = excluded.origem,
         atualizado_em = now(), atualizado_por = excluded.atualizado_por;

  v_depois := jsonb_build_object('data_exame', p_data_exame, 'vencimento', p_vencimento, 'origem', p_origem);
  if v_antes is distinct from v_depois then
    insert into public.seg_docs_historico (tenant_id, user_id, tipo, antes, depois, origem, por)
    values (p_tenant, p_user, 'toxicologico', v_antes, v_depois, p_origem, p_por);
  end if;
end;
$$;
revoke execute on function public.seg_toxicologico_gravar(uuid, uuid, date, date, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- painel: Segurança/DP/admin (tudo, com número) ou gestor (cadeia, sem número)
-- ---------------------------------------------------------------------------

create or replace function public.seg_docs_painel(p_tenant uuid, p_unit_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_gere boolean;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_linhas jsonb;
begin
  if not public.is_tenant_member(p_tenant) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  v_gere := public.seg_docs_pode_gerir(p_tenant);
  if not v_gere and not public.has_tenant_role(p_tenant, '{owner,admin,manager,team_lead}'::public.member_role[]) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;

  with base as (
    select m.id as mid, m.user_id, m.employee_code, m.manager_id,
           pr.full_name, po.name as funcao, public.seg_funcao_base(po.name) as funcao_base, d.name as setor
      from public.memberships m
      join public.profiles pr on pr.id = m.user_id
      left join public.positions po on po.id = m.position_id
      left join public.departments d on d.id = m.department_id
     where m.tenant_id = p_tenant and m.is_active
       and (p_unit_ids is null or exists (select 1 from public.membership_units mu
                                           where mu.membership_id = m.id and mu.unit_id = any(p_unit_ids)))
  ),
  visiveis as (
    select b.*, f.exige_cnh, f.categoria_minima, f.exige_toxicologico
      from base b
      left join public.seg_doc_funcoes f on f.tenant_id = p_tenant and f.funcao = b.funcao_base
     where (v_gere or public.manages_user(b.user_id, p_tenant))
       and (coalesce(f.exige_cnh, false) or coalesce(f.exige_toxicologico, false)
            or exists (select 1 from public.seg_cnh c where c.tenant_id = p_tenant and c.user_id = b.user_id)
            or exists (select 1 from public.seg_toxicologico t where t.tenant_id = p_tenant and t.user_id = b.user_id))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', v.user_id,
           'nome', v.full_name,
           'matricula', v.employee_code,
           'unidades', (select string_agg(u.name, ', ' order by u.name)
                          from public.membership_units mu join public.units u on u.id = mu.unit_id
                         where mu.membership_id = v.mid),
           'setor', v.setor,
           'funcao', v.funcao,
           'funcao_base', v.funcao_base,
           'gestor', (select full_name from public.profiles where id = v.manager_id),
           'exige_cnh', coalesce(v.exige_cnh, false),
           'categoria_minima', v.categoria_minima,
           'exige_toxicologico', coalesce(v.exige_toxicologico, false),
           'cnh', (select jsonb_build_object(
                      'numero', case when v_gere then c.numero end,
                      'categoria', c.categoria, 'expedicao', c.expedicao, 'vencimento', c.vencimento,
                      'origem', c.origem, 'atualizado_em', c.atualizado_em,
                      'tem_arquivo', c.arquivo_path is not null)
                     from public.seg_cnh c where c.tenant_id = p_tenant and c.user_id = v.user_id),
           'toxicologico', (select jsonb_build_object(
                      'data_exame', t.data_exame, 'vencimento', t.vencimento,
                      'origem', t.origem, 'atualizado_em', t.atualizado_em)
                     from public.seg_toxicologico t where t.tenant_id = p_tenant and t.user_id = v.user_id),
           'envio_conferir', v_gere and exists (select 1 from public.seg_cnh_envios e
                                                 where e.tenant_id = p_tenant and e.user_id = v.user_id
                                                   and e.status = 'conferencia')
         ) order by v.full_name), '[]'::jsonb)
    into v_linhas
    from visiveis v;

  return jsonb_build_object(
    'pode_gerir', v_gere,
    'hoje', v_hoje,
    'avisos_desde', (select c.avisos_desde from public.seg_docs_config c where c.tenant_id = p_tenant),
    'linhas', v_linhas);
end;
$$;
revoke execute on function public.seg_docs_painel(uuid, uuid[]) from public, anon;
grant execute on function public.seg_docs_painel(uuid, uuid[]) to authenticated;

-- a própria CNH e o próprio toxicológico (Minha CNH)
create or replace function public.seg_doc_minha(p_tenant uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select case when not public.is_tenant_member(p_tenant) then null else (
    select jsonb_build_object(
      'hoje', (now() at time zone 'America/Sao_Paulo')::date,
      'funcao', po.name,
      'exige_cnh', coalesce(f.exige_cnh, false),
      'categoria_minima', f.categoria_minima,
      'exige_toxicologico', coalesce(f.exige_toxicologico, false),
      'cnh', (select jsonb_build_object('numero', c.numero, 'categoria', c.categoria, 'expedicao', c.expedicao,
                                        'vencimento', c.vencimento, 'origem', c.origem, 'atualizado_em', c.atualizado_em)
                from public.seg_cnh c where c.tenant_id = p_tenant and c.user_id = m.user_id),
      'toxicologico', (select jsonb_build_object('data_exame', t.data_exame, 'vencimento', t.vencimento,
                                                 'origem', t.origem, 'atualizado_em', t.atualizado_em)
                from public.seg_toxicologico t where t.tenant_id = p_tenant and t.user_id = m.user_id),
      'ultimo_envio', (select jsonb_build_object('status', e.status, 'motivo', e.motivo, 'criado_em', e.criado_em,
                                                 'resolvido_em', e.resolvido_em)
                         from public.seg_cnh_envios e
                        where e.tenant_id = p_tenant and e.user_id = m.user_id
                        order by e.criado_em desc limit 1))
      from public.memberships m
      left join public.positions po on po.id = m.position_id
      left join public.seg_doc_funcoes f on f.tenant_id = p_tenant and f.funcao = public.seg_funcao_base(po.name)
     where m.tenant_id = p_tenant and m.user_id = (select auth.uid())
     limit 1)
  end;
$$;
revoke execute on function public.seg_doc_minha(uuid) from public, anon;
grant execute on function public.seg_doc_minha(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- registro manual (Segurança, DP, owner/admin)
-- ---------------------------------------------------------------------------

create or replace function public.seg_cnh_salvar(
  p_tenant uuid, p_user uuid, p_numero text, p_categoria text, p_expedicao date, p_vencimento date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_num text := nullif(regexp_replace(coalesce(p_numero, ''), '\D', '', 'g'), '');
  v_cat text := nullif(upper(btrim(coalesce(p_categoria, ''))), '');
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Só a Segurança, o DP e a administração registram CNH.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_user) then
    raise exception 'Colaborador não encontrado.';
  end if;
  if v_num is not null and length(v_num) between 9 and 10 then v_num := lpad(v_num, 11, '0'); end if;
  if v_num is not null and v_num !~ '^\d{11,12}$' then
    raise exception 'O número da CNH tem 11 dígitos.';
  end if;
  if v_cat is not null and v_cat !~ '^(A|B|C|D|E|AB|AC|AD|AE)$' then
    raise exception 'Categoria inválida.';
  end if;
  if p_vencimento is null then
    raise exception 'Informe o vencimento da CNH.';
  end if;
  if p_expedicao is not null and p_expedicao > p_vencimento then
    raise exception 'A expedição não pode ser depois do vencimento.';
  end if;
  perform public.seg_cnh_gravar(p_tenant, p_user, v_num, v_cat, p_expedicao, p_vencimento, 'manual', null, (select auth.uid()));
end;
$$;
revoke execute on function public.seg_cnh_salvar(uuid, uuid, text, text, date, date) from public, anon;
grant execute on function public.seg_cnh_salvar(uuid, uuid, text, text, date, date) to authenticated;

create or replace function public.seg_toxicologico_salvar(
  p_tenant uuid, p_user uuid, p_data_exame date, p_vencimento date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  -- sem vencimento informado: 2 anos e 6 meses da coleta (CTB, art. 148-A)
  v_venc date := coalesce(p_vencimento, (p_data_exame + interval '30 months')::date);
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Só a Segurança, o DP e a administração registram o toxicológico.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_user) then
    raise exception 'Colaborador não encontrado.';
  end if;
  if v_venc is null then
    raise exception 'Informe a data do exame ou o vencimento.';
  end if;
  if p_data_exame is not null and p_data_exame > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do exame não pode ser no futuro.';
  end if;
  if p_data_exame is not null and p_data_exame > v_venc then
    raise exception 'O vencimento não pode ser antes do exame.';
  end if;
  perform public.seg_toxicologico_gravar(p_tenant, p_user, p_data_exame, v_venc, 'manual', (select auth.uid()));
end;
$$;
revoke execute on function public.seg_toxicologico_salvar(uuid, uuid, date, date) from public, anon;
grant execute on function public.seg_toxicologico_salvar(uuid, uuid, date, date) to authenticated;

-- histórico de uma pessoa (quem gere)
create or replace function public.seg_docs_historico_da_pessoa(p_tenant uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
             'tipo', h.tipo, 'antes', h.antes, 'depois', h.depois, 'origem', h.origem,
             'por', (select full_name from public.profiles where id = h.por), 'em', h.em) order by h.em desc), '[]'::jsonb)
            from public.seg_docs_historico h
           where h.tenant_id = p_tenant and h.user_id = p_user);
end;
$$;
revoke execute on function public.seg_docs_historico_da_pessoa(uuid, uuid) from public, anon;
grant execute on function public.seg_docs_historico_da_pessoa(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- parâmetros: funções que exigem CNH / toxicológico, e os avisos
-- ---------------------------------------------------------------------------

create or replace function public.seg_doc_funcoes_listar(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  return (
    with ativas as (
      select public.seg_funcao_base(po.name) as funcao, count(*) as ativos
        from public.memberships m join public.positions po on po.id = m.position_id
       where m.tenant_id = p_tenant and m.is_active
       group by 1
    ),
    todas as (
      select funcao from ativas
      union select f.funcao from public.seg_doc_funcoes f
       where f.tenant_id = p_tenant and (f.exige_cnh or f.exige_toxicologico)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'funcao', t.funcao, 'ativos', coalesce(a.ativos, 0),
             'exige_cnh', coalesce(f.exige_cnh, false), 'categoria_minima', f.categoria_minima,
             'exige_toxicologico', coalesce(f.exige_toxicologico, false)) order by t.funcao), '[]'::jsonb)
      from todas t
      left join ativas a on a.funcao = t.funcao
      left join public.seg_doc_funcoes f on f.tenant_id = p_tenant and f.funcao = t.funcao
     where t.funcao is not null);
end;
$$;
revoke execute on function public.seg_doc_funcoes_listar(uuid) from public, anon;
grant execute on function public.seg_doc_funcoes_listar(uuid) to authenticated;

create or replace function public.seg_doc_funcao_salvar(
  p_tenant uuid, p_funcao text, p_exige_cnh boolean, p_categoria_minima text, p_exige_toxicologico boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_funcao text := public.seg_funcao_base(p_funcao);
  v_cat text := nullif(upper(btrim(coalesce(p_categoria_minima, ''))), '');
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Só a Segurança, o DP e a administração mudam os parâmetros.' using errcode = '42501';
  end if;
  if v_funcao is null then raise exception 'Função inválida.'; end if;
  if v_cat is not null and v_cat not in ('A', 'B', 'C', 'D', 'E') then raise exception 'Categoria inválida.'; end if;
  insert into public.seg_doc_funcoes as f (tenant_id, funcao, exige_cnh, categoria_minima, exige_toxicologico, atualizado_em, atualizado_por)
  values (p_tenant, v_funcao, coalesce(p_exige_cnh, false), case when p_exige_cnh then v_cat end,
          coalesce(p_exige_toxicologico, false), now(), (select auth.uid()))
  on conflict (tenant_id, funcao) do update
     set exige_cnh = excluded.exige_cnh, categoria_minima = excluded.categoria_minima,
         exige_toxicologico = excluded.exige_toxicologico, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end;
$$;
revoke execute on function public.seg_doc_funcao_salvar(uuid, text, boolean, text, boolean) from public, anon;
grant execute on function public.seg_doc_funcao_salvar(uuid, text, boolean, text, boolean) to authenticated;

create or replace function public.seg_docs_avisos_ligar(p_tenant uuid, p_ligado boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Só a Segurança, o DP e a administração ligam os avisos.' using errcode = '42501';
  end if;
  insert into public.seg_docs_config as c (tenant_id, avisos_desde, atualizado_em, atualizado_por)
  values (p_tenant, case when p_ligado then (now() at time zone 'America/Sao_Paulo')::date end, now(), (select auth.uid()))
  on conflict (tenant_id) do update
     set avisos_desde = case when p_ligado then coalesce(c.avisos_desde, excluded.avisos_desde) end,
         atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end;
$$;
revoke execute on function public.seg_docs_avisos_ligar(uuid, boolean) from public, anon;
grant execute on function public.seg_docs_avisos_ligar(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- importação do Domínio: casa por unidade + matrícula e nunca volta atrás
-- ---------------------------------------------------------------------------

create or replace function public.seg_cnh_importar(p_tenant uuid, p_linhas jsonb, p_simular boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  r jsonb;
  v_user uuid;
  v_num text; v_cat text; v_exp date; v_venc date;
  c public.seg_cnh%rowtype;
  v_novas int := 0; v_atualizadas int := 0; v_mantidas int := 0; v_iguais int := 0;
  v_sem_vinculo int := 0; v_invalidas int := 0;
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  for r in select value from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) loop
    v_num := nullif(regexp_replace(coalesce(r ->> 'numero', ''), '\D', '', 'g'), '');
    if v_num is not null and length(v_num) between 9 and 10 then v_num := lpad(v_num, 11, '0'); end if;
    if v_num is not null and v_num !~ '^\d{11,12}$' then v_num := null; end if;
    v_cat := nullif(upper(btrim(coalesce(r ->> 'categoria', ''))), '');
    if v_cat is not null and v_cat !~ '^(A|B|C|D|E|AB|AC|AD|AE)$' then v_cat := null; end if;
    begin
      v_exp := nullif(r ->> 'expedicao', '')::date;
      v_venc := nullif(r ->> 'vencimento', '')::date;
    exception when others then
      v_invalidas := v_invalidas + 1;
      continue;
    end;
    if v_num is null and v_cat is null and v_venc is null then continue; end if;

    select m.user_id into v_user
      from public.memberships m
      join public.membership_units mu on mu.membership_id = m.id
      join public.units u on u.id = mu.unit_id
     where m.tenant_id = p_tenant and m.is_active
       and m.employee_code = btrim(r ->> 'matricula')
       and lower(unaccent(u.name)) = lower(unaccent(btrim(r ->> 'unidade')))
     limit 1;
    if v_user is null then
      v_sem_vinculo := v_sem_vinculo + 1;
      continue;
    end if;

    select * into c from public.seg_cnh where tenant_id = p_tenant and user_id = v_user;
    if not found then
      v_novas := v_novas + 1;
      if not p_simular then
        perform public.seg_cnh_gravar(p_tenant, v_user, v_num, v_cat, v_exp, v_venc, 'importacao', null, (select auth.uid()));
      end if;
    elsif v_venc is not null and (c.vencimento is null or v_venc > c.vencimento) then
      -- o Domínio trouxe uma CNH mais nova
      v_atualizadas := v_atualizadas + 1;
      if not p_simular then
        perform public.seg_cnh_gravar(p_tenant, v_user, coalesce(v_num, c.numero), coalesce(v_cat, c.categoria),
                                      coalesce(v_exp, c.expedicao), v_venc, 'importacao', null, (select auth.uid()));
      end if;
    elsif v_venc is not distinct from c.vencimento and c.origem in ('importacao', 'inventario')
          and (v_num is distinct from c.numero or v_cat is distinct from c.categoria or v_exp is distinct from c.expedicao)
          and (v_num is not null or v_cat is not null or v_exp is not null) then
      -- mesmo vencimento: completa ou corrige o que veio da própria importação
      v_atualizadas := v_atualizadas + 1;
      if not p_simular then
        perform public.seg_cnh_gravar(p_tenant, v_user, coalesce(v_num, c.numero), coalesce(v_cat, c.categoria),
                                      coalesce(v_exp, c.expedicao), c.vencimento, c.origem, null, (select auth.uid()));
      end if;
    elsif v_venc is not distinct from c.vencimento then
      v_iguais := v_iguais + 1;
    else
      -- o sistema tem uma CNH mais nova (renovação registrada aqui): fica
      v_mantidas := v_mantidas + 1;
    end if;
  end loop;

  return jsonb_build_object('novas', v_novas, 'atualizadas', v_atualizadas, 'iguais', v_iguais,
                            'mantidas', v_mantidas, 'sem_vinculo', v_sem_vinculo, 'invalidas', v_invalidas);
end;
$$;
revoke execute on function public.seg_cnh_importar(uuid, jsonb, boolean) from public, anon;
grant execute on function public.seg_cnh_importar(uuid, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- envio do colaborador (PDF da CNH digital lido pela IA no servidor)
-- ---------------------------------------------------------------------------

-- só o servidor chama (service role), depois de ler o arquivo e conferir o CPF:
-- pela chave pública daria para "enviar" uma CNH inventada
create or replace function public.seg_cnh_envio_registrar(
  p_tenant uuid, p_user uuid, p_arquivo text, p_arquivo_nome text, p_lido jsonb, p_status text, p_motivo text,
  p_numero text, p_categoria text, p_expedicao date, p_vencimento date)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_nome text;
  v_gestores uuid[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  if p_status not in ('aplicado', 'conferencia') then raise exception 'status inválido'; end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.is_active) then
    raise exception 'Colaborador não encontrado.';
  end if;

  insert into public.seg_cnh_envios (tenant_id, user_id, arquivo_path, arquivo_nome, lido, status, motivo,
                                     resolvido_em)
  values (p_tenant, p_user, p_arquivo, p_arquivo_nome, p_lido, p_status, p_motivo,
          case when p_status = 'aplicado' then now() end)
  returning id into v_id;

  if p_status = 'aplicado' then
    perform public.seg_cnh_gravar(p_tenant, p_user, p_numero, p_categoria, p_expedicao, p_vencimento,
                                  'colaborador', p_arquivo, p_user);
  else
    select full_name into v_nome from public.profiles where id = p_user;
    v_gestores := array(
      select e.user_id from public.seg_equipe e where e.tenant_id = p_tenant
      union
      select m.user_id from public.memberships m where m.tenant_id = p_tenant and m.is_active and m.is_hr);
    perform public.notify_users_sistema(p_tenant, v_gestores, 'seg_doc_envio',
      'CNH para conferir: ' || coalesce(v_nome, 'colaborador'),
      'A leitura automática não confirmou tudo. Confira o arquivo em Segurança > CNH e toxicológico.');
  end if;
  return v_id;
end;
$$;
revoke execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.seg_cnh_envio_registrar(uuid, uuid, text, text, jsonb, text, text, text, text, date, date) to service_role;

-- envios esperando conferência (quem gere)
create or replace function public.seg_cnh_envios_para_conferir(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', e.id, 'user_id', e.user_id, 'nome', p.full_name, 'matricula', m.employee_code,
            'arquivo_nome', e.arquivo_nome, 'lido', e.lido, 'motivo', e.motivo, 'criado_em', e.criado_em,
            'atual', (select jsonb_build_object('numero', c.numero, 'categoria', c.categoria,
                                                'expedicao', c.expedicao, 'vencimento', c.vencimento)
                        from public.seg_cnh c where c.tenant_id = e.tenant_id and c.user_id = e.user_id))
            order by e.criado_em), '[]'::jsonb)
            from public.seg_cnh_envios e
            join public.profiles p on p.id = e.user_id
            left join public.memberships m on m.tenant_id = e.tenant_id and m.user_id = e.user_id
           where e.tenant_id = p_tenant and e.status = 'conferencia');
end;
$$;
revoke execute on function public.seg_cnh_envios_para_conferir(uuid) from public, anon;
grant execute on function public.seg_cnh_envios_para_conferir(uuid) to authenticated;

-- a Segurança ou o DP aplicam (com os dados conferidos) ou recusam (com motivo)
create or replace function public.seg_cnh_envio_resolver(
  p_envio uuid, p_aplicar boolean, p_numero text, p_categoria text, p_expedicao date, p_vencimento date, p_motivo text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  e public.seg_cnh_envios%rowtype;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  select * into e from public.seg_cnh_envios where id = p_envio for update;
  if not found or e.status <> 'conferencia' then
    raise exception 'Envio não encontrado ou já resolvido.';
  end if;
  if not public.seg_docs_pode_gerir(e.tenant_id) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;

  if p_aplicar then
    -- mesmas validações do registro manual; a origem fica "colaborador", com o arquivo
    perform public.seg_cnh_salvar(e.tenant_id, e.user_id, p_numero, p_categoria, p_expedicao, p_vencimento);
    update public.seg_cnh set origem = 'colaborador', arquivo_path = e.arquivo_path
     where tenant_id = e.tenant_id and user_id = e.user_id;
    update public.seg_cnh_envios
       set status = 'aplicado', resolvido_por = (select auth.uid()), resolvido_em = now()
     where id = p_envio;
  else
    if v_motivo is null then raise exception 'Conte o motivo da recusa.'; end if;
    update public.seg_cnh_envios
       set status = 'recusado', motivo = left(v_motivo, 300), resolvido_por = (select auth.uid()), resolvido_em = now()
     where id = p_envio;
    perform public.notify_users_sistema(e.tenant_id, array[e.user_id], 'seg_doc_envio_recusado',
      'Sua CNH enviada não foi aceita', left(v_motivo, 300));
  end if;
end;
$$;
revoke execute on function public.seg_cnh_envio_resolver(uuid, boolean, text, text, date, date, text) from public, anon;
grant execute on function public.seg_cnh_envio_resolver(uuid, boolean, text, text, date, date, text) to authenticated;

-- caminho do arquivo de um envio, para o servidor assinar: quem gere ou o dono
create or replace function public.seg_cnh_envio_arquivo(p_envio uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select e.arquivo_path
    from public.seg_cnh_envios e
   where e.id = p_envio
     and (e.user_id = (select auth.uid()) or public.seg_docs_pode_gerir(e.tenant_id));
$$;
revoke execute on function public.seg_cnh_envio_arquivo(uuid) from public, anon;
grant execute on function public.seg_cnh_envio_arquivo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- avisos automáticos (rotina diária)
-- ---------------------------------------------------------------------------

-- O marco do dia: só o da faixa atual sai (quem entra a 20 dias do vencimento
-- recebe o de 30, não o de 60 atrasado). Vencida: um lembrete por semana.
create or replace function public.seg_docs_marco(p_dias integer)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_dias is null then null
    when p_dias < 0 then 'vencida:' || ((-p_dias - 1) / 7)
    when p_dias = 0 then 'hoje'
    when p_dias <= 7 then '7'
    when p_dias <= 15 then '15'
    when p_dias <= 30 then '30'
    when p_dias <= 60 then '60'
  end;
$$;

create or replace function public.seg_docs_avisar(p_hoje date default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date);
  cfg record;
  r record;
  v_n integer := 0;
  v_doc text; v_titulo text; v_corpo text; v_data text;
  v_venc int; v_30 int; v_sem int;
begin
  for cfg in select * from public.seg_docs_config where avisos_desde is not null and avisos_desde <= v_hoje loop

    for r in
      with pessoas as (
        select m.user_id, m.manager_id, pr.full_name,
               coalesce(f.exige_cnh, false) as exige_cnh, coalesce(f.exige_toxicologico, false) as exige_toxi
          from public.memberships m
          join public.profiles pr on pr.id = m.user_id
          left join public.positions po on po.id = m.position_id
          left join public.seg_doc_funcoes f on f.tenant_id = m.tenant_id and f.funcao = public.seg_funcao_base(po.name)
         where m.tenant_id = cfg.tenant_id and m.is_active
      ),
      docs as (
        select p.*, 'cnh'::text as tipo, c.vencimento
          from pessoas p join public.seg_cnh c on c.tenant_id = cfg.tenant_id and c.user_id = p.user_id
         where p.exige_cnh and c.vencimento is not null
        union all
        select p.*, 'toxicologico', t.vencimento
          from pessoas p join public.seg_toxicologico t on t.tenant_id = cfg.tenant_id and t.user_id = p.user_id
         where p.exige_toxi
      )
      select d.*, (d.vencimento - v_hoje) as dias, public.seg_docs_marco(d.vencimento - v_hoje) as marco
        from docs d
       where public.seg_docs_marco(d.vencimento - v_hoje) is not null
    loop
      v_doc := case when r.tipo = 'cnh' then 'CNH' else 'exame toxicológico' end;
      v_data := to_char(r.vencimento, 'DD/MM/YYYY');

      -- ao colaborador: todos os marcos
      if r.dias < 0 then
        v_titulo := case when r.tipo = 'cnh' then 'Sua CNH está vencida' else 'Seu exame toxicológico está vencido' end;
        v_corpo := 'Venceu em ' || v_data || '. ' || case when r.tipo = 'cnh'
          then 'Renove e envie a CNH nova em Minha CNH.' else 'Faça o exame e avise a Segurança.' end;
      elsif r.dias = 0 then
        v_titulo := case when r.tipo = 'cnh' then 'Sua CNH vence hoje' else 'Seu exame toxicológico vence hoje' end;
        v_corpo := case when r.tipo = 'cnh' then 'Renove e envie a CNH nova em Minha CNH.' else 'Faça o exame e avise a Segurança.' end;
      else
        v_titulo := case when r.tipo = 'cnh' then 'Sua CNH vence em ' else 'Seu exame toxicológico vence em ' end
                    || r.dias || case when r.dias = 1 then ' dia' else ' dias' end;
        v_corpo := 'Vence em ' || v_data || '. ' || case when r.tipo = 'cnh'
          then 'Renove a tempo e envie a CNH nova em Minha CNH.' else 'Agende o exame e avise a Segurança.' end;
      end if;
      insert into public.seg_docs_avisos (tenant_id, user_id, tipo, vencimento, marco, para, papel, titulo, corpo)
      values (cfg.tenant_id, r.user_id, r.tipo, r.vencimento, r.marco, r.user_id, 'colaborador', v_titulo, v_corpo)
      on conflict do nothing;
      if found then
        perform public.notify_users_sistema(cfg.tenant_id, array[r.user_id], 'seg_doc_meu', v_titulo, v_corpo);
        v_n := v_n + 1;
      end if;

      -- ao gestor: 30 dias antes e no vencimento (o primeiro dia em que já não vale)
      if r.manager_id is not null and r.manager_id <> r.user_id and (r.marco = '30' or r.dias <= 0) then
        v_titulo := case when r.dias <= 0
          then case when r.tipo = 'cnh' then 'CNH vencida: ' else 'Toxicológico vencido: ' end
          else case when r.tipo = 'cnh' then 'CNH vence em ' else 'Toxicológico vence em ' end || r.dias || ' dias: '
          end || coalesce(r.full_name, 'colaborador');
        v_corpo := case when r.dias < 0 then 'Venceu em ' when r.dias = 0 then 'Vence hoje, ' else 'Vence em ' end
                   || v_data || '. Acompanhe em Segurança > CNH e toxicológico.';
        insert into public.seg_docs_avisos (tenant_id, user_id, tipo, vencimento, marco, para, papel, titulo, corpo)
        values (cfg.tenant_id, r.user_id, r.tipo, r.vencimento, case when r.dias <= 0 then 'gestor:vencida' else 'gestor:30' end,
                r.manager_id, 'gestor', v_titulo, v_corpo)
        on conflict do nothing;
        if found then
          perform public.notify_users_sistema(cfg.tenant_id, array[r.manager_id], 'seg_doc_equipe', v_titulo, v_corpo);
          v_n := v_n + 1;
        end if;
      end if;
    end loop;

    -- resumo semanal à Equipe de Segurança (segunda-feira)
    if extract(isodow from v_hoje) = 1 then
      with pessoas as (
        select m.user_id, coalesce(f.exige_cnh, false) as exige_cnh, coalesce(f.exige_toxicologico, false) as exige_toxi
          from public.memberships m
          left join public.positions po on po.id = m.position_id
          left join public.seg_doc_funcoes f on f.tenant_id = m.tenant_id and f.funcao = public.seg_funcao_base(po.name)
         where m.tenant_id = cfg.tenant_id and m.is_active
      ),
      v as (
        select (select c.vencimento from public.seg_cnh c where c.tenant_id = cfg.tenant_id and c.user_id = p.user_id) as venc
          from pessoas p where p.exige_cnh
        union all
        select (select t.vencimento from public.seg_toxicologico t where t.tenant_id = cfg.tenant_id and t.user_id = p.user_id)
          from pessoas p where p.exige_toxi
      )
      select count(*) filter (where venc < v_hoje),
             count(*) filter (where venc between v_hoje and v_hoje + 30),
             count(*) filter (where venc is null)
        into v_venc, v_30, v_sem
        from v;
      if v_venc + v_30 + v_sem > 0 then
        v_titulo := 'CNH e toxicológico: resumo da semana';
        v_corpo := v_venc || ' vencido(s), ' || v_30 || ' vencendo em até 30 dias e ' || v_sem || ' sem cadastro.';
        for r in select e.user_id from public.seg_equipe e where e.tenant_id = cfg.tenant_id loop
          insert into public.seg_docs_avisos (tenant_id, user_id, tipo, vencimento, marco, para, papel, titulo, corpo)
          values (cfg.tenant_id, null, 'resumo', v_hoje, 'resumo', r.user_id, 'seguranca', v_titulo, v_corpo)
          on conflict do nothing;
          if found then
            perform public.notify_users_sistema(cfg.tenant_id, array[r.user_id], 'seg_doc_resumo', v_titulo, v_corpo);
            v_n := v_n + 1;
          end if;
        end loop;
      end if;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.seg_docs_avisar(date) from public, anon, authenticated;

-- e-mails dos avisos do dia (quem chama é a rota /api/seg-documentos, com o segredo)
create or replace function public.seg_docs_pegar(p_segredo text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_out jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_segredo is null
     or p_segredo is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;

  with marcados as (
    update public.seg_docs_avisos a
       set email_em = now()
     where a.email_em is null and a.criado_em > now() - interval '2 days'
    returning a.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'tipo', m.tipo, 'papel', m.papel, 'marco', m.marco,
           'titulo', m.titulo, 'corpo', m.corpo,
           'email', public.email_de_contato(m.para),
           'para', (select full_name from public.profiles where id = m.para),
           'empresa', tn.name)), '[]'::jsonb)
    into v_out
    from marcados m
    join public.tenants tn on tn.id = m.tenant_id;

  return (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_out) x where x ->> 'email' is not null);
end;
$$;
revoke execute on function public.seg_docs_pegar(text) from public, anon, authenticated;
grant execute on function public.seg_docs_pegar(text) to service_role;

create or replace function public.seg_docs_disparar()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_segredo text;
begin
  if not exists (select 1 from public.seg_docs_avisos where email_em is null and criado_em > now() - interval '2 days') then
    return;
  end if;
  select s.decrypted_secret into v_segredo from vault.decrypted_secrets s where s.name = 'push_webhook_segredo';
  if v_segredo is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://managerhub.4yousmartsolutions.com.br/api/seg-documentos',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-segredo', v_segredo),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke execute on function public.seg_docs_disparar() from public, anon, authenticated;

-- todo dia às 07:00 (Brasília): avisos no sininho e, em seguida, os e-mails
select cron.schedule('seg-docs-avisos', '0 10 * * *',
  'select public.seg_docs_avisar(null); select public.seg_docs_disparar();');

-- ---------------------------------------------------------------------------
-- carga: parâmetros iniciais (LUIZ, 11/12/2026) e a tela liberada nas unidades
-- ---------------------------------------------------------------------------

insert into public.seg_doc_funcoes (tenant_id, funcao, exige_cnh, categoria_minima, exige_toxicologico)
values ('373d5ce2-9c41-4cad-bfe7-24b80616ffa9', 'MOTORISTA', true, 'C', true),
       ('373d5ce2-9c41-4cad-bfe7-24b80616ffa9', 'MOTORISTA DE CARRETA', true, 'E', true),
       ('373d5ce2-9c41-4cad-bfe7-24b80616ffa9', 'REPRESENTANTE DE NEGOCIOS', true, 'B', false),
       ('373d5ce2-9c41-4cad-bfe7-24b80616ffa9', 'PROMOTOR DE VENDAS', true, 'B', false)
on conflict (tenant_id, funcao) do nothing;

insert into public.seg_docs_config (tenant_id, avisos_desde)
values ('373d5ce2-9c41-4cad-bfe7-24b80616ffa9', null)
on conflict (tenant_id) do nothing;

insert into public.unit_modules (tenant_id, unit_id, module_key, state)
select u.tenant_id, u.id, 'seg_cnh', 'on'
  from public.units u
 where u.tenant_id = '373d5ce2-9c41-4cad-bfe7-24b80616ffa9'
on conflict do nothing;

notify pgrst, 'reload schema';
