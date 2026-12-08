-- Check de ações dos feedbacks (LUIZ, 08/12/2026).
--
-- As ações combinadas numa sessão 1:1 (ou num feedback pontual) viram ações de
-- verdade, com responsável, prazo e andamento, na mesma tabela do PDI, que até
-- aqui não tinha uso. Decidido com o LUIZ:
--   * o responsável pode ser o colaborador ou o gestor;
--   * a conclusão precisa da confirmação do gestor (conclusao_solicitada);
--   * ações também no feedback pontual, além da sessão;
--   * PDI e ações das sessões numa lista só (aba "Ações").
-- O colaborador vê a ação quando a origem (sessão ou feedback) já foi aplicada e
-- compartilhada: a mesma regra de quem vê a própria sessão.

-- ------------------------------------------------------------- 1. colunas
alter table public.pdi_actions
  add column source_session_id uuid references public.feedback_sessions(id) on delete set null,
  -- nulo = o próprio colaborador
  add column responsavel_id uuid references public.profiles(id);

create index pdi_actions_source_session_idx on public.pdi_actions (source_session_id);
create index pdi_actions_responsavel_idx on public.pdi_actions (responsavel_id);

-- -------------------------------------------- 2. a origem visível ao colaborador
-- Roda com os direitos de quem consulta (sem SECURITY DEFINER): a sessão e o
-- feedback passam pela RLS deles, e o colaborador só enxerga os próprios já
-- aplicados e compartilhados, que é exatamente a regra.
create or replace function public.pdi_origem_visivel(p_session uuid, p_feedback uuid)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select (p_session is null or exists (
            select 1 from public.feedback_sessions s
             where s.id = p_session and s.visibility = 'compartilhado' and s.applied_at is not null))
     and (p_feedback is null or exists (
            select 1 from public.feedbacks f
             where f.id = p_feedback and f.visibility = 'compartilhado' and f.applied_at is not null));
$$;

drop policy pdi_select on public.pdi_actions;
create policy pdi_select on public.pdi_actions for select using (
  tenant_id in (select public.my_tenant_ids())
  and (
    tenant_id in (select public.my_role_tenant_ids('{owner,admin}'::public.member_role[]))
    or (subject_user_id, tenant_id) in (select m.user_id, m.tenant_id from public.my_managed_memberships() m)
    or created_by = (select auth.uid())
    or responsavel_id = (select auth.uid())
    or (subject_user_id = (select auth.uid()) and public.pdi_origem_visivel(source_session_id, source_feedback_id))
  )
);

drop policy pdi_update on public.pdi_actions;
create policy pdi_update on public.pdi_actions for update
using (
  tenant_id in (select public.my_tenant_ids())
  and (
    tenant_id in (select public.my_role_tenant_ids('{owner,admin}'::public.member_role[]))
    or (subject_user_id, tenant_id) in (select m.user_id, m.tenant_id from public.my_managed_memberships() m)
    or responsavel_id = (select auth.uid())
    or (subject_user_id = (select auth.uid()) and public.pdi_origem_visivel(source_session_id, source_feedback_id))
  )
)
with check (
  tenant_id in (select public.my_tenant_ids())
  and (
    tenant_id in (select public.my_role_tenant_ids('{owner,admin}'::public.member_role[]))
    or (subject_user_id, tenant_id) in (select m.user_id, m.tenant_id from public.my_managed_memberships() m)
    or responsavel_id = (select auth.uid())
    or (subject_user_id = (select auth.uid()) and public.pdi_origem_visivel(source_session_id, source_feedback_id))
  )
);

-- ------------------------------------------------ 3. quem pode mudar o quê
-- Gestor (do colaborador) e administração: tudo. Os demais (o colaborador, ou o
-- responsável que não é gestor) só mexem no andamento: pendente, em andamento e
-- pedir a confirmação. Antes a policy deixava o colaborador reescrever o título
-- e o prazo pelo PostgREST.
create or replace function public.guard_pdi_status()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  v_priv boolean;
begin
  v_priv := coalesce(auth.role(), '') = 'service_role'
            or current_user in ('postgres', 'supabase_admin')
            or public.has_tenant_role(new.tenant_id, '{owner,admin}'::public.member_role[])
            or public.manages_user(new.subject_user_id, new.tenant_id);
  if v_priv then
    return new;
  end if;
  if new.status is distinct from old.status and new.status in ('concluida', 'cancelada') then
    raise exception 'Apenas o gestor do colaborador ou um administrador pode concluir ou cancelar a ação.';
  end if;
  if new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.due_date is distinct from old.due_date
     or new.subject_user_id is distinct from old.subject_user_id
     or new.responsavel_id is distinct from old.responsavel_id
     or new.source_session_id is distinct from old.source_session_id
     or new.source_feedback_id is distinct from old.source_feedback_id
     or new.created_by is distinct from old.created_by
     or new.completed_at is distinct from old.completed_at
     or new.completed_by is distinct from old.completed_by then
    raise exception 'Só o gestor altera a ação. Você pode atualizar o andamento e comentar.';
  end if;
  -- quem não é gestor só mexe na ação que está sob a responsabilidade dele
  if coalesce(old.responsavel_id, old.subject_user_id) <> (select auth.uid()) then
    raise exception 'Esta ação está sob a responsabilidade de outra pessoa.';
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------- 4. os avisos
-- Só no sininho (LUIZ, 08/12/2026: sem e-mail). Em gatilho, para valer por
-- qualquer caminho que mude a ação.
create or replace function public.pdi_avisar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_ator uuid := (select auth.uid());
  v_resp uuid := coalesce(new.responsavel_id, new.subject_user_id);
  v_gestores uuid[];
