-- Checklists: só Supervisão para cima cria (LUIZ, 11/12/2026).
--
-- O nível Operacional passou a ter a tela para EXECUTAR os checklists no
-- celular. Até aqui qualquer membro criava checklist (o botão aparecia para
-- todos e a policy de INSERT só conferia a empresa e o autor). A regra segue a
-- do Calendário: owner/admin sempre; os demais pelo nível de hierarquia, do
-- nível mínimo configurado para cima (rank menor = mais alto).
--
-- Empresa sem configuração continua como era (qualquer membro cria), para não
-- mudar nada de quem não pediu.

create table if not exists public.checklist_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  nivel_minimo_id uuid references public.hierarchy_levels(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.checklist_config enable row level security;
revoke all on table public.checklist_config from public, anon, authenticated;

-- Cervantes: Supervisão (o mesmo mínimo do Calendário)
insert into public.checklist_config (tenant_id, nivel_minimo_id)
select c.tenant_id, c.nivel_minimo_id
  from public.calendario_config c
 where c.tenant_id = '373d5ce2-9c41-4cad-bfe7-24b80616ffa9'
on conflict (tenant_id) do update set nivel_minimo_id = excluded.nivel_minimo_id, updated_at = now();

create or replace function public.checklist_pode_criar(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.is_super_admin()
      or (public.is_tenant_member(p_tenant) and (
            public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[])
         or not exists (select 1 from public.checklist_config c
                         where c.tenant_id = p_tenant and c.nivel_minimo_id is not null)
         or exists (
              select 1
                from public.memberships m
                join public.hierarchy_levels h on h.id = m.hierarchy_level_id
                join public.checklist_config c on c.tenant_id = m.tenant_id
                join public.hierarchy_levels minimo on minimo.id = c.nivel_minimo_id
               where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
                 and h.rank <= minimo.rank)));
$$;
revoke execute on function public.checklist_pode_criar(uuid) from public, anon;
grant execute on function public.checklist_pode_criar(uuid) to authenticated;

-- a trava de verdade: o INSERT pelo PostgREST também passa pela regra
drop policy if exists cl_insert on public.checklists;
create policy cl_insert on public.checklists for insert
  with check (
    tenant_id in (select public.my_tenant_ids())
    and created_by = (select auth.uid())
    and public.checklist_pode_criar(tenant_id)
  );

notify pgrst, 'reload schema';
