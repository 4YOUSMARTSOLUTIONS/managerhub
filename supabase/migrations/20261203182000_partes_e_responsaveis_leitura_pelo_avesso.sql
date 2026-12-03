-- Partes e responsáveis: a mesma regra de leitura, mais barata (03/12/2026).
--
-- Depende de 20261203180000_tratamento_de_acoes_so_por_rpc, que criou
-- `my_hidden_action_ids()` (as ações que a pessoa NÃO vê: de reunião privada
-- fora do alcance dela) e já usa a regra pelo avesso no histórico e nos pedidos.
--
-- As policies de partes e responsáveis calculavam o conjunto inteiro de ações e
-- partes visíveis (~21 mil) a cada consulta: 43 ms para ler uma parte pelo id
-- e 138 ms para ler os responsáveis de uma parte. Isso pesa no histórico, no
-- acompanhamento de reunião, na exportação e nas telas de Segurança.
--
-- A regra não muda ("vejo a parte se vejo a ação dela"; "vejo o responsável se
-- vejo a parte"). Partes: "da minha empresa, menos as de ação que não vejo",
-- o que depende do `tenant_id` da parte ser o da ação (create_action,
-- import_action, update_action e register_meeting_occurrence copiam da ação;
-- 0 divergências em 03/12/2026). Responsáveis: herdam a leitura da parte, pela
-- RLS de `action_demandas` dentro do EXISTS.

-- Não enfileirar o app atrás da migração: se alguma consulta longa segura a tabela,
-- desiste em 3 s em vez de travar todas as leituras que chegarem depois.
set local lock_timeout = '3s';

drop policy if exists "action_demandas_select" on public.action_demandas;
create policy "action_demandas_select" on public.action_demandas
  for select to authenticated
  using (tenant_id in (select public.my_tenant_ids())
         and action_id not in (select public.my_hidden_action_ids()));

drop policy if exists "ada_select" on public.action_demanda_assignees;
create policy "ada_select" on public.action_demanda_assignees
  for select to authenticated
  using (exists (select 1 from public.action_demandas d
                  where d.id = action_demanda_assignees.demanda_id));
