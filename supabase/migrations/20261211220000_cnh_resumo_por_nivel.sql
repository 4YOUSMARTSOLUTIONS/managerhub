-- CNH e Toxicológico: quem recebe o resumo semanal vira parâmetro (LUIZ,
-- 11/12/2026). A Equipe de Segurança recebe sempre; somam-se os níveis de
-- hierarquia escolhidos em Parâmetros. Na Cervantes: Diretoria (sócios),
-- Sucessão (sucessores) e Gerência (gerentes).

alter table public.seg_docs_config
  add column if not exists resumo_niveis uuid[] not null default '{}';

update public.seg_docs_config c
   set resumo_niveis = array(
         select h.id from public.hierarchy_levels h
          where h.tenant_id = c.tenant_id and h.name in ('Diretoria', 'Sucessão', 'Gerência'))
 where c.tenant_id = '373d5ce2-9c41-4cad-bfe7-24b80616ffa9';

-- leitura dos parâmetros do resumo (quem gere): os níveis com quantos ativos
create or replace function public.seg_docs_resumo_ler(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'equipe_seguranca', (select count(*) from public.seg_equipe e where e.tenant_id = p_tenant),
    'niveis', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', h.id, 'nome', h.name,
                 'ativos', (select count(*) from public.memberships m where m.hierarchy_level_id = h.id and m.is_active),
                 'recebe', h.id = any(coalesce((select c.resumo_niveis from public.seg_docs_config c where c.tenant_id = p_tenant), '{}')))
                 order by h.rank), '[]'::jsonb)
                 from public.hierarchy_levels h where h.tenant_id = p_tenant and h.active));
end;
$$;
revoke execute on function public.seg_docs_resumo_ler(uuid) from public, anon;
grant execute on function public.seg_docs_resumo_ler(uuid) to authenticated;

create or replace function public.seg_docs_resumo_salvar(p_tenant uuid, p_niveis uuid[])
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.seg_docs_pode_gerir(p_tenant) then
    raise exception 'Só a Segurança, o DP e a administração mudam os parâmetros.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(coalesce(p_niveis, '{}')) n
              where not exists (select 1 from public.hierarchy_levels h where h.id = n and h.tenant_id = p_tenant)) then
    raise exception 'Nível inválido.';
  end if;
  insert into public.seg_docs_config as c (tenant_id, resumo_niveis, atualizado_em, atualizado_por)
  values (p_tenant, coalesce(p_niveis, '{}'), now(), (select auth.uid()))
  on conflict (tenant_id) do update
     set resumo_niveis = excluded.resumo_niveis, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end;
$$;
revoke execute on function public.seg_docs_resumo_salvar(uuid, uuid[]) from public, anon;
grant execute on function public.seg_docs_resumo_salvar(uuid, uuid[]) to authenticated;

-- o resumo vai à Equipe de Segurança e aos ativos dos níveis escolhidos
do $do$
declare
  v_def text := pg_get_functiondef('public.seg_docs_avisar(date)'::regprocedure);
  a text := $a$for r in select e.user_id from public.seg_equipe e where e.tenant_id = cfg.tenant_id loop$a$;
begin
  if position(a in v_def) = 0 then raise exception 'âncora não encontrada em seg_docs_avisar'; end if;
  execute replace(v_def, a, $a$for r in
          select e.user_id from public.seg_equipe e where e.tenant_id = cfg.tenant_id
          union
          select m.user_id from public.memberships m
           where m.tenant_id = cfg.tenant_id and m.is_active and m.hierarchy_level_id = any(cfg.resumo_niveis)
        loop$a$);
end $do$;
revoke execute on function public.seg_docs_avisar(date) from public, anon, authenticated;

notify pgrst, 'reload schema';
