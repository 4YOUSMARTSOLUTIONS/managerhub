-- E-mails de acompanhamento das ações e dos chamados (LUIZ, 30/11/2026).
--
-- Decisões dele: ação avisa só os envolvidos (solicitante, responsáveis da
-- parte e quem está em cópia, esta só nos marcos); chamado avisa quem abriu e o
-- responsável (sem responsável, os gestores do setor). Nunca quem fez a mudança.
-- O que acontece no mesmo item em 5 minutos sai num e-mail só. Toda segunda às
-- 8h, um resumo por pessoa. O e-mail do chamado não leva descrição nem texto de
-- comentário (conversa de chamado já teve senha escrita).
--
-- Como funciona:
--   1. gatilhos anotam o que mudou em `avisos_mudancas`, dentro da transação;
--   2. no COMMIT, um gatilho adiado junta as anotações do item e monta UM aviso
--      por pessoa: uma linha no sino e uma na fila `avisos_email`. Assim um
--      salvamento com três mudanças é um aviso, e qualquer caminho (tela, RPC,
--      ação criada na reunião) avisa igual. Erro aqui nunca derruba o salvamento;
--   3. a cada 2 minutos o banco chama /api/avisos-email, que pega os grupos com
--      5 minutos ou mais, envia e conclui (até 5 tentativas, sem duplicar).
--
-- TUDO NASCE DESLIGADO: nada acontece enquanto a empresa não estiver ativa em
-- `avisos_config` (função `avisos_ligar`, sem acesso pela API). Ligada, o
-- `notify_users` deixa de gravar os avisos de ação e de chamado, que passam a
-- sair daqui: um lugar só decide quem é avisado, no sino e no e-mail.
--
-- Importação não avisa: as três funções de importação ligam `app.avisos_silencio`.
-- Correção em massa por SQL deve fazer o mesmo:
--   select set_config('app.avisos_silencio', '1', true);

-- ===========================================================================
-- Tabelas (internas: nenhuma é alcançada pela API)
-- ===========================================================================
create table if not exists public.avisos_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  ativo boolean not null default false,
  -- prazos que venceram antes disto não viram aviso
  ativo_desde timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.avisos_config enable row level security;
revoke all on table public.avisos_config from public, anon, authenticated;

create table if not exists public.avisos_mudancas (
  id bigint generated always as identity primary key,
  tx xid8 not null default pg_current_xact_id(),
  tenant_id uuid not null,
  tipo text not null check (tipo in ('acao', 'chamado')),
  -- a parte da ação (action_demandas) ou o chamado
  item_id uuid not null,
  evento text not null,
  ator uuid,
  dados jsonb not null default '{}'::jsonb,
  em timestamptz not null default clock_timestamp()
);
comment on table public.avisos_mudancas is
  'Anotações da transação em curso; o gatilho adiado as transforma em avisos e apaga. Vazia fora de uma transação.';
create index if not exists avisos_mudancas_item_idx on public.avisos_mudancas (tx, tipo, item_id);
alter table public.avisos_mudancas enable row level security;
revoke all on table public.avisos_mudancas from public, anon, authenticated;

create table if not exists public.avisos_email (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tipo text not null check (tipo in ('acao', 'chamado', 'resumo')),
  -- sem FK: o registro do envio sobrevive à exclusão do item
  item_id uuid,
  papel text not null,
  linhas jsonb not null default '[]'::jsonb,
  -- só no resumo semanal
  dados jsonb,
  -- aviso que só pode sair uma vez (prazo, lembrete, resumo)
  chave text,
  criado_em timestamptz not null default clock_timestamp(),
  situacao text not null default 'pendente'
    check (situacao in ('pendente', 'enviando', 'enviado', 'falhou', 'descartado')),
  -- as linhas do mesmo e-mail; também é a chave que impede o envio em dobro
  lote uuid,
  tentativas int not null default 0,
  iniciado_em timestamptz,
  proxima_em timestamptz,
  enviado_em timestamptz,
  para text,
  assunto text,
  erro text
);
comment on table public.avisos_email is
  'Fila e registro dos e-mails de ações e chamados. Linhas do mesmo usuário e item viram um e-mail (lote).';
create unique index if not exists avisos_email_chave_uk on public.avisos_email (chave) where chave is not null;
create index if not exists avisos_email_fila_idx on public.avisos_email (situacao, criado_em)
  where situacao in ('pendente', 'enviando');
create index if not exists avisos_email_lote_idx on public.avisos_email (lote) where lote is not null;
create index if not exists avisos_email_pessoa_idx on public.avisos_email (user_id, criado_em desc);
create index if not exists avisos_email_item_idx on public.avisos_email (item_id) where item_id is not null;
create index if not exists avisos_email_tenant_idx on public.avisos_email (tenant_id);
alter table public.avisos_email enable row level security;
revoke all on table public.avisos_email from public, anon, authenticated;

-- ===========================================================================
-- Chave geral
-- ===========================================================================
create or replace function public.avisos_ativos(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select c.ativo from public.avisos_config c where c.tenant_id = p_tenant), false);
$$;
revoke execute on function public.avisos_ativos(uuid) from public, anon, authenticated;

-- liga ou desliga a empresa. Ao desligar, o que estava na fila não sai depois.
create or replace function public.avisos_ligar(p_tenant uuid, p_ativo boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.avisos_config (tenant_id, ativo, ativo_desde, updated_at)
  values (p_tenant, p_ativo, case when p_ativo then now() end, now())
  on conflict (tenant_id) do update
    set ativo = excluded.ativo,
        ativo_desde = case when excluded.ativo and not avisos_config.ativo then now()
                           else avisos_config.ativo_desde end,
        updated_at = now();
  if not p_ativo then
    update public.avisos_email
       set situacao = 'descartado', erro = 'avisos desligados'
     where tenant_id = p_tenant and situacao = 'pendente';
  end if;
end $$;
revoke execute on function public.avisos_ligar(uuid, boolean) from public, anon, authenticated;

-- ===========================================================================
-- 1. Captura
-- ===========================================================================
create or replace function public.avisos_captura_acao()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_tenant uuid;
  v_dem uuid;
  v_user uuid;
begin
  if coalesce(current_setting('app.avisos_silencio', true), '') = '1' then
    return null;
  end if;

  if tg_table_name = 'demanda_events' then
    if public.avisos_ativos(new.tenant_id) and not coalesce((new.meta ->> 'imported')::boolean, false) then
      insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
      values (new.tenant_id, 'acao', new.demanda_id, 'ev_' || new.type, auth.uid(),
              jsonb_build_object('texto', new.body, 'meta', coalesce(new.meta, '{}'::jsonb)));
    end if;

  elsif tg_table_name = 'action_demanda_assignees' then
    if tg_op = 'DELETE' then
      v_dem := old.demanda_id; v_user := old.user_id;
    else
      v_dem := new.demanda_id; v_user := new.user_id;
    end if;
    -- parte ou ação excluída: a linha some em cascata e não há o que avisar
    select d.tenant_id into v_tenant from public.action_demandas d where d.id = v_dem;
    if v_tenant is not null and public.avisos_ativos(v_tenant) then
      insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
      values (v_tenant, 'acao', v_dem, case when tg_op = 'DELETE' then 'resp_menos' else 'resp_mais' end,
              auth.uid(), jsonb_build_object('u', v_user));
    end if;

  elsif tg_table_name = 'action_cc' then
    select a.tenant_id into v_tenant from public.actions a where a.id = new.action_id;
    if v_tenant is not null and public.avisos_ativos(v_tenant) then
      insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
      select v_tenant, 'acao', d.id, 'copia_mais', auth.uid(), jsonb_build_object('u', new.user_id)
        from public.action_demandas d
       where d.action_id = new.action_id and d.status not in ('done', 'cancelled');
    end if;

  elsif tg_table_name = 'action_demandas' then
    if public.avisos_ativos(new.tenant_id) then
      if new.status is distinct from old.status and new.status = 'done' then
        insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator)
        values (new.tenant_id, 'acao', new.id, 'feita', auth.uid());
      end if;
      if new.due_date is distinct from old.due_date then
        insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
        values (new.tenant_id, 'acao', new.id, 'campo', auth.uid(),
                jsonb_build_object('campo', 'prazo', 'de', old.due_date, 'para', new.due_date));
      end if;
      if new.description is distinct from old.description then
        insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
        values (new.tenant_id, 'acao', new.id, 'campo', auth.uid(),
                jsonb_build_object('campo', 'descricao', 'de', old.description, 'para', new.description));
      end if;
    end if;

  elsif tg_table_name = 'actions' then
    if public.avisos_ativos(new.tenant_id) then
      insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
      select new.tenant_id, 'acao', d.id, 'campo', auth.uid(), c.dados
        from public.action_demandas d
        cross join lateral (
          select jsonb_build_object('campo', 'prioridade', 'de', old.priority, 'para', new.priority) as dados
           where new.priority is distinct from old.priority
          union all
          select jsonb_build_object('campo', 'contexto', 'de', old.problem_statement, 'para', new.problem_statement)
           where new.problem_statement is distinct from old.problem_statement
          union all
          select jsonb_build_object('campo', 'solicitante',
                   'de', (select p.full_name from public.profiles p where p.id = old.requester_id),
                   'para', (select p.full_name from public.profiles p where p.id = new.requester_id))
           where new.requester_id is distinct from old.requester_id
        ) c
       where d.action_id = new.id and d.status not in ('done', 'cancelled');
    end if;
  end if;
  return null;
