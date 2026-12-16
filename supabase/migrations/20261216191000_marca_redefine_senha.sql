-- Marca "Redefine senha" (LUIZ, 16/12/2026): o TI redefine a senha de acesso
-- dos colaboradores sem ganhar o resto do acesso do DP (cadastro, dados
-- pessoais, folha). Concedida só por proprietário ou administrador, na ficha.
--
-- Onde: no perfil da pessoa (Pessoas), botão "Redefinir senha". O botão só
-- aparece se `pode_redefinir_senha` disser que sim, e a mesma regra trava a
-- gravação em `admin_set_password`:
--   - proprietário e administrador: qualquer pessoa da empresa (como antes);
--   - DP: todos, menos proprietário, administrador e conta da plataforma;
--   - marca "Redefine senha": todos, menos proprietário, administrador, conta
--     da plataforma e quem é do DP. Entrar na conta de alguém do DP daria a
--     quem tem só a marca os dados pessoais da empresa inteira.
-- A pessoa troca a senha no próximo acesso, e a redefinição fica no log.

alter table public.memberships add column if not exists is_redefine_senha boolean not null default false;
comment on column public.memberships.is_redefine_senha is
  'Redefine senha: redefine a senha de acesso pelo perfil da pessoa (admin_set_password), menos de proprietário, administrador e DP. Concedida só por owner/admin.';

create or replace function public.so_administracao_concede_redefine_senha()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.is_redefine_senha)
     or (tg_op = 'UPDATE' and new.is_redefine_senha is distinct from old.is_redefine_senha) then
    if not public.has_tenant_role(new.tenant_id, '{owner,admin}'::public.member_role[]) then
      raise exception 'Só o proprietário ou um administrador concede a redefinição de senha';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists memberships_so_administracao_concede_redefine_senha on public.memberships;
create trigger memberships_so_administracao_concede_redefine_senha
  before insert or update on public.memberships
  for each row execute function public.so_administracao_concede_redefine_senha();

-- Por que quem está logado NÃO pode redefinir a senha de p_user (nulo = pode).
create or replace function public.redefinir_senha_bloqueio(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid := public.my_active_tenant();
  v_admin boolean;
  v_dp boolean;
  v_marca boolean;
  v_papel public.member_role;
  v_alvo_dp boolean;
begin
  if (select auth.uid()) is null or v_tenant is null then
    return 'Não autenticado';
  end if;
  v_admin := public.has_tenant_role(v_tenant, array['owner','admin']::public.member_role[]);
  v_dp := public.has_tenant_role(v_tenant, array['hr']::public.member_role[]);
  v_marca := exists (select 1 from public.memberships m
                      where m.tenant_id = v_tenant and m.user_id = (select auth.uid())
                        and m.is_active and m.is_redefine_senha);
  if not (v_admin or v_dp or v_marca) then
    return 'Sem permissão';
  end if;

  select m.role, m.is_hr into v_papel, v_alvo_dp
    from public.memberships m
   where m.tenant_id = v_tenant and m.user_id = p_user;
  if not found then
    return 'Usuário não pertence à sua empresa';
  end if;
  if v_admin then
    return null;
  end if;
  if v_papel in ('owner', 'admin') or exists (select 1 from public.platform_admins pa where pa.user_id = p_user) then
    return 'A senha de proprietário ou administrador só o proprietário ou um administrador redefine.';
  end if;
  if v_dp then
    return null;
  end if;
  if v_papel = 'hr' or coalesce(v_alvo_dp, false) then
    return 'A senha de quem é do DP só o DP, o proprietário ou um administrador redefinem.';
  end if;
  return null;
end;
$function$;

-- Para a tela: mostrar ou não o botão.
create or replace function public.pode_redefinir_senha(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.redefinir_senha_bloqueio(p_user) is null;
$function$;

create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_caller uuid := auth.uid();
  v_tenant uuid;
  v_bloqueio text;
begin
  if v_caller is null then raise exception 'Não autenticado'; end if;
  if p_password is null or length(p_password) < 8 then
    raise exception 'A senha deve ter ao menos 8 caracteres';
  end if;

  v_tenant := public.my_active_tenant();
  v_bloqueio := public.redefinir_senha_bloqueio(p_user);
  if v_bloqueio is not null then
    raise exception '%', v_bloqueio;
  end if;

  update auth.users
    set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now(),
        raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                            || jsonb_build_object('must_change_password', true)
  where id = p_user;

  insert into public.audit_logs (tenant_id, actor_id, action, entity_type, entity_id, entity_label, summary)
  values (v_tenant, v_caller, 'UPDATE', 'senha', p_user::text,
          (select p.full_name from public.profiles p where p.id = p_user),
          'Redefiniu a senha de acesso');
end;
$function$;

revoke execute on function public.so_administracao_concede_redefine_senha() from public, anon, authenticated;
revoke execute on function public.redefinir_senha_bloqueio(uuid) from public, anon, authenticated;
revoke execute on function public.pode_redefinir_senha(uuid) from public, anon;
grant execute on function public.pode_redefinir_senha(uuid) to authenticated;
revoke execute on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

notify pgrst, 'reload schema';