begin
  if tg_op = 'INSERT' then
    -- ação nova para quem não a criou; o colaborador só quando já pode vê-la
    if v_resp is distinct from new.created_by
       and (v_resp <> new.subject_user_id or public.pdi_origem_visivel(new.source_session_id, new.source_feedback_id)) then
      perform public.notify_users_sistema(new.tenant_id, array[v_resp], 'pdi_nova',
        'Nova ação para você',
        new.title || case when new.due_date is not null then ' (prazo ' || to_char(new.due_date, 'DD/MM') || ')' else '' end || '.');
    end if;
    return new;
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  -- quem confirma: o gestor que criou e o gestor do colaborador
  select array_agg(distinct g) into v_gestores
    from (select new.created_by as g
          union all
          select m.manager_id from public.memberships m
           where m.tenant_id = new.tenant_id and m.user_id = new.subject_user_id) x
   where g is not null and g is distinct from v_ator and g <> new.subject_user_id;

  if new.status = 'conclusao_solicitada' and v_gestores is not null then
    perform public.notify_users_sistema(new.tenant_id, v_gestores, 'pdi_confirmar',
      'Ação aguardando sua confirmação',
      coalesce((select p.full_name from public.profiles p where p.id = v_resp), 'O responsável')
        || ' concluiu: ' || new.title || '.');
  elsif new.status = 'concluida' and v_resp is distinct from v_ator then
    perform public.notify_users_sistema(new.tenant_id, array[v_resp], 'pdi_concluida',
      'Ação confirmada como concluída', new.title || '.');
  elsif old.status = 'conclusao_solicitada' and new.status in ('pendente', 'em_andamento') and v_resp is distinct from v_ator then
    perform public.notify_users_sistema(new.tenant_id, array[v_resp], 'pdi_devolvida',
      'Ação devolvida pelo gestor', new.title || '. Veja o comentário na ação.');
  elsif new.status = 'cancelada' and v_resp is distinct from v_ator then
    perform public.notify_users_sistema(new.tenant_id, array[v_resp], 'pdi_cancelada',
      'Ação cancelada', new.title || '.');
  end if;
  return new;
end;
$$;

revoke execute on function public.pdi_avisar() from public, anon, authenticated;

create trigger trg_pdi_avisar
  after insert or update of status on public.pdi_actions
  for each row execute function public.pdi_avisar();

-- A sessão (ou o feedback) que fica visível ao colaborador leva o aviso das
-- ações dele que estavam guardadas até então.
create or replace function public.pdi_avisar_origem_liberada()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_n integer;
  v_quando date;
begin
  if not (new.visibility = 'compartilhado' and new.applied_at is not null) then
    return new;
  end if;
  if old.visibility = 'compartilhado' and old.applied_at is not null then
    return new;  -- já era visível
  end if;

  if tg_table_name = 'feedback_sessions' then
    select count(*) into v_n from public.pdi_actions a
     where a.source_session_id = new.id and a.status not in ('concluida', 'cancelada')
       and coalesce(a.responsavel_id, a.subject_user_id) = a.subject_user_id;
    v_quando := new.session_date;
  else
    select count(*) into v_n from public.pdi_actions a
     where a.source_feedback_id = new.id and a.status not in ('concluida', 'cancelada')
       and coalesce(a.responsavel_id, a.subject_user_id) = a.subject_user_id;
    v_quando := new.feedback_date;
  end if;

  if v_n > 0 then
    perform public.notify_users_sistema(new.tenant_id, array[new.subject_user_id], 'pdi_nova',
      case when v_n = 1 then '1 ação para você' else v_n || ' ações para você' end,
      'Combinadas ' || case when tg_table_name = 'feedback_sessions' then 'na sessão' else 'no feedback' end
        || ' de ' || to_char(v_quando, 'DD/MM') || '. Acompanhe em Feedbacks > Ações.');
  end if;
  return new;
end;
$$;

revoke execute on function public.pdi_avisar_origem_liberada() from public, anon, authenticated;

create trigger trg_pdi_avisar_sessao_liberada
  after update of visibility, applied_at on public.feedback_sessions
  for each row execute function public.pdi_avisar_origem_liberada();

create trigger trg_pdi_avisar_feedback_liberado
  after update of visibility, applied_at on public.feedbacks
  for each row execute function public.pdi_avisar_origem_liberada();

-- Prazo: 2 dias antes e no dia seguinte ao vencimento, ao responsável.
create or replace function public.pdi_avisar_prazos()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n integer := 0;
  r record;
begin
  for r in
    select a.tenant_id, coalesce(a.responsavel_id, a.subject_user_id) as resp, a.title, a.due_date
      from public.pdi_actions a
      join public.memberships m on m.tenant_id = a.tenant_id and m.user_id = coalesce(a.responsavel_id, a.subject_user_id) and m.is_active
     where a.status in ('pendente', 'em_andamento')
       and a.due_date in (v_hoje + 2, v_hoje - 1)
       and (coalesce(a.responsavel_id, a.subject_user_id) <> a.subject_user_id
            or public.pdi_origem_visivel(a.source_session_id, a.source_feedback_id))
  loop
    perform public.notify_users_sistema(r.tenant_id, array[r.resp], 'pdi_prazo',
      case when r.due_date > v_hoje then 'Prazo de ação chegando' else 'Prazo de ação vencido' end,
      r.title || ': prazo ' || to_char(r.due_date, 'DD/MM') || '.');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.pdi_avisar_prazos() from public, anon, authenticated;

select cron.schedule('pdi-avisar-prazos', '0 11 * * *', 'select public.pdi_avisar_prazos();');

notify pgrst, 'reload schema';