exception when others then
  -- o aviso nunca pode impedir o salvamento
  raise warning 'avisos_captura_acao (%): %', tg_table_name, sqlerrm;
  return null;
end $$;
revoke execute on function public.avisos_captura_acao() from public, anon, authenticated;

create or replace function public.avisos_captura_chamado()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_tenant uuid;
begin
  if coalesce(current_setting('app.avisos_silencio', true), '') = '1' then
    return null;
  end if;

  if tg_table_name = 'ticket_comments' then
    select t.tenant_id into v_tenant from public.tickets t where t.id = new.ticket_id;
    if v_tenant is not null and public.avisos_ativos(v_tenant) then
      insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
      values (v_tenant, 'chamado', new.ticket_id, 'comentario', coalesce(auth.uid(), new.author_id),
              jsonb_build_object('autor', new.author_id,
                -- o texto só segue quando é o motivo da recusa do de acordo
                'motivo', case when new.body like 'Reabertura (recusou a conclusão): %'
                               then substr(new.body, length('Reabertura (recusou a conclusão): ') + 1) end));
    end if;

  elsif public.avisos_ativos(new.tenant_id) then
    insert into public.avisos_mudancas (tenant_id, tipo, item_id, evento, ator, dados)
    values (new.tenant_id, 'chamado', new.id, case when tg_op = 'INSERT' then 'novo' else 'mudou' end,
            coalesce(auth.uid(), case when tg_op = 'INSERT' then new.created_by end),
            case when tg_op = 'INSERT' then '{}'::jsonb else jsonb_build_object(
              'status', old.status, 'priority', old.priority, 'category_id', old.category_id,
              'sector_id', old.sector_id, 'assignee_id', old.assignee_id, 'due_date', old.due_date,
              'approval', old.approval_requested_at) end);
  end if;
  return null;
exception when others then
  raise warning 'avisos_captura_chamado (%): %', tg_table_name, sqlerrm;
  return null;
end $$;
revoke execute on function public.avisos_captura_chamado() from public, anon, authenticated;

drop trigger if exists avisos_captura on public.demanda_events;
create trigger avisos_captura after insert on public.demanda_events
  for each row execute function public.avisos_captura_acao();

drop trigger if exists avisos_captura on public.action_demanda_assignees;
create trigger avisos_captura after insert or delete on public.action_demanda_assignees
  for each row execute function public.avisos_captura_acao();

drop trigger if exists avisos_captura on public.action_cc;
create trigger avisos_captura after insert on public.action_cc
  for each row execute function public.avisos_captura_acao();

drop trigger if exists avisos_captura on public.action_demandas;
create trigger avisos_captura after update of status, due_date, description on public.action_demandas
  for each row when (old.status is distinct from new.status or old.due_date is distinct from new.due_date
                     or old.description is distinct from new.description)
  execute function public.avisos_captura_acao();

drop trigger if exists avisos_captura on public.actions;
create trigger avisos_captura after update of priority, problem_statement, requester_id on public.actions
  for each row when (old.priority is distinct from new.priority
                     or old.problem_statement is distinct from new.problem_statement
                     or old.requester_id is distinct from new.requester_id)
  execute function public.avisos_captura_acao();

drop trigger if exists avisos_captura_novo on public.tickets;
create trigger avisos_captura_novo after insert on public.tickets
  for each row execute function public.avisos_captura_chamado();

drop trigger if exists avisos_captura on public.tickets;
create trigger avisos_captura
  after update of status, priority, category_id, sector_id, assignee_id, due_date, approval_requested_at on public.tickets
  for each row when (old.status is distinct from new.status or old.priority is distinct from new.priority
                     or old.category_id is distinct from new.category_id or old.sector_id is distinct from new.sector_id
                     or old.assignee_id is distinct from new.assignee_id or old.due_date is distinct from new.due_date
                     or old.approval_requested_at is distinct from new.approval_requested_at)
  execute function public.avisos_captura_chamado();

drop trigger if exists avisos_captura on public.ticket_comments;
create trigger avisos_captura after insert on public.ticket_comments
  for each row execute function public.avisos_captura_chamado();

-- ===========================================================================
-- 2. Montagem: no COMMIT, um aviso por pessoa
-- ===========================================================================

-- a mesma linha para várias pessoas, menos quem fez. `sino` nulo = só e-mail;
-- `peso` menor dá o título do aviso quando há mais de uma linha.
create or replace function public.avisos_para(
  p_users uuid[], p_fora uuid, p_linha jsonb, p_titulo text, p_sino text, p_peso int,
  p_papel text default null, p_texto text default null
)
returns jsonb
language sql
immutable
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'u', x.u, 'linha', jsonb_strip_nulls(p_linha), 'titulo', p_titulo, 'sino', p_sino,
           'peso', p_peso, 'papel', p_papel, 'texto', p_texto)), '[]'::jsonb)
    from (select distinct u from unnest(p_users) u where u is not null and u is distinct from p_fora) x;
$$;
revoke execute on function public.avisos_para(uuid[], uuid, jsonb, text, text, int, text, text) from public, anon, authenticated;

-- grava a fila do e-mail e o sino. Sem `papel` na linha (ações), ele sai da
-- relação da pessoa com a ação, na ordem responsável, solicitante, cópia, criador.
create or replace function public.avisos_entregar(
  p_tenant uuid, p_tipo text, p_item uuid, p_corpo text, p_saida jsonb,
  p_resp uuid[] default '{}', p_req uuid default null, p_cc uuid[] default '{}',
  p_criador uuid default null, p_chave text default null
)
returns int
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_id uuid;
  v_sinos jsonb := '[]'::jsonb;
  v_n int := 0;
