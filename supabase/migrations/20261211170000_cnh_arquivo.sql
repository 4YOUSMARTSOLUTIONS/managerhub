-- CNH: abrir o PDF guardado (LUIZ, 11/12/2026). O arquivo do envio que entrou
-- sozinho ficava guardado sem caminho de volta. Quem gere (Segurança, DP,
-- owner/admin) e o próprio colaborador abrem; o gestor não (o PDF traz número e CPF).

create or replace function public.seg_cnh_arquivo(p_tenant uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.arquivo_path
    from public.seg_cnh c
   where c.tenant_id = p_tenant and c.user_id = p_user
     and (p_user = (select auth.uid()) or public.seg_docs_pode_gerir(p_tenant));
$$;
revoke execute on function public.seg_cnh_arquivo(uuid, uuid) from public, anon;
grant execute on function public.seg_cnh_arquivo(uuid, uuid) to authenticated;

-- Minha CNH passa a saber se há arquivo
do $do$
declare
  v_def text := pg_get_functiondef('public.seg_doc_minha(uuid)'::regprocedure);
  a text := $a$'vencimento', c.vencimento, 'origem', c.origem, 'atualizado_em', c.atualizado_em)$a$;
begin
  if position(a in v_def) = 0 then raise exception 'âncora não encontrada em seg_doc_minha'; end if;
  execute replace(v_def, a, $a$'vencimento', c.vencimento, 'origem', c.origem, 'atualizado_em', c.atualizado_em, 'tem_arquivo', c.arquivo_path is not null)$a$);
end $do$;
revoke execute on function public.seg_doc_minha(uuid) from public, anon;
grant execute on function public.seg_doc_minha(uuid) to authenticated;

notify pgrst, 'reload schema';
