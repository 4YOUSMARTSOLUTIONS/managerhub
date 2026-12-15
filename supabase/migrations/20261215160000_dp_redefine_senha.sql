-- O DP também redefine a senha de acesso dos colaboradores (LUIZ, 15/12/2026).
-- Até aqui era só proprietário e administrador.
--
-- O limite: o DP não redefine a senha de proprietário, de administrador nem de
-- conta da plataforma. Redefinir a senha é entrar na conta, e entrar na conta
-- de quem administra o sistema daria ao DP o controle de tudo, inclusive o de
-- tirar a própria trava. Proprietário e administrador seguem como antes.
--
-- Toda redefinição passa a ficar no log do sistema: quem redefiniu, de quem e
-- quando. A senha não vai para o log, nem como hash.
create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_caller uuid := auth.uid();
  v_tenant uuid;
  v_admin boolean;
  v_papel_alvo public.member_role;
begin
  if v_caller is null then raise exception 'Não autenticado'; end if;
  if p_password is null or length(p_password) < 8 then
    raise exception 'A senha deve ter ao menos 8 caracteres';
  end if;

  v_tenant := public.my_active_tenant();
  v_admin := public.has_tenant_role(v_tenant, array['owner','admin']::public.member_role[]);
  if not (v_admin or public.has_tenant_role(v_tenant, array['hr']::public.member_role[])) then
    raise exception 'Sem permissão';
  end if;

  select m.role into v_papel_alvo
    from public.memberships m
   where m.user_id = p_user and m.tenant_id = v_tenant;
  if not found then
    raise exception 'Usuário não pertence à sua empresa';
  end if;

  if not v_admin and (
       v_papel_alvo in ('owner', 'admin')
       or exists (select 1 from public.platform_admins pa where pa.user_id = p_user)) then
    raise exception 'O DP não redefine a senha de proprietário ou administrador.';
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

revoke execute on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

notify pgrst, 'reload schema';