begin
  for r in
    with x as (
      -- a pessoa com dois papéis recebe o mesmo evento uma vez só (o primeiro)
      select distinct on (t.e ->> 'u', t.e -> 'linha' ->> 'evento', t.e -> 'linha' ->> 'alvo', t.e -> 'linha' ->> 'quando')
             (t.e ->> 'u')::uuid as u, (t.e -> 'linha') - 'alvo' as linha, t.e ->> 'titulo' as titulo,
             t.e ->> 'texto' as texto, t.e ->> 'sino' as sino, (t.e ->> 'peso')::int as peso,
             t.e ->> 'papel' as papel, t.ord
        from jsonb_array_elements(p_saida) with ordinality t(e, ord)
       order by t.e ->> 'u', t.e -> 'linha' ->> 'evento', t.e -> 'linha' ->> 'alvo', t.e -> 'linha' ->> 'quando', t.ord
    )
    select x.u, jsonb_agg(x.linha order by x.ord) as linhas,
           (array_agg(x.papel order by x.peso, x.ord))[1] as papel,
           (array_agg(x.sino order by x.peso, x.ord) filter (where x.sino is not null))[1] as sino,
           (array_agg(x.titulo order by x.peso, x.ord) filter (where x.sino is not null))[1] as titulo,
           (array_agg(x.texto order by x.peso, x.ord) filter (where x.sino is not null))[1] as texto
      from x
     where exists (select 1 from public.memberships m
                    where m.tenant_id = p_tenant and m.user_id = x.u and m.is_active)
     group by x.u
  loop
    v_id := null;
    insert into public.avisos_email (tenant_id, user_id, tipo, item_id, papel, linhas, chave)
    values (p_tenant, r.u, p_tipo, p_item,
            coalesce(r.papel, case when r.u = any (p_resp) then 'responsavel'
                                   when r.u = p_req then 'solicitante'
                                   when r.u = any (p_cc) then 'copia'
                                   when r.u = p_criador then 'criador'
                                   else 'ex_responsavel' end),
            r.linhas, case when p_chave is not null then p_chave || ':' || r.u end)
    on conflict (chave) where chave is not null do nothing
    returning id into v_id;
    if v_id is null then
      continue;
    end if;
    v_n := v_n + 1;
    if r.sino is not null then
      v_sinos := v_sinos || jsonb_build_object('u', r.u, 'tipo', r.sino, 'titulo', r.titulo,
                                               'corpo', coalesce(r.texto, p_corpo));
    end if;
  end loop;

  -- um INSERT só: o aviso no celular sai numa chamada por leva
  insert into public.notifications (tenant_id, user_id, type, title, body, demanda_id, ticket_id)
  select p_tenant, (s ->> 'u')::uuid, s ->> 'tipo', s ->> 'titulo', s ->> 'corpo',
         case when p_tipo = 'acao' then p_item end, case when p_tipo = 'chamado' then p_item end
    from jsonb_array_elements(v_sinos) s;
  return v_n;
end $$;
revoke execute on function public.avisos_entregar(uuid, text, uuid, text, jsonb, uuid[], uuid, uuid[], uuid, text) from public, anon, authenticated;

