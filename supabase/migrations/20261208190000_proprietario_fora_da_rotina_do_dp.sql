-- O proprietário sai dos avisos de rotina do Departamento Pessoal.
--
-- Pedido do LUIZ (08/12/2026): em 30 dias, 449 avisos no sininho dele, ~360
-- deles da rotina do DP (escolha do 13º, férias aguardando efetivação,
-- absenteísmo aguardando aprovação...), que chegavam porque o proprietário
-- entrava junto com o DP (owner + admin + marca DP). Quem age é o DP, que
-- continua recebendo.
--
-- Por que aqui e não em cada função: os seis tipos abaixo só têm um público,
-- o DP, e saem de dez funções diferentes (férias, absenteísmo, punição,
-- recuperação de senha). Filtrar na entrega cobre todas e as que vierem.
--
-- Regras:
--   * só estes tipos; o resto (INSS acima de 15 dias, prazo de concessão de
--     férias, férias de quem não tem gestor, denúncia no Feed...) não muda;
--   * proprietário com a marca DP continua recebendo: ali ele É o DP;
--   * empresa sem ninguém ativo com a marca DP (nem admin): o proprietário
--     volta a receber, para o aviso não se perder.

create or replace function public.notify_users_sistema(
  p_tenant uuid, p_users uuid[], p_type text, p_title text, p_body text
)
returns void
language sql
security definer
set search_path to 'public'
as $$
  insert into public.notifications (tenant_id, user_id, type, title, body)
  select distinct p_tenant, u, p_type, p_title, p_body
  from unnest(p_users) u
  where u is not null
    -- destinatário existe mesmo dentro da empresa
    and exists (
      select 1 from public.memberships m
       where m.user_id = u and m.tenant_id = p_tenant)
    -- rotina do DP: o proprietário fica de fora quando há DP para receber
    and not (
      p_type = any (array[
        'ferias_decimo_escolha',
        'ferias_aguardando_efetivacao',
        'absenteismo_pendente',
        'absenteismo_faltas_sem_termino',
        'punicao_pendente',
        'senha_sem_email'])
      and exists (
        select 1 from public.memberships m
         where m.user_id = u and m.tenant_id = p_tenant
           and m.role = 'owner' and not m.is_hr)
      and exists (
        select 1 from public.memberships m
         where m.tenant_id = p_tenant and m.is_active
           and (m.is_hr or m.role = 'admin'))
    );
$$;

revoke execute on function public.notify_users_sistema(uuid, uuid[], text, text, text)
  from public, anon, authenticated;
