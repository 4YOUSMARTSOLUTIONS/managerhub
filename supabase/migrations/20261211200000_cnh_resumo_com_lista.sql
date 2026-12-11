-- CNH e Toxicológico: o resumo semanal da Segurança leva a LISTA das
-- pendências (LUIZ, 11/12/2026), não só os números. A lista sai no e-mail; o
-- sininho segue com os números, agora contando também a categoria abaixo.

-- as pendências de hoje, de quem a função exige: vencido, vence em até 30 dias,
-- categoria abaixo da exigida (CNH) e sem cadastro. Interno: só o resumo e o e-mail.
create or replace function public.seg_docs_pendencias(p_tenant uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  pessoas as (
    select m.id as mid, m.user_id, m.employee_code, pr.full_name, po.name as funcao,
           coalesce(f.exige_cnh, false) as exige_cnh, f.categoria_minima,
           coalesce(f.exige_toxicologico, false) as exige_toxi
      from public.memberships m
      join public.profiles pr on pr.id = m.user_id
      left join public.positions po on po.id = m.position_id
      left join public.seg_doc_funcoes f on f.tenant_id = m.tenant_id and f.funcao = public.seg_funcao_base(po.name)
     where m.tenant_id = p_tenant and m.is_active
  ),
  docs as (
    select p.*, 'CNH'::text as documento, c.vencimento, c.categoria
      from pessoas p left join public.seg_cnh c on c.tenant_id = p_tenant and c.user_id = p.user_id
     where p.exige_cnh
    union all
    select p.*, 'Toxicológico', t.vencimento, null
      from pessoas p left join public.seg_toxicologico t on t.tenant_id = p_tenant and t.user_id = p.user_id
     where p.exige_toxi
  ),
  pend as (
    select d.*,
           case when d.vencimento is null then 'sem'
                when d.vencimento < h.d then 'vencido'
                when d.vencimento <= h.d + 30 then 'vence30'
                when d.documento = 'CNH' and not public.cnh_categoria_atende(d.categoria, d.categoria_minima) then 'categoria'
           end as situacao
      from docs d cross join hoje h
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'situacao', p.situacao, 'documento', p.documento, 'nome', p.full_name, 'matricula', p.employee_code,
           'unidade', (select string_agg(u.name, ', ' order by u.name)
                         from public.membership_units mu join public.units u on u.id = mu.unit_id
                        where mu.membership_id = p.mid),
           'funcao', p.funcao, 'vencimento', p.vencimento, 'categoria', p.categoria, 'categoria_minima', p.categoria_minima)
         order by case p.situacao when 'vencido' then 0 when 'vence30' then 1 when 'categoria' then 2 else 3 end,
                  p.documento, p.full_name), '[]'::jsonb)
    from pend p
   where p.situacao is not null;
$$;
revoke execute on function public.seg_docs_pendencias(uuid) from public, anon, authenticated;

-- o e-mail do resumo leva a lista
do $do$
declare
  v_def text := pg_get_functiondef('public.seg_docs_pegar(text)'::regprocedure);
  a text := $a$'empresa', tn.name)), '[]'::jsonb)$a$;
begin
  if position(a in v_def) = 0 then raise exception 'âncora não encontrada em seg_docs_pegar'; end if;
  execute replace(v_def, a, $a$'empresa', tn.name,
           'lista', case when m.tipo = 'resumo' then public.seg_docs_pendencias(m.tenant_id) end)), '[]'::jsonb)$a$);
end $do$;
revoke execute on function public.seg_docs_pegar(text) from public, anon, authenticated;
grant execute on function public.seg_docs_pegar(text) to service_role;

-- o resumo do sininho conta pela mesma lista (e passa a contar a categoria abaixo)
do $do$
declare
  v_def text := pg_get_functiondef('public.seg_docs_avisar(date)'::regprocedure);
  v_novo text;
begin
  v_novo := replace(v_def, 'v_venc int; v_30 int; v_sem int;', 'v_venc int; v_30 int; v_sem int; v_cat int;');
  v_novo := regexp_replace(v_novo,
    'with pessoas as \(\s+select m\.user_id, coalesce\(f\.exige_cnh.*?from v;',
    $r$select count(*) filter (where x ->> 'situacao' = 'vencido'),
             count(*) filter (where x ->> 'situacao' = 'vence30'),
             count(*) filter (where x ->> 'situacao' = 'sem'),
             count(*) filter (where x ->> 'situacao' = 'categoria')
        into v_venc, v_30, v_sem, v_cat
        from jsonb_array_elements(public.seg_docs_pendencias(cfg.tenant_id)) x;$r$);
  v_novo := replace(v_novo, 'if v_venc + v_30 + v_sem > 0 then', 'if v_venc + v_30 + v_sem + v_cat > 0 then');
  v_novo := replace(v_novo,
    $a$v_corpo := v_venc || ' vencido(s), ' || v_30 || ' vencendo em até 30 dias e ' || v_sem || ' sem cadastro.';$a$,
    $a$v_corpo := v_venc || ' vencido(s), ' || v_30 || ' vencendo em até 30 dias, ' || v_sem || ' sem cadastro e '
                   || v_cat || ' com categoria abaixo da exigida. A lista vai no e-mail e na tela.';$a$);
  if v_novo = v_def or position('seg_docs_pendencias' in v_novo) = 0 or position('v_cat > 0' in v_novo) = 0
     or position('categoria abaixo da exigida' in v_novo) = 0 then
    raise exception 'o resumo de seg_docs_avisar não foi trocado por inteiro';
  end if;
  execute v_novo;
end $do$;
revoke execute on function public.seg_docs_avisar(date) from public, anon, authenticated;

notify pgrst, 'reload schema';
