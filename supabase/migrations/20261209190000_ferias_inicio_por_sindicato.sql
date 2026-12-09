-- Sindicato do colaborador e a regra de início das férias (LUIZ, 09/12/2026).
--
-- A CLT (art. 134 §3º) proíbe começar as férias no descanso semanal, nos 2 dias
-- que o antecedem, em feriado e nos 2 dias antes de um feriado: o sistema só
-- aceitava início de segunda a quinta. A convenção do SINDICATO TRAB.TRANSPORTE
-- RODOVIARIOS MONTES CLAROS libera o início em qualquer dia, exceto domingo e
-- feriado, para qualquer período (não só as férias integrais).
--
-- A regra segue o SINDICATO, não a função: a mesma função (AJUDANTE JUNIOR)
-- tem gente no Transporte e na Federação da Movimentação de Mercadorias.
--   * sindicatos: catálogo da empresa, criado pela importação do Domínio
--     ("Cód Sind" + "Sindicato"); cada um com a regra de início (clt|convencao),
--     escolhida pelo DP em Configurações > Férias;
--   * memberships.sindicato_id: o sindicato atual da pessoa (importação ou ficha);
--   * ferias_validar_periodos: com "convencao", só domingo e feriado barram.
-- A parte de 25/12 e 1º/01 da cláusula é de férias coletivas, que o sistema não
-- tem: ficou de fora (LUIZ).

-- ── catálogo ───────────────────────────────────────────────────────────────
create table public.sindicatos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- "Cód Sind" do Domínio (nulo quando o arquivo não traz)
  codigo text,
  name text not null,
  -- clt: segunda a quinta, fora de feriado e das vésperas (art. 134)
  -- convencao: qualquer dia, exceto domingo e feriado
  ferias_inicio text not null default 'clt' check (ferias_inicio in ('clt', 'convencao')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create unique index sindicatos_codigo_unico on public.sindicatos (tenant_id, codigo) where codigo is not null;
create unique index sindicatos_nome_unico on public.sindicatos (tenant_id, name);

alter table public.sindicatos enable row level security;
revoke all on table public.sindicatos from public, anon, authenticated;
grant select on table public.sindicatos to authenticated;
grant update (ferias_inicio) on table public.sindicatos to authenticated;

create policy sindicatos_select on public.sindicatos
  for select to authenticated using (public.is_tenant_member(tenant_id));
create policy sindicatos_update on public.sindicatos
  for update to authenticated
  using (public.has_tenant_role(tenant_id, '{owner,admin,hr}'::public.member_role[]))
  with check (public.has_tenant_role(tenant_id, '{owner,admin,hr}'::public.member_role[]));

create or replace function public.sindicatos_carimbo()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end $$;
revoke execute on function public.sindicatos_carimbo() from public, anon, authenticated;
create trigger sindicatos_carimbo before update on public.sindicatos
  for each row execute function public.sindicatos_carimbo();
create trigger audit_sindicatos after insert or delete or update on public.sindicatos
  for each row execute function public.audit_trigger();

-- ── o sindicato da pessoa ──────────────────────────────────────────────────
alter table public.memberships
  add column if not exists sindicato_id uuid references public.sindicatos(id) on delete set null;
create index if not exists memberships_sindicato_idx on public.memberships (sindicato_id) where sindicato_id is not null;
comment on column public.memberships.sindicato_id is
  'Sindicato atual (importação do Domínio ou ficha). Decide a regra de início das férias.';

-- dado do cadastro: quem define é owner, admin ou DP, e só sindicato da empresa
create or replace function public.so_dp_define_sindicato()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
begin
  if new.sindicato_id is not null
     and (tg_op = 'INSERT' or new.sindicato_id is distinct from old.sindicato_id)
     and not exists (select 1 from public.sindicatos s where s.id = new.sindicato_id and s.tenant_id = new.tenant_id) then
    raise exception 'Sindicato de outra empresa';
  end if;
  if (select auth.uid()) is null then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.sindicato_id is not null)
     or (tg_op = 'UPDATE' and new.sindicato_id is distinct from old.sindicato_id) then
    if not public.has_tenant_role(new.tenant_id, '{owner,admin,hr}'::public.member_role[]) then
      raise exception 'Só o proprietário, um administrador ou o DP definem o sindicato';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.so_dp_define_sindicato() from public, anon, authenticated;
drop trigger if exists memberships_so_dp_define_sindicato on public.memberships;
create trigger memberships_so_dp_define_sindicato
  before insert or update on public.memberships
  for each row execute function public.so_dp_define_sindicato();

-- ── importação: acha ou cria o sindicato do arquivo ─────────────────────────
-- Pelo código do Domínio; sem código, pelo nome. Nome novo para o mesmo código
-- (o sindicato mudou de nome na folha) atualiza o catálogo.
create or replace function public.sindicato_garantir(p_tenant uuid, p_codigo text, p_nome text)
returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_cod text := nullif(regexp_replace(coalesce(p_codigo, ''), '^\s*0*(?=\d)|\s+$', '', 'g'), '');
  v_nome text := public.nome_limpo(p_nome);
  v_id uuid;
