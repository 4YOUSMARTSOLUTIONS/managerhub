-- O pedido de reatribuição de ação cujo cadastrante saiu (14/12/2026, LUIZ).
--
-- O pedido vai para quem CADASTROU a ação, que é também quem o decide. Com 147 ações
-- abertas cadastradas por quem já saiu, ele não chegava a ninguém e só um
-- administrador que abrisse a ação veria. Nesses casos passa a ser do solicitante;
-- sem solicitante ativo, dos administradores.
create or replace function public.acao_quem_decide(p_action uuid)
returns uuid[]
language sql
stable security definer
set search_path to 'public'
as $$
  select case
    when exists (select 1 from public.memberships m where m.tenant_id = a.tenant_id and m.user_id = a.created_by and m.is_active)
      then array[a.created_by]
    when exists (select 1 from public.memberships m where m.tenant_id = a.tenant_id and m.user_id = a.requester_id and m.is_active)
      then array[a.requester_id]
    else array(select m.user_id from public.memberships m
                where m.tenant_id = a.tenant_id and m.is_active and m.role in ('owner', 'admin'))
  end
  from public.actions a where a.id = p_action;
$$;
revoke execute on function public.acao_quem_decide(uuid) from public, anon, authenticated;

do $$
declare v_def text; v_novo text;
begin
  -- quem decide
  v_def := pg_get_functiondef('public.demanda_decide(uuid, boolean, text)'::regprocedure);
  v_novo := replace(v_def, 'and v_tenant in (select public.my_tenant_ids()))) then',
    'and v_tenant in (select public.my_tenant_ids()))
          -- quem cadastrou saiu: a reatribuição é do solicitante
          or (v_type = ''reatribuicao''
              and v_uid = any (public.acao_quem_decide(v_action.id))
              and v_tenant in (select public.my_tenant_ids()))) then');
  if v_novo = v_def then raise exception 'âncora de demanda_decide'; end if;
  execute v_novo;

  -- quem recebe o aviso (sino e e-mail)
  v_def := pg_get_functiondef('public.avisos_processar_acao(xid8, uuid)'::regprocedure);
  v_novo := replace(v_def, 'v_s := v_s || public.avisos_para(array[d.created_by], v_ator,
          v_base || jsonb_build_object(''evento'', ''pedido_reatribuicao''',
    'v_s := v_s || public.avisos_para(public.acao_quem_decide(d.action_id), v_ator,
          v_base || jsonb_build_object(''evento'', ''pedido_reatribuicao''');
  if v_novo = v_def then raise exception 'âncora de avisos_processar_acao'; end if;
  execute v_novo;

  -- o caminho de empresa sem a fila de avisos ligada
  v_def := pg_get_functiondef('public.demanda_request(uuid, text, date, text, uuid[])'::regprocedure);
  v_novo := replace(v_def, 'array[case when p_type = ''prazo''', 'case when p_type = ''reatribuicao'' then public.acao_quem_decide(v_action) else array[case when p_type = ''prazo''');
  v_novo := replace(v_novo, 'else (select a2.created_by from public.actions a2 where a2.id = v_action) end],', 'else (select a2.created_by from public.actions a2 where a2.id = v_action) end] end,');
  if v_novo = v_def or position('end] end,' in v_novo) = 0 then raise exception 'âncora de demanda_request'; end if;
  execute v_novo;
end $$;
revoke execute on function public.demanda_decide(uuid, boolean, text) from public, anon;
revoke execute on function public.demanda_request(uuid, text, date, text, uuid[]) from public, anon;
revoke execute on function public.avisos_processar_acao(xid8, uuid) from public, anon, authenticated;
