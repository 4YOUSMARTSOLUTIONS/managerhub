-- Ações e cópias: escrita só pelas RPCs (achado de 03/12/2026, junto com
-- 20261203180000_tratamento_de_acoes_so_por_rpc).
--
-- `actions` e `action_cc` tinham o grant padrão do Supabase (`anon` e
-- `authenticated` com INSERT, UPDATE, DELETE e TRUNCATE). Pelo PostgREST direto:
--   - `action_cc_rw` (ALL) deixava quem vê a ação incluir ou tirar cópias de
--     qualquer ação visível, e cada inclusão disparava aviso por e-mail;
--   - `actions_insert` só conferia a empresa: qualquer membro criava ação sem
--     passar pela validação de `create_action`;
--   - `actions_update` deixava quem criou (ou owner/admin) reescrever qualquer
--     coluna, inclusive reunião, solicitante e quem criou, sem a regra de
--     `update_action` (ação finalizada não se edita).
--
-- O app não escreve nelas direto: criar, editar e copiar passam por
-- create_action, update_action, import_action, register_meeting_occurrence,
-- demanda_decide e demanda_set_problem, todas SECURITY DEFINER de `postgres`.
-- A única escrita direta é a exclusão da ação (`.from("actions").delete()`, em
-- src/lib/actions/actions.ts), que continua com a policy `actions_delete`
-- (só Proprietário). As chaves estrangeiras que apontam para `actions`
-- (cascata e "set null") rodam como dono da tabela e não dependem do grant.

-- Não enfileirar o app atrás da migração: se alguma consulta longa segura a tabela,
-- desiste em 3 s em vez de travar todas as leituras que chegarem depois.
set local lock_timeout = '3s';

-- 1. Cópias: só leitura, mesma regra de hoje ----------------------------------------
--
-- "Vejo a cópia se vejo a ação": em vez de chamar `can_view_action` linha a
-- linha, o EXISTS herda a RLS de `actions` (`actions_select`, a mesma regra na
-- forma de conjunto; as duas contam o super admin como membro). Ler as cópias
-- de 300 ações caía em 88 ms. Sem recursão: `actions_select` lê `action_cc`
-- por `my_cc_action_ids()`, que é SECURITY DEFINER.

drop policy if exists "action_cc_rw" on public.action_cc;
create policy "action_cc_select" on public.action_cc
  for select to authenticated
  using (exists (select 1 from public.actions a where a.id = action_cc.action_id));

revoke all on table public.action_cc from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.action_cc from authenticated;
grant select on table public.action_cc to authenticated;

-- 2. Ações: lê como hoje, exclui só o Proprietário, cria e edita pelas RPCs ----------

drop policy if exists "actions_insert" on public.actions;
drop policy if exists "actions_update" on public.actions;

revoke all on table public.actions from public, anon;
revoke insert, update, truncate, references, trigger on table public.actions from authenticated;
grant select, delete on table public.actions to authenticated;
