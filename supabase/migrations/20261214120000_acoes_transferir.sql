-- Ações mudam de mãos em lote (14/12/2026, pedido do LUIZ).
--
--  * No DESLIGAMENTO (ficha ou planilha), o gestor imediato assume as ações abertas do
--    colaborador, como responsável e como solicitante, e recebe UM aviso com a lista.
--    Antes elas ficavam no nome de quem saiu: ninguém era cobrado e, com o solicitante
--    desligado, ninguém conseguia aprovar a conclusão.
--  * Na TELA de Ações, administrador e proprietário transferem em lote de uma pessoa
--    para outra.
--
-- As duas usam `acoes_passar`. Só muda o que está aberto; o que já foi concluído é
-- história. Quem CADASTROU a ação (`created_by`) não muda: é registro, não papel.

-- ---------------------------------------------------------------- registro
create table if not exists public.acao_transferencias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  de_id uuid not null references public.profiles(id) on delete cascade,
  para_id uuid not null references public.profiles(id) on delete cascade,
  origem text not null check (origem in ('manual', 'desligamento', 'retorno')),
  motivo text,
  por uuid references public.profiles(id) on delete set null,
  criado_em timestamptz not null default now(),
  -- demandas que passaram como responsável; `juntadas` são as em que o novo
  -- responsável já estava, e por isso não voltam se o desligamento for desfeito
  demandas uuid[] not null default '{}',
  juntadas uuid[] not null default '{}',
  -- ações que passaram como solicitante
  acoes uuid[] not null default '{}',
  desfeita_em timestamptz
);
create index if not exists acao_transferencias_de_idx on public.acao_transferencias (tenant_id, de_id, criado_em desc);
alter table public.acao_transferencias enable row level security;
-- só as funções abaixo leem e gravam
revoke all on table public.acao_transferencias from public, anon, authenticated;

-- ---------------------------------------------------------------- o que está aberto com a pessoa
create or replace function public.acoes_abertas_de(p_tenant uuid, p_user uuid)
returns table(papel text, demanda_id uuid, action_id uuid)
language sql
stable security definer
set search_path to 'public'
as $$
  select 'responsavel', d.id, d.action_id
    from public.action_demandas d
    join public.action_demanda_assignees s on s.demanda_id = d.id
   where d.tenant_id = p_tenant and d.status not in ('done', 'cancelled')
     and s.user_id = p_user and s.completed_at is null
  union all
  -- sem solicitante vinculado (importada), quem aprova é quem cadastrou
  select 'solicitante', d.id, a.id
    from public.actions a
    join public.action_demandas d on d.action_id = a.id
   where a.tenant_id = p_tenant and d.status not in ('done', 'cancelled')
     and coalesce(a.requester_id, a.created_by) = p_user;
