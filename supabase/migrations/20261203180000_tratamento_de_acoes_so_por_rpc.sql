-- Tratamento de ações: escrita só pelas RPCs (achado de 03/12/2026).
--
-- As quatro tabelas do tratamento (partes, responsáveis, histórico e pedidos)
-- tinham policy `ALL` e o grant padrão do Supabase (`anon` e `authenticated`
-- com INSERT, UPDATE, DELETE e TRUNCATE). Como a chave pública está no
-- navegador, qualquer funcionário logado podia, chamando o PostgREST direto:
-- apagar ou forjar comentários e aprovações no histórico, mudar status e prazo
-- de uma parte, se incluir como responsável ou aprovar um pedido. Tudo isso
-- passando por fora das RPCs que têm a guarda (`demanda_comentar`,
-- `demanda_set_status`, `demanda_decide`, `demanda_reassign`, ...).
--
-- O app não escreve nessas tabelas: toda escrita passa por função
-- `SECURITY DEFINER` de `postgres` (dono das tabelas, RLS não forçada), que não
-- depende do grant nem da policy. São elas: create_action, update_action,
-- import_action, register_meeting_occurrence, add_demanda_comment_import,
-- demanda_comment, demanda_comentar, demanda_set_status, demanda_request,
-- demanda_decide, demanda_reopen, demanda_cancel, demanda_reassign,
-- demanda_assignee_submit, demanda_assignee_decide, demanda_assignee_reopen e
-- demanda_close_if_all_done. Os gatilhos que encostam nelas
-- (avisos_captura_acao, seg_relato_fecha_com_acao) também são SECURITY DEFINER.
--
-- A exclusão de ação pelo app (`.from("actions").delete()`, só Proprietário)
-- continua: a cascata das chaves estrangeiras roda como dono da tabela filha,
-- sem precisar de DELETE de quem apagou.
--
-- Leitura: todas as quatro passam a seguir a regra da ação ("vejo a parte se
-- vejo a ação dela", a de `can_view_action`). Antes, histórico e pedidos
-- liberavam a empresa inteira, inclusive de ação de reunião privada.
--
-- Partes e responsáveis mantêm a forma que já tinham (conjunto visível,
-- 20260804003900). Histórico e pedidos usam a mesma regra escrita pelo avesso:
-- "da minha empresa, menos as partes que não vejo". As que não vejo são só as
-- de ação de reunião privada fora do meu alcance, um conjunto pequeno (hoje,
-- vazio), enquanto o conjunto visível tem ~21 mil partes e custava ~130 ms a
-- cada leitura do histórico. Medido em transação desfeita:
--   - histórico de uma parte: 0,4 ms hoje, 6 ms assim, 130 ms pelo conjunto
--     visível; com uma reunião de 3.058 ações tornada privada, 27 ms;
--   - mesma impressão digital (contagem + md5 dos ids) que a regra de
--     `my_visible_demanda_ids()` para responsável, solicitante, gestor,
--     Proprietário, colega comum, participante da reunião privada e
--     responsável fora da lista dela.
-- A equivalência depende do `tenant_id` do evento/pedido ser o da parte, que as
-- RPCs copiam da própria parte (0 divergências em 03/12/2026).

-- Não enfileirar o app atrás da migração: se alguma consulta longa segura a tabela,
-- desiste em 3 s em vez de travar todas as leituras que chegarem depois.
set local lock_timeout = '3s';

-- 1. Partes que eu não vejo ------------------------------------------------------
--
-- A negação exata de `my_visible_action_ids()` dentro das minhas empresas:
-- ação de reunião que não vejo, em que não sou solicitante, criador, cópia nem
-- responsável. Parte da reunião (poucas) para chegar às ações pelo índice.
--
-- Ficam executáveis por `authenticated` porque a policy roda como quem lê. A
-- guarda é o próprio corpo: só devolve ids das empresas de quem chama
-- (`my_tenant_ids()`), e só ids.

create or replace function public.my_hidden_action_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $function$
  select a.id
    from public.actions a
   where a.meeting_series_id in (
           select s.id from public.meeting_series s
            where s.id not in (select public.my_visible_series_ids()))
     and a.tenant_id in (select public.my_tenant_ids())
     and a.requester_id is distinct from (select auth.uid())
     and a.created_by is distinct from (select auth.uid())
     and a.id not in (select public.my_cc_action_ids())
     and a.id not in (select public.my_assigned_action_ids());
$function$;

create or replace function public.my_hidden_demanda_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $function$
  select d.id from public.action_demandas d
   where d.action_id in (select public.my_hidden_action_ids());
$function$;

revoke execute on function public.my_hidden_action_ids() from public, anon;
revoke execute on function public.my_hidden_demanda_ids() from public, anon;
grant execute on function public.my_hidden_action_ids() to authenticated;
grant execute on function public.my_hidden_demanda_ids() to authenticated;

-- 2. Só leitura, pela regra da ação ------------------------------------------------

drop policy if exists "action_demandas_rw" on public.action_demandas;
create policy "action_demandas_select" on public.action_demandas
  for select to authenticated
  using (action_id in (select public.my_visible_action_ids()));

drop policy if exists "ada_rw" on public.action_demanda_assignees;
create policy "ada_select" on public.action_demanda_assignees
  for select to authenticated
  using (demanda_id in (select public.my_visible_demanda_ids()));

drop policy if exists "demanda_events_rw" on public.demanda_events;
create policy "demanda_events_select" on public.demanda_events
  for select to authenticated
  using (tenant_id in (select public.my_tenant_ids())
         and demanda_id not in (select public.my_hidden_demanda_ids()));

drop policy if exists "demanda_requests_rw" on public.demanda_requests;
create policy "demanda_requests_select" on public.demanda_requests
  for select to authenticated
  using (tenant_id in (select public.my_tenant_ids())
         and demanda_id not in (select public.my_hidden_demanda_ids()));

-- 3. Privilégio: a chave pública não escreve -----------------------------------------
--
-- Sem isto, uma policy de escrita criada por engano no futuro reabriria tudo.
-- `anon` não lê nada daqui (o app exige login).

revoke all on table
  public.action_demandas,
  public.action_demanda_assignees,
  public.demanda_events,
  public.demanda_requests
  from public, anon;

revoke insert, update, delete, truncate, references, trigger on table
  public.action_demandas,
  public.action_demanda_assignees,
  public.demanda_events,
  public.demanda_requests
  from authenticated;

grant select on table
  public.action_demandas,
  public.action_demanda_assignees,
  public.demanda_events,
  public.demanda_requests
  to authenticated;
