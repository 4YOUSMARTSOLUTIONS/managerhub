-- O desligado perde o acesso ao BANCO, e não só à tela (14/12/2026, pedido do LUIZ).
--
-- `requireContext` e as actions já recusavam `is_active = false`, mas as funções em
-- que a RLS se apoia (is_tenant_member, has_tenant_role, my_tenant_ids...) só
-- perguntavam se o vínculo EXISTIA. Com a sessão aberta, ou entrando de novo com a
-- mesma senha, o desligado lia pelo PostgREST tudo o que um colega lê.
--
-- Três camadas:
--  1. as funções de permissão exigem vínculo ativo (vale também no Storage e no Realtime);
--  2. `pgrst.db_pre_request` recusa qualquer consulta de quem não tem mais vínculo
--     ativo. Cobre as policies "é meu" (`created_by = auth.uid()`), que não passam pelas
--     funções: um gestor desligado ainda leria as ausências que lançou. Fica de fora só
--     a leitura de `memberships`, que a tela /suspenso usa para dizer que o acesso acabou;
--  3. desligar encerra as sessões e os avisos no celular na hora.

create or replace function public.acesso_encerrado()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $$
  -- responde só por quem chama. Quem nunca teve vínculo não é desligado.
  select exists (select 1 from public.memberships m where m.user_id = (select auth.uid()))
     and not exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.is_active)
     and not public.is_super_admin();
$$;
revoke execute on function public.acesso_encerrado() from public, anon;
grant execute on function public.acesso_encerrado() to authenticated, service_role;

