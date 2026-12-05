-- Aviso no celular de um comunicado (LUIZ, 04/12/2026): tocar no aviso abre o
-- comunicado. `push_para_enviar` passa a devolver `comunicado_id` (no fim, para
-- a rota antiga, que lê por nome, seguir funcionando até o deploy). O resto da
-- função não muda. Mudar o retorno exige derrubar e recriar.

drop function public.push_para_enviar(text, uuid[]);

create function public.push_para_enviar(p_segredo text, p_ids uuid[])
returns table (
  notification_id uuid, type text, title text, body text, demanda_id uuid, planner_board_id uuid, ticket_id uuid,
  endpoint text, p256dh text, chave_auth text, sessao_viva boolean, comunicado_id uuid
)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if p_segredo is null or p_segredo is distinct from (
    select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_segredo'
  ) then
    raise exception 'Chamada recusada.' using errcode = '42501';
  end if;

  return query
  with reivindicadas as (
    insert into push_enviadas (notification_id)
    select n.id from notifications n
     where n.id = any (p_ids[1:1000]) and n.created_at > now() - interval '15 minutes'
    on conflict do nothing
    returning push_enviadas.notification_id
  )
  select n.id, n.type, n.title, n.body, n.demanda_id, n.planner_board_id, n.ticket_id, s.endpoint, s.p256dh, s.auth,
         (l.limite is null or s.ativo_em > now() - make_interval(mins => l.limite)),
         n.comunicado_id
    from reivindicadas r
    join notifications n on n.id = r.notification_id
    join push_inscricoes s on s.user_id = n.user_id
    cross join lateral (select inatividade_de(n.tenant_id, n.user_id) as limite) l;
end $function$;

-- só o service role (a rota /api/push), como antes
revoke execute on function public.push_para_enviar(text, uuid[]) from public, anon, authenticated;
grant execute on function public.push_para_enviar(text, uuid[]) to service_role;

notify pgrst, 'reload schema';
