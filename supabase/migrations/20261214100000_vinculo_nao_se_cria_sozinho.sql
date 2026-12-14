-- Ninguém cria o próprio vínculo com uma empresa (14/12/2026).
--
-- `memberships_self_insert` deixava QUALQUER conta logada inserir um vínculo para
-- si mesma, em qualquer empresa e com qualquer papel, inclusive `owner`: o CHECK só
-- olhava `user_id = auth.uid()`. Com o cadastro de contas aberto, bastava criar uma
-- conta e saber o id da empresa. Nunca foi usada (auditoria conferida: todo vínculo
-- foi criado por outra pessoa).
--
-- Nada no app depende dela: a empresa nova nasce por `create_tenant_with_owner`
-- (SECURITY DEFINER), o colaborador por `admin_create_employee` e pela importação.
-- `tenants_authenticated_insert` sai junto: só aquela função cria empresa.
drop policy if exists memberships_self_insert on public.memberships;
drop policy if exists tenants_authenticated_insert on public.tenants;
