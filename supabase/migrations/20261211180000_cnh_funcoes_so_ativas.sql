-- CNH e toxicológico: a lista de funções dos Parâmetros vem SÓ da base de
-- colaboradores ativos (LUIZ, 11/12/2026). Antes ela juntava as funções já
-- marcadas mesmo sem ninguém ativo nelas; essas marcações saem também.

create or replace function public.seg_doc_funcoes_listar(p_tenant uuid)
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
  return (
    with ativas as (
      select public.seg_funcao_base(po.name) as funcao, count(*) as ativos
        from public.memberships m join public.positions po on po.id = m.position_id
       where m.tenant_id = p_tenant and m.is_active
       group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'funcao', a.funcao, 'ativos', a.ativos,
             'exige_cnh', coalesce(f.exige_cnh, false), 'categoria_minima', f.categoria_minima,
             'exige_toxicologico', coalesce(f.exige_toxicologico, false)) order by a.funcao), '[]'::jsonb)
      from ativas a
      left join public.seg_doc_funcoes f on f.tenant_id = p_tenant and f.funcao = a.funcao
     where a.funcao is not null);
end;
$$;
revoke execute on function public.seg_doc_funcoes_listar(uuid) from public, anon;
grant execute on function public.seg_doc_funcoes_listar(uuid) to authenticated;

-- as marcações de funções sem ninguém ativo saem
delete from public.seg_doc_funcoes f
 where not exists (
   select 1 from public.memberships m join public.positions po on po.id = m.position_id
    where m.tenant_id = f.tenant_id and m.is_active and public.seg_funcao_base(po.name) = f.funcao);

notify pgrst, 'reload schema';