begin
  if v_nome is null then
    return null;
  end if;
  if v_cod is not null then
    select id into v_id from public.sindicatos where tenant_id = p_tenant and codigo = v_cod;
    if v_id is not null then
      update public.sindicatos set name = v_nome where id = v_id and name is distinct from v_nome
         and not exists (select 1 from public.sindicatos o where o.tenant_id = p_tenant and o.name = v_nome and o.id <> v_id);
      return v_id;
    end if;
  end if;
  select id into v_id from public.sindicatos
   where tenant_id = p_tenant and public.nome_canonico(name) = public.nome_canonico(v_nome)
   order by codigo nulls first limit 1;
  if v_id is not null then
    if v_cod is not null then
      update public.sindicatos set codigo = v_cod where id = v_id and codigo is null;
    end if;
    return v_id;
  end if;
  insert into public.sindicatos (tenant_id, codigo, name) values (p_tenant, v_cod, v_nome)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.sindicato_garantir(uuid, text, text) from public, anon, authenticated;

do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.admin_import_employees(jsonb,text,boolean)'::regprocedure);

  v_novo := replace(v_def, $a$  v_campos text;
begin$a$, $a$  v_campos text;
  -- sindicato (LUIZ, 09/12/2026)
  v_sind uuid; v_sindicatos int := 0;
begin$a$);
  if v_novo = v_def then raise exception 'âncora das variáveis da importação'; end if;
  v_def := v_novo;

  v_novo := replace(v_def, $a$      if v_unit_names is not null and v_mid is not null then$a$,
$a$      -- sindicato (LUIZ, 09/12/2026): só o arquivo do Domínio traz; vazio não mexe
      if v_mid is not null and nullif(trim(r->>'union_name'), '') is not null then
        v_sind := public.sindicato_garantir(v_tenant, r->>'union_code', r->>'union_name');
        update public.memberships set sindicato_id = v_sind
         where id = v_mid and sindicato_id is distinct from v_sind;
        if found then v_sindicatos := v_sindicatos + 1; end if;
      end if;

      if v_unit_names is not null and v_mid is not null then$a$);
  if v_novo = v_def or (length(v_novo) - length(replace(v_novo, 'sindicato_garantir', ''))) <> length('sindicato_garantir') then
    raise exception 'âncora das unidades da importação';
  end if;
  v_def := v_novo;

  v_novo := replace(v_def, $a$'avisos', v_avisos, 'errors', v_errors);$a$,
                           $a$'avisos', v_avisos, 'sindicatos', v_sindicatos, 'errors', v_errors);$a$);
  if v_novo = v_def then raise exception 'âncora do retorno da importação'; end if;
  execute v_novo;
end;
$do$;
revoke execute on function public.admin_import_employees(jsonb, text, boolean) from public, anon;

-- ── férias: a regra de início pelo sindicato ────────────────────────────────
do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.ferias_validar_periodos(uuid,uuid,jsonb,date,uuid,boolean,boolean)'::regprocedure);

  v_novo := replace(v_def, $a$  v_unidades uuid[];
begin$a$, $a$  v_unidades uuid[];
  -- convenção coletiva do sindicato (LUIZ, 09/12/2026)
  v_convencao boolean;
begin$a$);
  if v_novo = v_def then raise exception 'âncora das variáveis das férias'; end if;
  v_def := v_novo;

  v_novo := replace(v_def, $a$  v_n := coalesce(jsonb_array_length(p_periodos), 0);$a$,
$a$  v_convencao := exists (
    select 1 from public.memberships m
      join public.sindicatos s on s.id = m.sindicato_id
     where m.tenant_id = p_tenant and m.user_id = p_user and s.ferias_inicio = 'convencao');
  v_n := coalesce(jsonb_array_length(p_periodos), 0);$a$);
  if v_novo = v_def then raise exception 'âncora do sindicato nas férias'; end if;
  v_def := v_novo;

  v_novo := replace(v_def, $a$    if v_dow in (0, 5, 6) then$a$,
$a$    if v_convencao and v_dow = 0 then
      raise exception 'As férias não podem começar num domingo (convenção coletiva do sindicato).';
    end if;
    if not v_convencao and v_dow in (0, 5, 6) then$a$);
  if v_novo = v_def then raise exception 'âncora do dia da semana das férias'; end if;
  v_def := v_novo;

  v_novo := replace(v_def,
    $a$    if public.feriado_nas_unidades(p_tenant, r.ini + 1, v_unidades, true) or public.feriado_nas_unidades(p_tenant, r.ini + 2, v_unidades, true) then$a$,
    $a$    if not v_convencao and (public.feriado_nas_unidades(p_tenant, r.ini + 1, v_unidades, true) or public.feriado_nas_unidades(p_tenant, r.ini + 2, v_unidades, true)) then$a$);
  if v_novo = v_def then raise exception 'âncora da véspera de feriado das férias'; end if;
  execute v_novo;
end;
$do$;
revoke execute on function public.ferias_validar_periodos(uuid, uuid, jsonb, date, uuid, boolean, boolean) from public, anon, authenticated;

notify pgrst, 'reload schema';
