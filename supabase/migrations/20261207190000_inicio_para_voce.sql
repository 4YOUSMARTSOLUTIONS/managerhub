-- Início (LUIZ, 07/12/2026): o quadro "Para você" da lateral. Conta o que
-- espera a pessoa, sem trazer as listas (um gestor pode ter centenas de partes
-- de ações, e um .in() com isso estoura a URL).
--
-- SECURITY INVOKER: conta só o que a RLS já deixa a pessoa ler, e só as linhas
-- dela (auth.uid()). Ação "atrasada" segue a tela de Ações: a parte da pessoa
-- não foi enviada nem concluída, a demanda segue aberta e o prazo passou.

create or replace function public.inicio_para_voce(p_tenant uuid)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  partes as (
    select d.due_date
      from public.action_demanda_assignees a
      join public.action_demandas d on d.id = a.demanda_id
     where a.user_id = auth.uid()
       and d.tenant_id = p_tenant
       and a.completed_at is null
       and a.done_requested_at is null
       and d.status in ('open', 'in_progress', 'blocked')
  )
  select jsonb_build_object(
    'acoesAtrasadas', (select count(*) from partes, hoje where partes.due_date < hoje.d),
    'acoesNoPrazo', (select count(*) from partes, hoje where partes.due_date is null or partes.due_date >= hoje.d),
    'comunicadosNaoVistos', (
      select count(*)
        from public.comunicado_destinatarios cd
        join public.comunicados c on c.id = cd.comunicado_id
       where cd.user_id = auth.uid() and cd.tenant_id = p_tenant
         and cd.visto_em is null and c.status = 'enviado'
    )
  );
$$;

revoke execute on function public.inicio_para_voce(uuid) from public, anon;
grant execute on function public.inicio_para_voce(uuid) to authenticated;