-- ---------------------------------------------------------------- 1. permissões
create or replace function public.is_tenant_member(p_tenant uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select public.is_super_admin() or exists (
    select 1 from public.memberships where user_id = auth.uid() and tenant_id = p_tenant and is_active
  );
$$;

create or replace function public.has_tenant_role(p_tenant uuid, p_roles member_role[])
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select public.is_super_admin() or exists (
    select 1 from public.memberships
    where user_id = auth.uid() and tenant_id = p_tenant and is_active
      and (role = any(p_roles) or (is_hr and 'hr' = any(p_roles)))
  );
$$;

create or replace function public.my_tenant_ids()
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  select t.id from public.tenants t where public.is_super_admin()
  union
  select m.tenant_id from public.memberships m where m.user_id = (select auth.uid()) and m.is_active;
$$;

create or replace function public.current_tenant_ids()
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  select id from public.tenants where public.is_super_admin()
  union
  select tenant_id from public.memberships where user_id = auth.uid() and is_active;
$$;

create or replace function public.my_role_tenant_ids(p_roles member_role[])
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  select t.id from public.tenants t where public.is_super_admin()
  union
  select m.tenant_id from public.memberships m
  where m.user_id = (select auth.uid()) and m.is_active
    and (m.role = any(p_roles) or (m.is_hr and 'hr' = any(p_roles)));
$$;

create or replace function public.my_active_tenant()
returns uuid language sql stable security definer set search_path to 'public'
as $$
  select case when public.is_super_admin() then coalesce(
      (select tenant_id from public.platform_active_tenant where user_id = auth.uid()),
      (select id from public.tenants order by created_at limit 1)
    )
    else (select tenant_id from public.memberships where user_id = auth.uid() and is_active order by created_at limit 1)
  end;
$$;

create or replace function public.my_coworker_ids()
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  -- o desligado continua aparecendo para os colegas (ações e históricos antigos);
  -- quem precisa estar ativo é quem pergunta
  select distinct m2.user_id
  from public.memberships m1
  join public.memberships m2 on m2.tenant_id = m1.tenant_id
  where m1.user_id = (select auth.uid()) and m1.is_active;
$$;

create or replace function public.manages_user(p_owner uuid, p_tenant uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  with recursive acima as (
    select m.manager_id as chefe, 1 as nivel
      from public.memberships m
     where m.user_id = p_owner and m.tenant_id = p_tenant
    union all
    select m.manager_id, a.nivel + 1
      from acima a
      join public.memberships m on m.user_id = a.chefe and m.tenant_id = p_tenant
     where a.nivel < 10 and a.chefe is not null and a.chefe <> (select auth.uid())
  )
  select exists (
      select 1 from public.memberships eu
       where eu.user_id = (select auth.uid()) and eu.tenant_id = p_tenant and eu.is_active
         and eu.role in ('owner', 'admin', 'manager', 'team_lead'))
     and exists (select 1 from acima where chefe = (select auth.uid()));
$$;

create or replace function public.my_managed_memberships()
returns table(user_id uuid, tenant_id uuid) language sql stable security definer set search_path to 'public'
as $$
  with recursive equipe as (
    select m.user_id, m.tenant_id, 1 as nivel
      from public.memberships m
      join public.memberships eu
        on eu.user_id = (select auth.uid())
       and eu.tenant_id = m.tenant_id
       and eu.is_active
       and eu.role in ('owner', 'admin', 'manager', 'team_lead')
     where m.manager_id = (select auth.uid())
    union
    select f.user_id, f.tenant_id, e.nivel + 1
      from public.memberships f
      join equipe e
        on f.manager_id = e.user_id
       and f.tenant_id = e.tenant_id
     where e.nivel < 10
  )
  select distinct user_id, tenant_id from equipe;
$$;

-- a única que consulta o vínculo direto, sem passar pelas de cima, e vale no Storage
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.agendas_visiveis()'::regprocedure);
  v_novo := replace(v_def,
    'select m.tenant_id, m.role from public.memberships m where m.user_id = (select auth.uid())',
    'select m.tenant_id, m.role from public.memberships m where m.user_id = (select auth.uid()) and m.is_active');
  if v_novo = v_def then raise exception 'âncora de agendas_visiveis não encontrada'; end if;
  execute v_novo;
end $$;

revoke execute on function public.is_tenant_member(uuid) from public, anon;
revoke execute on function public.has_tenant_role(uuid, member_role[]) from public, anon;
revoke execute on function public.my_tenant_ids() from public, anon;
revoke execute on function public.current_tenant_ids() from public, anon;
revoke execute on function public.my_role_tenant_ids(member_role[]) from public, anon;
revoke execute on function public.my_active_tenant() from public, anon;
revoke execute on function public.my_coworker_ids() from public, anon;
revoke execute on function public.manages_user(uuid, uuid) from public, anon;
revoke execute on function public.my_managed_memberships() from public, anon;
revoke execute on function public.agendas_visiveis() from public, anon;

-- ------------------------------------------------- 2. antes de qualquer consulta
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.ver_como_antes_da_consulta()'::regprocedure);
  v_novo := replace(v_def, 'begin
  if v_cab is null or v_cab = '''' or position(''x-ver-como'' in v_cab) = 0 then',
'begin
  -- o desligado não consulta mais nada (14/12/2026). A exceção é o próprio
  -- vínculo, que a tela /suspenso lê para explicar por que o acesso acabou.
  if current_user = ''authenticated'' and public.acesso_encerrado()
     and not (current_setting(''request.method'', true) = ''GET''
              and current_setting(''request.path'', true) = ''/memberships'') then
    raise exception ''Seu acesso foi encerrado. Procure a administração da empresa.'' using errcode = ''42501'';
  end if;

  if v_cab is null or v_cab = '''' or position(''x-ver-como'' in v_cab) = 0 then');
  if v_novo = v_def then raise exception 'âncora de ver_como_antes_da_consulta não encontrada'; end if;
  execute v_novo;
end $$;

-- o Storage e o Realtime não passam pelo PostgREST
drop policy if exists sem_acesso_para_desligado on storage.objects;
create policy sem_acesso_para_desligado on storage.objects
  as restrictive for all to authenticated
  using (not (select public.acesso_encerrado()))
  with check (not (select public.acesso_encerrado()));
drop policy if exists sem_acesso_para_desligado on realtime.messages;
create policy sem_acesso_para_desligado on realtime.messages
  as restrictive for all to authenticated
  using (not (select public.acesso_encerrado()))
  with check (not (select public.acesso_encerrado()));

-- ------------------------------------------------- 3. sessões caem no desligamento
create or replace function public.encerrar_sessoes_no_desligamento()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.memberships m where m.user_id = new.user_id and m.is_active)
     and not exists (select 1 from public.platform_admins a where a.user_id = new.user_id) then
    delete from auth.sessions s where s.user_id = new.user_id;
    -- e o celular dele para de receber os avisos (a inscrição volta no próximo login)
    delete from public.push_inscricoes p where p.user_id = new.user_id;
  end if;
  return null;
end $$;
revoke execute on function public.encerrar_sessoes_no_desligamento() from public, anon, authenticated;

drop trigger if exists encerrar_sessoes_no_desligamento on public.memberships;
create trigger encerrar_sessoes_no_desligamento
  after update of is_active on public.memberships
  for each row when (old.is_active and not new.is_active)
  execute function public.encerrar_sessoes_no_desligamento();

-- quem já estava desligado e ainda tinha sessão aberta
delete from auth.sessions s
 where exists (select 1 from public.memberships m where m.user_id = s.user_id)
   and not exists (select 1 from public.memberships m where m.user_id = s.user_id and m.is_active)
   and not exists (select 1 from public.platform_admins a where a.user_id = s.user_id);
delete from public.push_inscricoes p
 where exists (select 1 from public.memberships m where m.user_id = p.user_id)
   and not exists (select 1 from public.memberships m where m.user_id = p.user_id and m.is_active)
   and not exists (select 1 from public.platform_admins a where a.user_id = p.user_id);