$$;
revoke execute on function public.acoes_abertas_de(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- a passagem
create or replace function public.acoes_passar(
  p_tenant uuid, p_de uuid, p_para uuid, p_demandas uuid[], p_acoes uuid[],
  p_motivo text, p_origem text, p_ator uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := gen_random_uuid();
  v_dem uuid[];
  v_junta uuid[];
  v_ac uuid[];
  v_resp int;
  v_sol int;
  v_total int;
  v_silencio text := current_setting('app.avisos_silencio', true);
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_motivo text := left(nullif(btrim(coalesce(p_motivo, '')), ''), 500);
  v_de text;
  v_para text;
  v_por text;
  v_partes text;
  v_lista_r jsonb;
  v_lista_s jsonb;
begin
  if p_de is null or p_para is null or p_de = p_para then
    raise exception 'Escolha duas pessoas diferentes.';
  end if;

  -- só o que ainda está aberto e com a pessoa: a tela pode estar velha
  select coalesce(array_agg(distinct x.demanda_id), '{}') into v_dem
    from public.acoes_abertas_de(p_tenant, p_de) x
   where x.papel = 'responsavel' and x.demanda_id = any (coalesce(p_demandas, '{}'));
  select coalesce(array_agg(distinct x.action_id), '{}') into v_ac
    from public.acoes_abertas_de(p_tenant, p_de) x
   where x.papel = 'solicitante' and x.action_id = any (coalesce(p_acoes, '{}'));
  v_resp := cardinality(v_dem);
  v_sol := cardinality(v_ac);
  v_total := v_resp + v_sol;
  if v_total = 0 then
    return jsonb_build_object('responsavel', 0, 'solicitante', 0);
  end if;

  select full_name into v_de from public.profiles where id = p_de;
  select full_name into v_para from public.profiles where id = p_para;
  select full_name into v_por from public.profiles where id = p_ator;

  -- um aviso só, no fim: sem isto sairia um por ação
  perform set_config('app.avisos_silencio', '1', true);

  -- quem recebe já era responsável na mesma ação: as duas partes viram uma, no ponto
  -- da que está mais atrasada (a parte concluída de quem recebe reabre, porque falta
  -- fazer a de quem saiu)
  select coalesce(array_agg(o.demanda_id), '{}') into v_junta
    from public.action_demanda_assignees o
   where o.user_id = p_para and o.demanda_id = any (v_dem);
  update public.action_demanda_assignees o
     set completed_at = null,
         done_requested_at = case
           when s.done_requested_at is null then null
           when o.completed_at is not null then s.done_requested_at
           when o.done_requested_at is null then null
           else greatest(o.done_requested_at, s.done_requested_at) end
    from public.action_demanda_assignees s
   where o.user_id = p_para and o.demanda_id = any (v_junta)
     and s.demanda_id = o.demanda_id and s.user_id = p_de;
  delete from public.action_demanda_assignees s
   where s.user_id = p_de and s.demanda_id = any (v_junta);

  -- as demais passam como estão: a conclusão já enviada continua esperando a aprovação
  update public.action_demanda_assignees s
     set user_id = p_para
   where s.user_id = p_de and s.demanda_id = any (v_dem);

  update public.actions a set requester_id = p_para where a.id = any (v_ac);

  -- a linha do tempo de cada ação conta quem passou para quem
  insert into public.demanda_events (tenant_id, demanda_id, type, actor_id, body, meta)
  select p_tenant, x.demanda_id, 'transferred', p_ator, v_motivo,
         jsonb_build_object('como', x.papel, 'de', p_de, 'para', p_para, 'deNome', v_de, 'paraNome', v_para, 'origem', p_origem)
    from (select 'responsavel' as papel, d as demanda_id from unnest(v_dem) d
          union all
          select 'solicitante', d.id from public.action_demandas d
           where d.action_id = any (v_ac) and d.status not in ('done', 'cancelled')) x;

  insert into public.acao_transferencias (id, tenant_id, de_id, para_id, origem, motivo, por, demandas, juntadas, acoes)
  values (v_id, p_tenant, p_de, p_para, p_origem, v_motivo, p_ator,
          array(select d from unnest(v_dem) d where d <> all (v_junta)), v_junta, v_ac);

  perform set_config('app.avisos_silencio', coalesce(v_silencio, ''), true);

  -- ---------- avisos: um para quem recebe, um para quem deixa de ter ----------
  v_partes := concat_ws(' e ',
    case when v_resp > 0 then v_resp || ' como responsável' end,
    case when v_sol > 0 then v_sol || ' como solicitante' end);

  if p_origem <> 'manual' or p_para is distinct from p_ator then
    perform public.notify_users_sistema(p_tenant, array[p_para], 'acoes_recebidas',
      'Você recebeu ' || v_total || case when v_total = 1 then ' ação de ' else ' ações de ' end || coalesce(v_de, 'um colega'),
      case p_origem
        when 'desligamento' then 'Com o desligamento, você assume ' || v_partes || '.'
        when 'retorno' then 'O desligamento foi desfeito, e voltam para você ' || v_partes || '.'
        else coalesce(v_por || ' transferiu para você ', 'Passaram para você ') || v_partes || '.' end
      || coalesce(' ' || v_motivo, ''));

    if public.avisos_ativos(p_tenant) then
      select jsonb_agg(jsonb_build_object('id', q.id, 'numero', public.avisos_numero_da_acao(q.id), 'titulo', q.description,
               'prazo', q.due_date, 'dias', v_hoje - q.due_date, 'enviada', q.enviada) order by q.due_date nulls last, q.id)
        into v_lista_r
        from (select d.id, d.description, d.due_date, s.done_requested_at is not null as enviada
                from public.action_demandas d
                join public.action_demanda_assignees s on s.demanda_id = d.id and s.user_id = p_para
               where d.id = any (v_dem) order by d.due_date nulls last, d.id limit 25) q;
      select jsonb_agg(jsonb_build_object('id', q.id, 'numero', '#' || q.code, 'titulo', q.description,
               'prazo', q.due_date, 'dias', v_hoje - q.due_date, 'quem', q.quem) order by q.due_date nulls last, q.id)
        into v_lista_s
        from (select distinct on (a.id) d.id, a.code, d.description, d.due_date,
                     (select string_agg(p.full_name, ', ' order by p.full_name)
                        from public.action_demanda_assignees s join public.profiles p on p.id = s.user_id
                       where s.demanda_id = d.id) as quem
                from public.actions a
                join public.action_demandas d on d.action_id = a.id and d.status not in ('done', 'cancelled')
               where a.id = any (v_ac) order by a.id, d.due_date nulls last, d.id limit 25) q;
      insert into public.avisos_email (tenant_id, user_id, tipo, item_id, papel, dados, chave)
      values (p_tenant, p_para, 'transferencia', v_id, 'responsavel',
              jsonb_build_object('nome', v_para, 'de', v_de, 'por', v_por, 'origem', p_origem, 'motivo', v_motivo,
                'responsavel', coalesce(v_lista_r, '[]'::jsonb), 'totalResponsavel', v_resp,
                'solicitante', coalesce(v_lista_s, '[]'::jsonb), 'totalSolicitante', v_sol),
              'transferencia:' || v_id || ':' || p_para)
      on conflict (chave) where chave is not null do nothing;
    end if;
  end if;

  -- quem continua na empresa e deixou de ter as ações
  if p_de is distinct from p_ator and exists (select 1 from public.memberships m
       where m.tenant_id = p_tenant and m.user_id = p_de and m.is_active) then
    perform public.notify_users_sistema(p_tenant, array[p_de], 'acoes_passadas',
      v_total || case when v_total = 1 then ' ação sua passou para ' else ' ações suas passaram para ' end || coalesce(v_para, 'um colega'),
      upper(left(v_partes, 1)) || substr(v_partes, 2) || coalesce('. ' || v_motivo, '.'));
  end if;

  return jsonb_build_object('responsavel', v_resp, 'solicitante', v_sol);
end $$;
revoke execute on function public.acoes_passar(uuid, uuid, uuid, uuid[], uuid[], text, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- no desligamento
create or replace function public.acoes_no_desligamento()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_gestor uuid;
  v_passo int := 0;
  v_dem uuid[];
  v_ac uuid[];
  v_n int;
  v_nome text;
  t record;
begin
  if old.is_active and not new.is_active then
    select coalesce(array_agg(x.demanda_id) filter (where x.papel = 'responsavel'), '{}'),
           coalesce(array_agg(distinct x.action_id) filter (where x.papel = 'solicitante'), '{}')
      into v_dem, v_ac
      from public.acoes_abertas_de(new.tenant_id, new.user_id) x;
    v_n := cardinality(v_dem) + cardinality(v_ac);
    if v_n = 0 then
      return null;
    end if;

    -- o gestor imediato; se ele também saiu, o próximo ativo acima
    v_gestor := coalesce(new.manager_id, old.manager_id);
    while v_gestor is not null and v_passo < 15
          and (v_gestor = new.user_id or not exists (select 1 from public.memberships m
                where m.tenant_id = new.tenant_id and m.user_id = v_gestor and m.is_active)) loop
      select m.manager_id into v_gestor from public.memberships m
       where m.tenant_id = new.tenant_id and m.user_id = v_gestor;
      v_passo := v_passo + 1;
    end loop;

    begin
      if v_gestor is not null and v_passo < 15 then
        perform public.acoes_passar(new.tenant_id, new.user_id, v_gestor, v_dem, v_ac, null, 'desligamento', (select auth.uid()));
        return null;
      end if;
    exception when others then
      -- as ações nunca podem impedir um desligamento: quem administra fica sabendo
      raise warning 'acoes_no_desligamento: %', sqlerrm;
    end;

    select full_name into v_nome from public.profiles where id = new.user_id;
    perform public.notify_users_sistema(new.tenant_id,
      array(select m.user_id from public.memberships m
             where m.tenant_id = new.tenant_id and m.is_active and m.role in ('owner', 'admin')),
      'acoes_sem_dono',
      coalesce(v_nome, 'Um colaborador') || ' foi desligado com ' || v_n || case when v_n = 1 then ' ação aberta' else ' ações abertas' end,
      'Não foi possível passar para o gestor imediato. Em Ações, use Transferir para escolher quem assume.');

  elsif new.is_active and not old.is_active then
    -- desligamento desfeito (lançado por engano): volta o que ainda está com quem
    -- recebeu. Depois de 30 dias é readmissão, e as ações ficam onde estão.
    for t in
      select * from public.acao_transferencias x
       where x.tenant_id = new.tenant_id and x.de_id = new.user_id and x.origem = 'desligamento'
         and x.desfeita_em is null and x.criado_em > now() - interval '30 days'
    loop
      begin
        perform public.acoes_passar(new.tenant_id, t.para_id, new.user_id, t.demandas, t.acoes, null, 'retorno', (select auth.uid()));
        update public.acao_transferencias set desfeita_em = now() where id = t.id;
      exception when others then
        raise warning 'acoes_no_desligamento (retorno): %', sqlerrm;
      end;
    end loop;
  end if;
  return null;
end $$;
revoke execute on function public.acoes_no_desligamento() from public, anon, authenticated;

-- o gatilho é ligado em 20261214130000, depois de o app saber montar o e-mail novo

-- ---------------------------------------------------------------- a tela (administrador e proprietário)
create or replace function public.acoes_transferir_pessoas(p_tenant uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só administrador e proprietário transferem ações.' using errcode = '42501';
  end if;
  return (
    with r as (
      select s.user_id, count(*) as n
        from public.action_demandas d join public.action_demanda_assignees s on s.demanda_id = d.id
       where d.tenant_id = p_tenant and d.status not in ('done', 'cancelled') and s.completed_at is null
       group by 1
    ), q as (
      select coalesce(a.requester_id, a.created_by) as user_id, count(*) as n
        from public.actions a
       where a.tenant_id = p_tenant
         and exists (select 1 from public.action_demandas d where d.action_id = a.id and d.status not in ('done', 'cancelled'))
       group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.user_id, 'nome', p.full_name, 'matricula', m.employee_code, 'ativo', m.is_active,
             'responsavel', coalesce(r.n, 0), 'solicitante', coalesce(q.n, 0),
             -- sugestão de quem assume, só quando o gestor está ativo
             'gestor', (select g.user_id from public.memberships g
                         where g.tenant_id = p_tenant and g.user_id = m.manager_id and g.is_active))
             order by p.full_name), '[]'::jsonb)
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      left join r on r.user_id = m.user_id
      left join q on q.user_id = m.user_id
     where m.tenant_id = p_tenant and (m.is_active or r.n > 0 or q.n > 0));
end $$;
revoke execute on function public.acoes_transferir_pessoas(uuid) from public, anon;
grant execute on function public.acoes_transferir_pessoas(uuid) to authenticated;

create or replace function public.acoes_transferir_lista(p_tenant uuid, p_de uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só administrador e proprietário transferem ações.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'responsavel', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', d.id, 'numero', public.avisos_numero_da_acao(d.id), 'titulo', d.description, 'prazo', d.due_date,
               'enviada', s.done_requested_at is not null,
               'outro', (select p.full_name from public.profiles p where p.id = coalesce(a.requester_id, a.created_by)))
               order by d.due_date nulls last, a.code), '[]'::jsonb)
        from public.action_demandas d
        join public.actions a on a.id = d.action_id
        join public.action_demanda_assignees s on s.demanda_id = d.id and s.user_id = p_de and s.completed_at is null
       where d.tenant_id = p_tenant and d.status not in ('done', 'cancelled')),
    'solicitante', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', a.id, 'numero', '#' || a.code, 'titulo', x.titulo, 'prazo', x.prazo, 'enviada', x.enviada, 'outro', x.quem)
               order by x.prazo nulls last, a.code), '[]'::jsonb)
        from public.actions a
        cross join lateral (
          select (array_agg(d.description order by d.due_date nulls last, d.id))[1]
                   || case when count(*) > 1 then ' (e mais ' || count(*) - 1 || ')' else '' end as titulo,
                 min(d.due_date) as prazo,
                 bool_or(exists (select 1 from public.action_demanda_assignees s
                                  where s.demanda_id = d.id and s.done_requested_at is not null and s.completed_at is null)) as enviada,
                 (select string_agg(distinct p.full_name, ', ') from public.action_demandas d2
                    join public.action_demanda_assignees s2 on s2.demanda_id = d2.id
                    join public.profiles p on p.id = s2.user_id
                   where d2.action_id = a.id and d2.status not in ('done', 'cancelled')) as quem
            from public.action_demandas d
           where d.action_id = a.id and d.status not in ('done', 'cancelled')
          having count(*) > 0) x
       where a.tenant_id = p_tenant and coalesce(a.requester_id, a.created_by) = p_de));
