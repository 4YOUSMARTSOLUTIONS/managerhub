-- Marca "Envia comunicados" (LUIZ, 10/12/2026).
--
-- Até aqui só o proprietário e o administrador escreviam, enviavam, retiravam
-- e acompanhavam comunicados. A marca dá esse mesmo poder no módulo a quem não
-- é administrador (o DP, a Área de Gente). Só owner e admin concedem.

alter table public.memberships add column if not exists is_envia_comunicados boolean not null default false;
comment on column public.memberships.is_envia_comunicados is
  'Escreve, envia, retira e acompanha comunicados, sem ser administrador. Só owner/admin concedem.';

create or replace function public.so_administracao_concede_envia_comunicados()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.is_envia_comunicados)
     or (tg_op = 'UPDATE' and new.is_envia_comunicados is distinct from old.is_envia_comunicados) then
    if not public.has_tenant_role(new.tenant_id, '{owner,admin}'::public.member_role[]) then
      raise exception 'Só o proprietário ou um administrador concede o envio de comunicados';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.so_administracao_concede_envia_comunicados() from public, anon, authenticated;
drop trigger if exists memberships_so_administracao_concede_envia_comunicados on public.memberships;
create trigger memberships_so_administracao_concede_envia_comunicados
  before insert or update on public.memberships
  for each row execute function public.so_administracao_concede_envia_comunicados();

-- quem gere os comunicados da empresa: owner, admin e quem tem a marca
create or replace function public.comunicados_pode_gerir(p_tenant uuid)
returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[])
      or exists (
        select 1 from public.memberships m
         where m.tenant_id = p_tenant and m.user_id = (select auth.uid())
           and m.is_active and m.is_envia_comunicados);
$$;
revoke execute on function public.comunicados_pode_gerir(uuid) from public, anon;

-- as guardas do módulo passam a usar a regra nova (patch no lugar, pela âncora)
do $do$
declare
  f text;
  v_def text;
  v_novo text;
begin
  foreach f in array array[
    'public.comunicado_salvar', 'public.comunicado_enviar', 'public.comunicado_retirar',
    'public.comunicado_apagar', 'public.comunicados_painel', 'public.comunicado_registrar_emails']
  loop
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = split_part(f, '.', 2);
    v_novo := regexp_replace(v_def,
      $a$public\.has_tenant_role\(([a-z_.]+), '\{owner,admin\}'::public\.member_role\[\]\)$a$,
      $a$public.comunicados_pode_gerir(\1)$a$, 'g');
    if v_novo = v_def then raise exception 'âncora da guarda em %', f; end if;
    v_novo := replace(v_novo, 'Só o proprietário e o administrador', 'Só o proprietário, o administrador e quem envia comunicados');
    execute v_novo;
  end loop;
end;
$do$;
revoke execute on function public.comunicado_registrar_emails from public, anon;
revoke execute on function public.comunicado_salvar from public, anon;
revoke execute on function public.comunicado_enviar from public, anon;
revoke execute on function public.comunicado_retirar from public, anon;
revoke execute on function public.comunicado_apagar from public, anon;
revoke execute on function public.comunicados_painel from public, anon;

-- a leitura de quem gere: todos os comunicados e todos os destinatários
drop policy if exists comunicados_leitura on public.comunicados;
create policy comunicados_leitura on public.comunicados
  for select to authenticated
  using (public.comunicados_pode_gerir(tenant_id)
         or (status = 'enviado' and exists (
               select 1 from public.comunicado_destinatarios d
                where d.comunicado_id = comunicados.id and d.user_id = (select auth.uid()))));

drop policy if exists comunicado_destinatarios_leitura on public.comunicado_destinatarios;
create policy comunicado_destinatarios_leitura on public.comunicado_destinatarios
  for select to authenticated
  using (user_id = (select auth.uid()) or public.comunicados_pode_gerir(tenant_id));

notify pgrst, 'reload schema';
