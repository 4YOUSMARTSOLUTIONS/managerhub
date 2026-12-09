-- E-mail junto dos dados pessoais (09/12/2026), passo 1 de 2.
--
-- O e-mail de `profiles` vai sair do privilégio de coluna de `authenticated`
-- (passo 2, 20261209140100). Quem tem motivo para ler o e-mail de alguém passa a
-- recebê-lo pelas mesmas RPCs que já entregam CPF e telefone, com a mesma guarda:
--
--   meu_perfil_pessoal()          o próprio, por auth.uid()
--   tenant_dados_pessoais(tenant) owner/admin/manager/DP ou Área de Gente
--   equipe_dados_pessoais(tenant) a cadeia de quem chama (Gestor ou acima)
--
-- Este passo é compatível com o código antigo (só acrescenta uma coluna no fim
-- do retorno) e não abre nada novo: quem chama essas funções já lia o e-mail
-- pela tabela. Mudar o RETURNS TABLE exige drop + create; nenhuma função ou view
-- depende delas.

drop function if exists public.meu_perfil_pessoal();
create function public.meu_perfil_pessoal()
returns table(cpf text, phone text, birth_date date, gender gender_type, email text)
language sql
stable security definer
set search_path to 'public'
as $function$
  select p.cpf, p.phone, p.birth_date, p.gender, p.email
  from public.profiles p
  where (select auth.uid()) is not null
    and p.id = (select auth.uid());
$function$;

drop function if exists public.tenant_dados_pessoais(uuid);
create function public.tenant_dados_pessoais(p_tenant uuid default null::uuid)
returns table(id uuid, cpf text, phone text, birth_date date, gender gender_type, email text)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid := coalesce(p_tenant, public.my_active_tenant());
begin
  if v_tenant is null
     or not (public.has_tenant_role(v_tenant, array['owner','admin','manager','hr']::member_role[]) or public.is_area_de_gente(v_tenant)) then
    raise exception 'Sem permissão';
  end if;

  return query
    select p.id, p.cpf, p.phone, p.birth_date, p.gender, p.email
    from public.profiles p
    join public.memberships m on m.user_id = p.id and m.tenant_id = v_tenant;
end;
$function$;

drop function if exists public.equipe_dados_pessoais(uuid);
create function public.equipe_dados_pessoais(p_tenant uuid)
returns table(id uuid, cpf text, phone text, birth_date date, gender gender_type, email text)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  -- ver equipe exige o papel, não só o vínculo de gestor no cadastro
  if not public.has_tenant_role(p_tenant, '{owner,admin,manager,team_lead}'::public.member_role[]) then
    raise exception 'Sem permissão';
  end if;

  return query
    select p.id, p.cpf, p.phone, p.birth_date, p.gender, p.email
      from public.profiles p
     where p.id in (
       select mm.user_id from public.my_managed_memberships() mm
        where mm.tenant_id = p_tenant);
end;
$function$;

-- Função nova nasce com EXECUTE para PUBLIC (e o ACL padrão do Supabase dá a
-- anon). As três são chamadas pelo app logado, então só `authenticated` fica.
revoke execute on function public.meu_perfil_pessoal() from public, anon;
revoke execute on function public.tenant_dados_pessoais(uuid) from public, anon;
revoke execute on function public.equipe_dados_pessoais(uuid) from public, anon;
grant execute on function public.meu_perfil_pessoal() to authenticated, service_role;
grant execute on function public.tenant_dados_pessoais(uuid) to authenticated, service_role;
grant execute on function public.equipe_dados_pessoais(uuid) to authenticated, service_role;