end $$;
revoke execute on function public.acoes_transferir_lista(uuid, uuid) from public, anon;
grant execute on function public.acoes_transferir_lista(uuid, uuid) to authenticated;

create or replace function public.acoes_transferir(
  p_tenant uuid, p_de uuid, p_para uuid, p_demandas uuid[], p_acoes uuid[], p_motivo text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só administrador e proprietário transferem ações.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_de) then
    raise exception 'A pessoa de origem não é desta empresa.';
  end if;
  if not exists (select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_para and m.is_active) then
    raise exception 'Quem recebe precisa estar ativo na empresa.';
  end if;
  if coalesce(cardinality(p_demandas), 0) + coalesce(cardinality(p_acoes), 0) = 0 then
    raise exception 'Escolha ao menos uma ação.';
  end if;
  return public.acoes_passar(p_tenant, p_de, p_para, p_demandas, p_acoes, p_motivo, 'manual', (select auth.uid()));
end $$;
revoke execute on function public.acoes_transferir(uuid, uuid, uuid, uuid[], uuid[], text) from public, anon;
grant execute on function public.acoes_transferir(uuid, uuid, uuid, uuid[], uuid[], text) to authenticated;

-- ---------------------------------------------------------------- o e-mail da passagem
alter table public.avisos_email drop constraint if exists avisos_email_tipo_check;
alter table public.avisos_email add constraint avisos_email_tipo_check
  check (tipo = any (array['acao'::text, 'chamado'::text, 'resumo'::text, 'transferencia'::text]));
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.avisos_email_pegar(text, integer)'::regprocedure);
  v_novo := replace(v_def, 'e.lote is not null or e.tipo = ''resumo'' or', 'e.lote is not null or e.tipo in (''resumo'', ''transferencia'') or');
  if v_novo = v_def then raise exception 'âncora 1 de avisos_email_pegar'; end if;
  v_def := v_novo;
  v_novo := replace(v_def, 'case when g.tipo <> ''resumo'' then public.avisos_item', 'case when g.tipo not in (''resumo'', ''transferencia'') then public.avisos_item');
  if v_novo = v_def then raise exception 'âncora 2 de avisos_email_pegar'; end if;
  v_def := v_novo;
  v_novo := replace(v_def, 'when g.tipo <> ''resumo'' and v_item is null', 'when g.tipo not in (''resumo'', ''transferencia'') and v_item is null');
  if v_novo = v_def then raise exception 'âncora 3 de avisos_email_pegar'; end if;
  execute v_novo;
end $$;
revoke execute on function public.avisos_email_pegar(text, integer) from public, anon, authenticated;