create or replace function public.avisos_processar_acao(p_tx xid8, p_demanda uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  d record;
  m record;
  v_ator uuid;
  v_base jsonb;
  v_l jsonb;
  v_resp uuid[];
  v_cc uuid[];
  v_dois uuid[];
  v_todos uuid[];
  v_decide uuid;
  v_entrou uuid[];
  v_saiu uuid[];
  v_motivo text;
  v_pediu uuid;
  v_quem uuid;
  v_aprovados uuid[] := '{}';
  v_campos jsonb;
  v_s jsonb := '[]'::jsonb;
  v_nome text;
begin
  select dd.tenant_id, dd.description, dd.status::text as status, dd.due_date, dd.action_id,
         a.requester_id, a.created_by
    into d
    from public.action_demandas dd join public.actions a on a.id = dd.action_id
   where dd.id = p_demanda;
  if not found then
    return;
  end if;

  select x.ator into v_ator from public.avisos_mudancas x
   where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda order by x.id limit 1;
  v_base := jsonb_build_object('ator', (select p.full_name from public.profiles p where p.id = v_ator),
                               'quando', clock_timestamp());

  v_resp := array(select s.user_id from public.action_demanda_assignees s where s.demanda_id = p_demanda);
  v_cc := array(select c.user_id from public.action_cc c where c.action_id = d.action_id);
  v_decide := coalesce(d.requester_id, d.created_by);
  v_dois := v_resp || array[d.requester_id];
  v_todos := v_dois || v_cc;

  -- ---------- criada ----------
  if exists (select 1 from public.avisos_mudancas x
              where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda and x.evento = 'ev_created') then
    v_l := v_base || jsonb_build_object('evento', 'criada');
    v_s := public.avisos_para(v_resp, v_ator, v_l, 'Nova ação para você', 'assigned', 1)
        || public.avisos_para(array[d.requester_id], v_ator, v_l, 'Nova ação com você como solicitante', 'assigned', 2)
        || public.avisos_para(v_cc, v_ator, v_l, 'Nova ação com você em cópia', 'assigned', 3);
    perform public.avisos_entregar(d.tenant_id, 'acao', p_demanda, d.description, v_s, v_resp, d.requester_id, v_cc, d.created_by);
    return;
  end if;

  -- quem fez o pedido decidido agora (decisão sem o responsável na meta)
  select r.requested_by into v_pediu from public.demanda_requests r
   where r.demanda_id = p_demanda and r.decided_at = now() and r.decided_by = v_ator
   order by r.created_at desc limit 1;

  -- ---------- o que está na linha do tempo da ação ----------
  for m in
    select x.evento, x.dados ->> 'texto' as texto, coalesce(x.dados -> 'meta', '{}'::jsonb) as meta
      from public.avisos_mudancas x
     where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda and x.evento like 'ev\_%'
     order by x.id
  loop
    v_quem := nullif(m.meta ->> 'user', '')::uuid;
    case m.evento
      when 'ev_comment' then
        v_s := v_s || public.avisos_para(v_todos, v_ator,
          v_base || jsonb_build_object('evento', 'comentario', 'texto', m.texto), 'Novo comentário', 'comment', 5);

      when 'ev_status_changed' then
        if m.meta ->> 'from' is distinct from m.meta ->> 'to' then
          v_s := v_s || public.avisos_para(v_dois, v_ator,
            v_base || jsonb_build_object('evento', 'status', 'de', m.meta ->> 'from', 'para', m.meta ->> 'to'),
            'Status atualizado', 'status', 6);
        end if;

      when 'ev_conclusao_requested' then
        v_s := v_s || public.avisos_para(array[case when v_quem is not null then v_decide else d.created_by end], v_ator,
          v_base || jsonb_build_object('evento', 'pedido_conclusao', 'texto', m.texto), 'Pedido de conclusão', 'request', 0);

      when 'ev_prazo_requested' then
        v_s := v_s || public.avisos_para(array[v_decide], v_ator,
          v_base || jsonb_build_object('evento', 'pedido_prazo', 'de', d.due_date, 'para', m.meta ->> 'new_due_date', 'texto', m.texto),
          'Pedido de prorrogação', 'request', 0);

      when 'ev_reatribuicao_requested' then
        select string_agg(p.full_name, ', ' order by p.full_name) into v_nome
          from public.demanda_requests r
          cross join lateral unnest(r.new_assignees) n(id)
          join public.profiles p on p.id = n.id
         where r.demanda_id = p_demanda and r.type = 'reatribuicao' and r.status = 'pending';
        v_s := v_s || public.avisos_para(array[d.created_by], v_ator,
          v_base || jsonb_build_object('evento', 'pedido_reatribuicao', 'quem', v_nome, 'texto', m.texto),
          'Pedido de reatribuição', 'request', 0);

      when 'ev_conclusao_approved' then
        -- `auto`: o solicitante concluiu a própria parte; não houve pedido
        if not coalesce((m.meta ->> 'auto')::boolean, false) then
          v_quem := coalesce(v_quem, v_pediu);
          if v_quem is not null then
            -- nulo aqui faria a conta de "quem mais avisar" lá embaixo dar vazio
            v_aprovados := v_aprovados || v_quem;
          end if;
          v_s := v_s || public.avisos_para(array[v_quem], v_ator,
            v_base || jsonb_build_object('evento', 'conclusao_aprovada', 'texto', m.texto), 'Conclusão aprovada', 'decision', 1);
        end if;

      when 'ev_conclusao_rejected' then
        v_s := v_s || public.avisos_para(array[coalesce(v_quem, v_pediu)], v_ator,
          v_base || jsonb_build_object('evento', 'conclusao_reprovada', 'texto', m.texto), 'Conclusão reprovada', 'decision', 1);

      when 'ev_prazo_approved' then
        v_l := v_base || jsonb_build_object('evento', 'prazo_aprovado', 'para', m.meta ->> 'new_due_date', 'texto', m.texto);
        v_s := v_s
          || public.avisos_para(array[v_pediu], v_ator, v_l || jsonb_build_object('voce', true), 'Prorrogação aprovada', 'decision', 1)
          || public.avisos_para(v_resp, v_ator, v_l, 'Prazo da ação alterado', 'status', 4);

      when 'ev_prazo_rejected' then
        v_s := v_s || public.avisos_para(array[v_pediu], v_ator,
          v_base || jsonb_build_object('evento', 'prazo_reprovado', 'texto', m.texto), 'Prorrogação reprovada', 'decision', 1);

      when 'ev_reatribuicao_approved' then
        v_s := v_s || public.avisos_para(array[v_pediu], v_ator,
          v_base || jsonb_build_object('evento', 'reatribuicao_aprovada', 'texto', m.texto), 'Reatribuição aprovada', 'decision', 1);

      when 'ev_reatribuicao_rejected' then
        v_s := v_s || public.avisos_para(array[v_pediu], v_ator,
          v_base || jsonb_build_object('evento', 'reatribuicao_reprovada', 'texto', m.texto), 'Reatribuição reprovada', 'decision', 1);

      when 'ev_reopened' then
        v_l := v_base || jsonb_build_object('evento', 'reaberta', 'texto', m.texto);
        if v_quem is not null then
          v_s := v_s
            || public.avisos_para(array[v_quem], v_ator, v_l || jsonb_build_object('voce', true), 'Sua parte foi reaberta', 'reopened', 1)
            || public.avisos_para(v_todos, v_ator,
                 v_l || jsonb_build_object('quem', (select p.full_name from public.profiles p where p.id = v_quem)),
                 'Ação reaberta', 'reopened', 3);
        else
          v_s := v_s || public.avisos_para(v_todos, v_ator, v_l, 'Ação reaberta', 'reopened', 3);
        end if;

      when 'ev_cancelled' then
        v_s := v_s || public.avisos_para(v_todos, v_ator,
          v_base || jsonb_build_object('evento', 'cancelada', 'texto', m.texto), 'Ação cancelada', 'cancelled', 2);

      when 'ev_reassigned' then
        v_motivo := nullif(btrim(m.texto), '');

      else null;
    end case;
  end loop;

  -- ---------- responsáveis: só a diferença (quem saiu e voltou não mudou) ----------
  select array_agg(distinct (x.dados ->> 'u')::uuid) filter (where x.evento = 'resp_mais'),
         array_agg(distinct (x.dados ->> 'u')::uuid) filter (where x.evento = 'resp_menos')
    into v_entrou, v_saiu
    from public.avisos_mudancas x
   where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda and x.evento in ('resp_mais', 'resp_menos');

  foreach v_quem in array coalesce(v_entrou, '{}') loop
    continue when v_quem = any (coalesce(v_saiu, '{}')) or not (v_quem = any (v_resp));
    v_l := v_base || jsonb_build_object('evento', 'entrou', 'alvo', v_quem, 'texto', v_motivo);
    v_s := v_s
      || public.avisos_para(array[v_quem], v_ator, v_l || jsonb_build_object('voce', true), 'Você foi designado responsável', 'reassigned', 1)
      || public.avisos_para(array[d.requester_id], v_ator,
           v_l || jsonb_build_object('quem', (select p.full_name from public.profiles p where p.id = v_quem)),
           'Novo responsável na ação', 'reassigned', 7);
  end loop;

  foreach v_quem in array coalesce(v_saiu, '{}') loop
    continue when v_quem = any (coalesce(v_entrou, '{}')) or v_quem = any (v_resp);
    v_l := v_base || jsonb_build_object('evento', 'saiu', 'alvo', v_quem, 'texto', v_motivo);
    v_s := v_s
      -- quem pediu a troca já sabe pela aprovação
      || case when v_quem is not distinct from v_pediu then '[]'::jsonb
              else public.avisos_para(array[v_quem], v_ator, v_l || jsonb_build_object('voce', true),
                                      'Você não é mais responsável pela ação', 'reassigned', 1) end
      || public.avisos_para(array[d.requester_id], v_ator,
           v_l || jsonb_build_object('quem', (select p.full_name from public.profiles p where p.id = v_quem)),
           'Responsável retirado da ação', 'reassigned', 8);
  end loop;

  -- ---------- cópia incluída depois da criação ----------
  for m in
    select distinct (x.dados ->> 'u')::uuid as u from public.avisos_mudancas x
     where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda and x.evento = 'copia_mais'
  loop
    if m.u = any (v_cc) and not coalesce(m.u = any (v_dois), false) then
      v_s := v_s || public.avisos_para(array[m.u], v_ator,
        v_base || jsonb_build_object('evento', 'copia'), 'Você está em cópia em uma ação', 'assigned', 3);
    end if;
  end loop;

  -- ---------- edição ----------
  select jsonb_agg(x.dados order by x.id) into v_campos
    from public.avisos_mudancas x
   where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda and x.evento = 'campo'
     -- o novo prazo de uma prorrogação já está na linha da aprovação
     and not (x.dados ->> 'campo' = 'prazo' and exists (
       select 1 from public.avisos_mudancas y
        where y.tx = p_tx and y.tipo = 'acao' and y.item_id = p_demanda and y.evento = 'ev_prazo_approved'));
  if v_campos is not null then
    v_s := v_s || public.avisos_para(v_dois, v_ator,
      v_base || jsonb_build_object('evento', 'editada', 'campos', v_campos), 'Ação editada', 'status', 5);
  end if;

  -- ---------- encerrada como concluída ----------
  if d.status = 'done' and exists (select 1 from public.avisos_mudancas x
       where x.tx = p_tx and x.tipo = 'acao' and x.item_id = p_demanda and x.evento = 'feita') then
    v_s := v_s || public.avisos_para(
      -- quem teve a conclusão aprovada agora já recebe essa notícia
      array(select t from unnest(v_todos) t where t is not null and not (t = any (v_aprovados))), v_ator,
      v_base || jsonb_build_object('evento', 'concluida'), 'Ação concluída', 'completed', 4);
  end if;

  if jsonb_array_length(v_s) > 0 then
    perform public.avisos_entregar(d.tenant_id, 'acao', p_demanda, d.description, v_s, v_resp, d.requester_id, v_cc, d.created_by);
  end if;
end $$;
revoke execute on function public.avisos_processar_acao(xid8, uuid) from public, anon, authenticated;

-- gestores de chamados do setor, ativos
create or replace function public.avisos_gestores_do_setor(p_tenant uuid, p_setor uuid)
returns uuid[]
language sql
stable
security definer
set search_path to 'public'
as $$
  select array(
    select s.user_id from public.ticket_manager_sectors s
      join public.memberships m on m.tenant_id = s.tenant_id and m.user_id = s.user_id
     where s.tenant_id = p_tenant and s.sector_id = p_setor and m.is_active and m.is_ticket_manager);
$$;
revoke execute on function public.avisos_gestores_do_setor(uuid, uuid) from public, anon, authenticated;

create or replace function public.avisos_processar_chamado(p_tx xid8, p_ticket uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  t record;
  o jsonb;
  m record;
  v_ator uuid;
  v_base jsonb;
  v_l jsonb;
  v_num text;
  v_gestores uuid[];
  v_atend uuid[];
  v_papel text;
  v_old_resp uuid;
  v_decidido boolean := false;
  v_motivo text;
  v_campos jsonb;
  v_s jsonb := '[]'::jsonb;
begin
  select k.* into t from public.tickets k where k.id = p_ticket;
  if not found then
    return;
  end if;

  select x.ator into v_ator from public.avisos_mudancas x
   where x.tx = p_tx and x.tipo = 'chamado' and x.item_id = p_ticket order by x.id limit 1;
  v_base := jsonb_build_object('ator', (select p.full_name from public.profiles p where p.id = v_ator),
                               'quando', clock_timestamp());
  v_num := '#' || ltrim(coalesce(t.code::text, ''), '#');
  v_gestores := public.avisos_gestores_do_setor(t.tenant_id, t.sector_id);
  v_atend := case when t.assignee_id is not null then array[t.assignee_id] else v_gestores end;
  v_papel := case when t.assignee_id is not null then 'responsavel' else 'gestor_setor' end;

  -- ---------- aberto ----------
  if exists (select 1 from public.avisos_mudancas x
              where x.tx = p_tx and x.tipo = 'chamado' and x.item_id = p_ticket and x.evento = 'novo') then
    v_s := public.avisos_para(v_atend, v_ator, v_base || jsonb_build_object('evento', 'aberto'),
             'Novo chamado ' || v_num, 'ticket', 2, v_papel)
        -- a confirmação vai para quem abriu, mesmo sendo quem fez; só por e-mail
        || public.avisos_para(array[t.requester_id], null,
             jsonb_build_object('evento', 'confirmacao', 'quando', clock_timestamp()), null, null, 9, 'solicitante');
    perform public.avisos_entregar(t.tenant_id, 'chamado', p_ticket, t.title, v_s);
    return;
  end if;

  -- ---------- mudanças: do primeiro "antes" da transação ao que ficou ----------
  select x.dados into o from public.avisos_mudancas x
   where x.tx = p_tx and x.tipo = 'chamado' and x.item_id = p_ticket and x.evento = 'mudou' order by x.id limit 1;

  if o is not null then
    if o ->> 'approval' is null and t.approval_requested_at is not null then
      v_s := v_s || public.avisos_para(array[t.requester_id], v_ator,
        v_base || jsonb_build_object('evento', 'aguardando_acordo'),
        'Chamado ' || v_num || ' aguardando seu de acordo', 'ticket', 0, 'solicitante',
        'O atendimento de "' || t.title || '" foi concluído. Confirme se está de acordo para encerrar o chamado.');
    elsif o ->> 'approval' is not null and t.approval_requested_at is null
          and v_ator is not distinct from t.requester_id and t.status in ('resolved', 'in_progress') then
      v_decidido := true;
      if t.status = 'resolved' then
        v_s := v_s || public.avisos_para(v_atend, v_ator, v_base || jsonb_build_object('evento', 'acordo_dado'),
          'Chamado ' || v_num || ' encerrado', 'ticket', 1, v_papel,
          'O solicitante deu o de acordo e o chamado "' || t.title || '" foi encerrado.');
      else
        select x.dados ->> 'motivo' into v_motivo from public.avisos_mudancas x
         where x.tx = p_tx and x.tipo = 'chamado' and x.item_id = p_ticket and x.evento = 'comentario'
           and x.dados ->> 'motivo' is not null limit 1;
        v_s := v_s || public.avisos_para(v_atend, v_ator,
          v_base || jsonb_build_object('evento', 'acordo_recusado', 'texto', v_motivo),
          'Chamado ' || v_num || ' reaberto', 'ticket', 1, v_papel,
          'O solicitante recusou a conclusão de "' || t.title || '"; o chamado voltou para atendimento.');
      end if;
    end if;

    if not v_decidido and o ->> 'status' is distinct from t.status::text then
      v_l := v_base || jsonb_build_object('evento', 'status', 'de', o ->> 'status', 'para', t.status);
      v_s := v_s
        || public.avisos_para(array[t.requester_id], v_ator, v_l, 'Chamado ' || v_num || ': status atualizado', 'ticket', 6, 'solicitante')
        || public.avisos_para(array[t.assignee_id], v_ator, v_l, 'Chamado ' || v_num || ': status atualizado', 'ticket', 6, 'responsavel');
    end if;

    v_old_resp := nullif(o ->> 'assignee_id', '')::uuid;
    if v_old_resp is distinct from t.assignee_id then
      v_l := v_base || jsonb_build_object('evento', 'responsavel',
        'de', (select p.full_name from public.profiles p where p.id = v_old_resp),
        'para', (select p.full_name from public.profiles p where p.id = t.assignee_id));
      v_s := v_s
        || public.avisos_para(array[t.assignee_id], v_ator, v_l || jsonb_build_object('voce', true),
             'Chamado ' || v_num || ' com você', 'ticket', 1, 'responsavel')
        || public.avisos_para(array[v_old_resp], v_ator,
             v_l || case when t.assignee_id is null then jsonb_build_object('voce', true) else '{}'::jsonb end,
             'Chamado ' || v_num || ' não está mais com você', 'ticket', 3, 'ex_responsavel')
        || public.avisos_para(array[t.requester_id], v_ator, v_l,
             'Chamado ' || v_num || case when t.assignee_id is null then ' sem responsável' else ' tem um responsável' end,
             'ticket', 4, 'solicitante');
      if t.assignee_id is null then
        v_s := v_s || public.avisos_para(v_gestores, v_ator, v_l, 'Chamado ' || v_num || ' sem responsável', 'ticket', 2, 'gestor_setor');
      end if;
    end if;

    select jsonb_agg(c.x order by c.n) into v_campos from (
      select 1 as n, jsonb_build_object('campo', 'prioridade', 'de', o ->> 'priority', 'para', t.priority) as x
       where o ->> 'priority' is distinct from t.priority::text
      union all
      select 2, jsonb_build_object('campo', 'setor',
               'de', (select s.name from public.ticket_sectors s where s.id = nullif(o ->> 'sector_id', '')::uuid),
               'para', (select s.name from public.ticket_sectors s where s.id = t.sector_id))
       where nullif(o ->> 'sector_id', '')::uuid is distinct from t.sector_id
      union all
      select 3, jsonb_build_object('campo', 'categoria',
               'de', (select c2.name from public.ticket_categories c2 where c2.id = nullif(o ->> 'category_id', '')::uuid),
               'para', (select c2.name from public.ticket_categories c2 where c2.id = t.category_id))
       where nullif(o ->> 'category_id', '')::uuid is distinct from t.category_id
      union all
      select 4, jsonb_build_object('campo', 'prazo', 'de', o ->> 'due_date', 'para', t.due_date)
       where nullif(o ->> 'due_date', '')::timestamptz is distinct from t.due_date
    ) c;
    if v_campos is not null then
      v_l := v_base || jsonb_build_object('evento', 'classificacao', 'campos', v_campos);
      v_s := v_s
        || public.avisos_para(array[t.requester_id], v_ator, v_l, 'Chamado ' || v_num || ' atualizado', 'ticket', 7, 'solicitante')
        || public.avisos_para(array[t.assignee_id], v_ator, v_l, 'Chamado ' || v_num || ' atualizado', 'ticket', 7, 'responsavel');
      if t.assignee_id is null and nullif(o ->> 'sector_id', '')::uuid is distinct from t.sector_id then
        v_s := v_s || public.avisos_para(v_gestores, v_ator, v_l, 'Chamado ' || v_num || ' chegou ao seu setor', 'ticket', 2, 'gestor_setor');
      end if;
    end if;
  end if;

  -- ---------- comentários: avisam o outro lado, sem o texto ----------
  for m in
    select (x.dados ->> 'autor')::uuid as autor from public.avisos_mudancas x
     where x.tx = p_tx and x.tipo = 'chamado' and x.item_id = p_ticket and x.evento = 'comentario'
       and not (v_decidido and x.dados ->> 'motivo' is not null)
     order by x.id
  loop
    v_l := v_base || jsonb_build_object('evento', 'comentario');
    if m.autor is not distinct from t.requester_id then
      v_s := v_s || public.avisos_para(v_atend, v_ator, v_l, 'Novo comentário no chamado ' || v_num, 'ticket', 5, v_papel);
    else
      v_s := v_s
        || public.avisos_para(array[t.requester_id], v_ator, v_l, 'Novo comentário no chamado ' || v_num, 'ticket', 5, 'solicitante')
        || public.avisos_para(array[t.assignee_id], v_ator, v_l, 'Novo comentário no chamado ' || v_num, 'ticket', 5, 'responsavel');
    end if;
  end loop;

  if jsonb_array_length(v_s) > 0 then
    perform public.avisos_entregar(t.tenant_id, 'chamado', p_ticket, t.title, v_s);
  end if;
end $$;
revoke execute on function public.avisos_processar_chamado(xid8, uuid) from public, anon, authenticated;

-- roda no COMMIT, uma vez por item: a primeira anotação processa todas
create or replace function public.avisos_ao_confirmar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.avisos_mudancas x where x.id = new.id) then
    return null;
  end if;
  begin
    if new.tipo = 'acao' then
      perform public.avisos_processar_acao(new.tx, new.item_id);
    else
      perform public.avisos_processar_chamado(new.tx, new.item_id);
    end if;
  exception when others then
    raise warning 'avisos_ao_confirmar (% %): %', new.tipo, new.item_id, sqlerrm;
  end;
  delete from public.avisos_mudancas x where x.tx = new.tx and x.tipo = new.tipo and x.item_id = new.item_id;
  return null;
end $$;
revoke execute on function public.avisos_ao_confirmar() from public, anon, authenticated;

drop trigger if exists avisos_no_commit on public.avisos_mudancas;
create constraint trigger avisos_no_commit
  after insert on public.avisos_mudancas
  deferrable initially deferred
  for each row execute function public.avisos_ao_confirmar();

-- ===========================================================================
-- 3. Prazos, lembretes e resumo
-- ===========================================================================

-- "#1042", ou "#1042.2" quando a ação tem mais de uma parte
create or replace function public.avisos_numero_da_acao(p_demanda uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select '#' || a.code || case when x.total > 1 then '.' || x.n else '' end
    from public.action_demandas d
    join public.actions a on a.id = d.action_id
    cross join lateral (
      select count(*) as total,
             count(*) filter (where (y.created_at, y.id) <= (d.created_at, d.id)) as n
        from public.action_demandas y where y.action_id = d.action_id
    ) x
   where d.id = p_demanda;
$$;
revoke execute on function public.avisos_numero_da_acao(uuid) from public, anon, authenticated;

-- 8h de segunda a sexta: prazo das ações (3 dias antes e no dia) e o lembrete do
-- de acordo. Na sexta entra também o que cairia no fim de semana.
create or replace function public.avisos_diario()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c record;
  r record;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  -- dias que esta rodada cobre: só hoje ou, na sexta, até domingo
  v_ate date := v_hoje + case extract(isodow from v_hoje)::int when 5 then 2 else 0 end;
  v_evento text;
begin
  -- o registro do envio fica 180 dias
  delete from public.avisos_email e
   where e.situacao in ('enviado', 'falhou', 'descartado') and e.criado_em < now() - interval '180 days';

  for c in select x.tenant_id from public.avisos_config x where x.ativo loop
    for r in
      select d.id, d.description, d.due_date, array_agg(s.user_id) as quem
        from public.action_demandas d
        join public.action_demanda_assignees s on s.demanda_id = d.id
       where d.tenant_id = c.tenant_id and d.status not in ('done', 'cancelled')
         and s.done_requested_at is null and s.completed_at is null
         and (d.due_date between v_hoje and v_ate or d.due_date between v_hoje + 3 and v_ate + 3)
       group by d.id, d.description, d.due_date
    loop
      v_evento := case when r.due_date <= v_ate then 'prazo_hoje' else 'prazo_proximo' end;
      perform public.avisos_entregar(c.tenant_id, 'acao', r.id, r.description,
        public.avisos_para(r.quem, null, jsonb_build_object(
            'evento', v_evento, 'quando', clock_timestamp(), 'para', r.due_date,
            'texto', case when v_evento = 'prazo_hoje' then
              case r.due_date - v_hoje when 0 then 'hoje'
                else (array['segunda','terça','quarta','quinta','sexta','sábado','domingo'])[extract(isodow from r.due_date)::int] end end),
          case when v_evento = 'prazo_hoje'
               then 'Prazo da ação termina em ' || to_char(r.due_date, 'DD/MM')
               else 'Prazo da ação chegando: ' || to_char(r.due_date, 'DD/MM') end,
          'deadline', 0, 'responsavel'),
        p_chave => v_evento || ':' || r.id || ':' || r.due_date);
    end loop;

    -- de acordo sem resposta há 2 dias úteis: um lembrete
    for r in
      select k.id, k.title, k.code, k.requester_id, k.approval_requested_at
        from public.tickets k
       where k.tenant_id = c.tenant_id and k.approval_requested_at is not null
         and k.status not in ('resolved', 'closed', 'cancelled') and k.requester_id is not null
         and 2 <= (select count(*) from generate_series(
                     ((k.approval_requested_at at time zone 'America/Sao_Paulo')::date + 1)::timestamp,
                     v_hoje::timestamp, interval '1 day') g(dia)
                    where extract(isodow from g.dia) < 6 and not public.is_holiday(c.tenant_id, g.dia::date))
    loop
      perform public.avisos_entregar(c.tenant_id, 'chamado', r.id, r.title,
        public.avisos_para(array[r.requester_id], null, jsonb_build_object(
            'evento', 'lembrete_acordo', 'quando', clock_timestamp(), 'de', r.approval_requested_at),
          'Chamado #' || ltrim(r.code::text, '#') || ' espera o seu de acordo', 'ticket', 0, 'solicitante'),
        p_chave => 'acordo:' || r.id || ':' || extract(epoch from r.approval_requested_at)::bigint);
    end loop;
  end loop;
end $$;
revoke execute on function public.avisos_diario() from public, anon, authenticated;

-- a cada 10 minutos, de segunda a sexta das 7h às 19h: prazo do chamado chegando
-- (falta um quarto do tempo, no máximo 24 horas) e vencido. Um aviso de cada.
create or replace function public.avisos_prazos_chamados()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_agora timestamp := now() at time zone 'America/Sao_Paulo';
  v_evento text;
  v_quem uuid[];
begin
  if extract(isodow from v_agora) > 5 or extract(hour from v_agora) not between 7 and 18 then
    return;
  end if;
  for r in
    select k.id, k.tenant_id, k.title, k.code, k.assignee_id, k.sector_id, k.due_date
      from public.tickets k
      join public.avisos_config c on c.tenant_id = k.tenant_id and c.ativo
     where k.status not in ('resolved', 'closed', 'cancelled')
       and k.approval_requested_at is null and k.due_date is not null
       -- o que já estava vencido quando os avisos foram ligados não avisa
       and k.due_date >= c.ativo_desde
       and now() >= k.due_date - least(interval '24 hours', greatest(interval '0', k.due_date - k.created_at) / 4)
  loop
    v_evento := case when now() >= r.due_date then 'prazo_vencido' else 'prazo_proximo' end;
    v_quem := case when r.assignee_id is not null then array[r.assignee_id]
                   else public.avisos_gestores_do_setor(r.tenant_id, r.sector_id) end;
    perform public.avisos_entregar(r.tenant_id, 'chamado', r.id, r.title,
      public.avisos_para(v_quem, null, jsonb_build_object('evento', v_evento, 'quando', clock_timestamp(), 'para', r.due_date),
        'Chamado #' || ltrim(r.code::text, '#') || case when v_evento = 'prazo_vencido' then ': prazo vencido' else ': prazo chegando' end,
        'ticket', 0, case when r.assignee_id is not null then 'responsavel' else 'gestor_setor' end),
      p_chave => 'chamado_' || v_evento || ':' || r.id || ':' || extract(epoch from r.due_date)::bigint);
  end loop;
end $$;
revoke execute on function public.avisos_prazos_chamados() from public, anon, authenticated;

-- segunda às 8h: um e-mail por pessoa com as vencidas dela (sem a parte já
-- enviada) e as conclusões que esperam a aprovação dela
create or replace function public.avisos_resumo_semanal()
returns int
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n int;
begin
  with ativas as (
    select c.tenant_id from public.avisos_config c where c.ativo
  ), vencidas as (
    select d.tenant_id, s.user_id, d.id, d.description, d.due_date,
           row_number() over (partition by d.tenant_id, s.user_id order by d.due_date, d.id) as n,
           count(*) over (partition by d.tenant_id, s.user_id) as total
      from public.action_demandas d
      join ativas a on a.tenant_id = d.tenant_id
      join public.action_demanda_assignees s on s.demanda_id = d.id
     where d.status not in ('done', 'cancelled') and d.due_date < v_hoje
       and s.done_requested_at is null and s.completed_at is null
  ), v as (
    select x.tenant_id, x.user_id, max(x.total) as total,
           jsonb_agg(jsonb_build_object('id', x.id, 'numero', public.avisos_numero_da_acao(x.id),
             'titulo', x.description, 'prazo', x.due_date, 'dias', v_hoje - x.due_date) order by x.n) as lista
      from vencidas x where x.n <= 15 group by 1, 2
  ), paradas as (
    select d.tenant_id, coalesce(ac.requester_id, ac.created_by) as user_id, d.id, d.description,
           s.user_id as quem, s.done_requested_at as desde,
           row_number() over (partition by d.tenant_id, coalesce(ac.requester_id, ac.created_by) order by s.done_requested_at, d.id) as n,
           count(*) over (partition by d.tenant_id, coalesce(ac.requester_id, ac.created_by)) as total
      from public.action_demandas d
      join ativas a on a.tenant_id = d.tenant_id
      join public.actions ac on ac.id = d.action_id
      join public.action_demanda_assignees s on s.demanda_id = d.id
     where d.status not in ('done', 'cancelled') and s.done_requested_at is not null and s.completed_at is null
  ), p as (
    select x.tenant_id, x.user_id, max(x.total) as total,
           jsonb_agg(jsonb_build_object('id', x.id, 'numero', public.avisos_numero_da_acao(x.id), 'titulo', x.description,
             'quem', (select pr.full_name from public.profiles pr where pr.id = x.quem), 'desde', x.desde,
             'dias', v_hoje - (x.desde at time zone 'America/Sao_Paulo')::date) order by x.n) as lista
      from paradas x where x.n <= 15 group by 1, 2
  )
  insert into public.avisos_email (tenant_id, user_id, tipo, papel, dados, chave)
  select m.tenant_id, m.user_id, 'resumo', 'responsavel',
         jsonb_build_object('nome', pr.full_name,
           'vencidas', coalesce(v.lista, '[]'::jsonb), 'totalVencidas', coalesce(v.total, 0),
           'aprovacoes', coalesce(p.lista, '[]'::jsonb), 'totalAprovacoes', coalesce(p.total, 0)),
         'resumo:' || v_hoje || ':' || m.tenant_id || ':' || m.user_id
    from public.memberships m
    join ativas a on a.tenant_id = m.tenant_id
    join public.profiles pr on pr.id = m.user_id
    left join v on v.tenant_id = m.tenant_id and v.user_id = m.user_id
    left join p on p.tenant_id = m.tenant_id and p.user_id = m.user_id
   where m.is_active and (v.user_id is not null or p.user_id is not null)
  on conflict (chave) where chave is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.avisos_resumo_semanal() from public, anon, authenticated;

-- ===========================================================================
-- 4. Envio: o app pega, envia e conclui
-- ===========================================================================
create or replace function public.avisos_item(p_tipo text, p_item uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select case when p_tipo = 'acao' then (
    select jsonb_build_object(
             'id', d.id, 'numero', public.avisos_numero_da_acao(d.id), 'titulo', d.description,
             'status', d.status, 'prioridade', a.priority, 'prazo', d.due_date,
             'vencido', coalesce(d.due_date < (now() at time zone 'America/Sao_Paulo')::date, false)
                        and d.status not in ('done', 'cancelled'),
             'responsaveis', coalesce((select jsonb_agg(p.full_name order by p.full_name)
                                         from public.action_demanda_assignees s join public.profiles p on p.id = s.user_id
                                        where s.demanda_id = d.id), '[]'::jsonb),
             'solicitante', coalesce((select p.full_name from public.profiles p where p.id = a.requester_id), a.legacy_requester))
      from public.action_demandas d join public.actions a on a.id = d.action_id
     where d.id = p_item
  ) else (
    select jsonb_build_object(
             'id', k.id, 'numero', '#' || ltrim(coalesce(k.code::text, ''), '#'), 'titulo', k.title,
             'status', k.status, 'prioridade', k.priority, 'prazo', k.due_date,
             'vencido', coalesce(k.due_date < now(), false) and k.approval_requested_at is null
                        and k.status not in ('resolved', 'closed', 'cancelled'),
             'aguardandoAcordo', k.approval_requested_at is not null
                        and k.status not in ('resolved', 'closed', 'cancelled'),
             'responsaveis', coalesce((select jsonb_build_array(p.full_name) from public.profiles p where p.id = k.assignee_id), '[]'::jsonb),
             'solicitante', coalesce((select p.full_name from public.profiles p where p.id = k.requester_id), k.legacy_requester),
             'setor', (select s.name from public.ticket_sectors s where s.id = k.sector_id),
             'categoria', (select c.name from public.ticket_categories c where c.id = k.category_id))
      from public.tickets k where k.id = p_item
  ) end;
$$;
revoke execute on function public.avisos_item(text, uuid) from public, anon, authenticated;

create or replace function public.avisos_email_pegar(p_segredo text, p_max int default 40)
returns setof jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  g record;
  v_lote uuid;
  v_email text;
  v_item jsonb;
  v_erro text;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_segredo is null
     or p_segredo is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;

  -- envio que começou e não voltou em 5 minutos: tenta de novo com o MESMO lote
  update public.avisos_email e
     set situacao = case when e.tentativas >= 5 then 'falhou' else 'pendente' end,
         erro = coalesce(e.erro, 'o envio não respondeu')
   where e.situacao = 'enviando' and e.iniciado_em < now() - interval '5 minutes';

  for g in
    select e.tenant_id, e.user_id, e.tipo, e.item_id, e.lote, min(e.criado_em) as desde
      from public.avisos_email e
     where e.situacao = 'pendente' and (e.proxima_em is null or e.proxima_em <= now())
       and public.avisos_ativos(e.tenant_id)
     group by e.tenant_id, e.user_id, e.tipo, e.item_id, e.lote
    having e.lote is not null or e.tipo = 'resumo' or min(e.criado_em) <= now() - interval '5 minutes'
     order by min(e.criado_em)
     limit greatest(1, least(coalesce(p_max, 40), 100))
  loop
    v_lote := coalesce(g.lote, gen_random_uuid());
    -- duas chamadas ao mesmo tempo: a segunda espera a linha e não a acha mais pendente
    update public.avisos_email e
       set situacao = 'enviando', lote = v_lote, tentativas = e.tentativas + 1, iniciado_em = clock_timestamp()
     where e.situacao = 'pendente' and e.tenant_id = g.tenant_id and e.user_id = g.user_id and e.tipo = g.tipo
       and e.item_id is not distinct from g.item_id and e.lote is not distinct from g.lote;
    if not found then
      continue;
    end if;

    v_email := public.email_de_contato(g.user_id);
    v_item := case when g.tipo <> 'resumo' then public.avisos_item(g.tipo, g.item_id) end;
    v_erro := case
      when not exists (select 1 from public.memberships m
                        where m.tenant_id = g.tenant_id and m.user_id = g.user_id and m.is_active) then 'pessoa inativa'
      when v_email is null then 'pessoa sem e-mail'
      when g.tipo <> 'resumo' and v_item is null then 'item excluído'
    end;
    if v_erro is not null then
      update public.avisos_email e set situacao = 'descartado', erro = v_erro where e.lote = v_lote and e.situacao = 'enviando';
      continue;
    end if;

    return next jsonb_build_object(
      'lote', v_lote, 'para', v_email, 'tipo', g.tipo, 'item', v_item,
      'empresa', (select t.name from public.tenants t where t.id = g.tenant_id),
      'papel', (select e.papel from public.avisos_email e where e.lote = v_lote and e.situacao = 'enviando' order by e.criado_em desc limit 1),
      'linhas', coalesce((select jsonb_agg(x.l order by e.criado_em, x.ord)
                            from public.avisos_email e
                            cross join lateral jsonb_array_elements(e.linhas) with ordinality x(l, ord)
                           where e.lote = v_lote and e.situacao = 'enviando'), '[]'::jsonb),
      'dados', (select e.dados from public.avisos_email e where e.lote = v_lote and e.situacao = 'enviando' limit 1));
  end loop;
end $$;
revoke execute on function public.avisos_email_pegar(text, int) from public, anon, authenticated;
grant execute on function public.avisos_email_pegar(text, int) to service_role;

create or replace function public.avisos_email_concluir(
  p_segredo text, p_lote uuid, p_ok boolean, p_para text, p_assunto text, p_erro text default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_segredo is null
     or p_segredo is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  update public.avisos_email e
     set situacao = case when p_ok then 'enviado' when e.tentativas >= 5 then 'falhou' else 'pendente' end,
         enviado_em = case when p_ok then now() end,
         para = p_para, assunto = left(p_assunto, 300), erro = left(p_erro, 300),
         -- 2, 4, 8 e 16 minutos
         proxima_em = case when not p_ok then now() + make_interval(mins => (2 ^ least(e.tentativas, 4))::int) end
   where e.lote = p_lote and e.situacao = 'enviando';
end $$;
revoke execute on function public.avisos_email_concluir(text, uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.avisos_email_concluir(text, uuid, boolean, text, text, text) to service_role;

-- chama o app só quando há o que enviar
create or replace function public.avisos_email_disparar()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_segredo text;
begin
  if not exists (
    select 1 from public.avisos_email e
     where public.avisos_ativos(e.tenant_id)
       and ((e.situacao = 'pendente' and (e.proxima_em is null or e.proxima_em <= now())
             and (e.lote is not null or e.tipo = 'resumo' or e.criado_em <= now() - interval '5 minutes'))
            or (e.situacao = 'enviando' and e.iniciado_em < now() - interval '5 minutes'))
  ) then
    return;
  end if;
  select s.decrypted_secret into v_segredo from vault.decrypted_secrets s where s.name = 'push_webhook_segredo';
  if v_segredo is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://managerhub.4yousmartsolutions.com.br/api/avisos-email',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-segredo', v_segredo),
    timeout_milliseconds := 30000
  );
end $$;
revoke execute on function public.avisos_email_disparar() from public, anon, authenticated;

-- ===========================================================================
-- 5. O que já existia
-- ===========================================================================

-- com a empresa ligada, ação e chamado avisam pelo caminho novo (sino e e-mail
-- saem juntos). Os demais avisos seguem por aqui.
create or replace function public.notify_users(
  p_tenant uuid, p_users uuid[], p_type text, p_title text, p_body text, p_demanda uuid,
  p_planner_board uuid default null, p_ticket uuid default null
)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  insert into public.notifications (tenant_id, user_id, type, title, body, demanda_id, planner_board_id, ticket_id)
  select distinct p_tenant, u, p_type, p_title, p_body, p_demanda, p_planner_board, p_ticket
    from unnest(p_users) u
   where u is not null and public.is_tenant_member(p_tenant)
     and not (((p_demanda is not null and p_type in ('comment', 'status', 'request', 'decision', 'reassigned', 'reopened', 'cancelled'))
               or (p_ticket is not null and p_type = 'ticket'))
              and public.avisos_ativos(p_tenant));
$function$;
revoke execute on function public.notify_users(uuid, uuid[], text, text, text, uuid, uuid, uuid) from public, anon;

-- importação em silêncio (patch pela âncora: o corpo vivo pode ter ajustes)
do $$
declare
  v_def text;
  a text;
  x record;
begin
  for x in
    select * from (values
      ('public.import_action(jsonb)', 'Apenas o proprietário pode importar ações.', E'\nbegin\n'),
      ('public.add_demanda_comment_import(uuid,text,uuid,timestamptz,text)', 'Demanda não encontrada', E'\nbegin\n'),
      ('public.chamados_importar(uuid,jsonb,boolean)', 'Apenas o proprietário importa chamados.', E'\nbegin\n')
    ) t(fn, confere, ancora)
  loop
    v_def := replace(pg_get_functiondef(x.fn::regprocedure), E'\r\n', E'\n');
    a := x.ancora;
    if position(x.confere in v_def) = 0 or position(a in v_def) = 0 then
      raise exception '% mudou: âncora da importação silenciosa não confere', x.fn;
    end if;
    if position('app.avisos_silencio' in v_def) = 0 then
      -- só o primeiro begin: o do corpo
      v_def := overlay(v_def placing a || E'  -- importação não avisa ninguém (LUIZ, 30/11/2026)\n  perform set_config(''app.avisos_silencio'', ''1'', true);\n'
                       from position(a in v_def) for length(a));
      execute v_def;
    end if;
  end loop;
end $$;
revoke execute on function public.import_action(jsonb) from public, anon;
revoke execute on function public.add_demanda_comment_import(uuid, text, uuid, timestamptz, text) from public, anon;
revoke execute on function public.chamados_importar(uuid, jsonb, boolean) from public, anon;

-- ===========================================================================
-- 6. Agenda (horários em UTC; Brasília = UTC-3, sem horário de verão)
-- ===========================================================================
select cron.schedule('avisos-email-enviar', '*/2 * * * *', 'select public.avisos_email_disparar();');
select cron.schedule('avisos-prazos-chamados', '*/10 * * * *', 'select public.avisos_prazos_chamados();');
select cron.schedule('avisos-diario', '0 11 * * 1-5', 'select public.avisos_diario();');
select cron.schedule('avisos-resumo-semanal', '0 11 * * 1', 'select public.avisos_resumo_semanal();');

notify pgrst, 'reload schema';
