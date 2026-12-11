-- Avaliação dos chamados (LUIZ, 11/12/2026)
--
-- Dos 46 chamados resolvidos desde 24/11, só 2 foram avaliados. O chamado vira
-- "Resolvido" quando o solicitante dá o de acordo e some do filtro padrão: ninguém
-- volta para avaliar. A partir de agora, num dia útil às 08:05:
--
--   1. pedido: o chamado resolvido até a véspera e ainda sem nota ganha um aviso
--      (sino, celular e e-mail) que abre direto a avaliação;
--   2. lembrete: 2 dias úteis depois do pedido, um lembrete, e só;
--   3. fechamento: 7 dias depois do pedido, com o lembrete já enviado, o chamado
--      sem nota vira "Fechado" e sai da fila de avaliação.
--
-- Quem tem mais de um chamado no mesmo dia recebe um aviso só, no sino e no
-- celular, com a contagem: dez e-mails de uma vez seria ruído.
--
-- Os prazos contam a partir do pedido, não da resolução: os chamados que já
-- estavam resolvidos sem nota entram na fila no primeiro dia útil e têm os mesmos
-- 7 dias que um chamado novo.

alter table public.tickets
  add column if not exists avaliacao_pedida_em timestamptz,
  add column if not exists avaliacao_lembrada_em timestamptz;

comment on column public.tickets.avaliacao_pedida_em is
  'Quando o solicitante foi avisado para avaliar. Menor que resolved_at = pedido de uma resolução anterior.';
comment on column public.tickets.avaliacao_lembrada_em is
  'Quando o lembrete de avaliação saiu. Menor que avaliacao_pedida_em = lembrete de um pedido anterior.';

create or replace function public.chamados_avaliacao_diario()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c record;
  r record;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_inicio_hoje timestamptz := v_hoje::timestamp at time zone 'America/Sao_Paulo';
  v_codigos text;
begin
  for c in select x.tenant_id from public.avisos_config x where x.ativo loop
    -- feriado não conta como dia útil (o cron já pula sábado e domingo)
    if public.is_holiday(c.tenant_id, v_hoje) then
      continue;
    end if;

    -- ---------- 3. fechamento: em silêncio, sem o aviso de "status atualizado" ----------
    perform set_config('app.avisos_silencio', '1', true);
    update public.tickets k
       set status = 'closed'
     where k.tenant_id = c.tenant_id and k.status = 'resolved' and k.nps_score is null and k.origem_id is null
       and k.avaliacao_pedida_em >= k.resolved_at
       and k.avaliacao_lembrada_em >= k.avaliacao_pedida_em
       and (k.avaliacao_pedida_em at time zone 'America/Sao_Paulo')::date <= v_hoje - 7
       and (k.avaliacao_lembrada_em at time zone 'America/Sao_Paulo')::date < v_hoje;
    perform set_config('app.avisos_silencio', '', true);

    -- ---------- 2. lembrete: 2 dias úteis depois do pedido ----------
    for r in
      select k.requester_id,
             array_agg(k.id order by k.resolved_at) as ids,
             min((k.avaliacao_pedida_em at time zone 'America/Sao_Paulo')::date) + 7 as fecha
        from public.tickets k
       where k.tenant_id = c.tenant_id and k.status = 'resolved' and k.nps_score is null
         and k.origem_id is null and k.requester_id is not null
         and k.avaliacao_pedida_em >= k.resolved_at
         and (k.avaliacao_lembrada_em is null or k.avaliacao_lembrada_em < k.avaliacao_pedida_em)
         and 2 <= (select count(*) from generate_series(
                     ((k.avaliacao_pedida_em at time zone 'America/Sao_Paulo')::date + 1)::timestamp,
                     v_hoje::timestamp, interval '1 day') g(dia)
                    where extract(isodow from g.dia) < 6 and not public.is_holiday(c.tenant_id, g.dia::date))
       group by k.requester_id
    loop
      if cardinality(r.ids) = 1 then
        perform public.avisos_entregar(c.tenant_id, 'chamado', k.id, k.title,
          public.avisos_para(array[k.requester_id], null,
            jsonb_build_object('evento', 'lembrete_avaliar', 'quando', clock_timestamp(), 'para', r.fecha),
            'Falta a sua avaliação do chamado #' || ltrim(k.code::text, '#'), 'ticket_avaliar', 0, 'solicitante',
            'O chamado fecha em ' || to_char(r.fecha, 'DD/MM') || ' sem a sua nota. Leva 10 segundos.'),
          p_chave => 'avaliar_lembrete:' || k.id || ':' || extract(epoch from k.resolved_at)::bigint)
          from public.tickets k where k.id = r.ids[1];
      else
        select string_agg('#' || ltrim(k.code::text, '#'), ', ' order by k.resolved_at) into v_codigos
          from public.tickets k where k.id = any (r.ids);
        insert into public.notifications (tenant_id, user_id, type, title, body)
        select c.tenant_id, r.requester_id, 'ticket_avaliar',
               'Faltam as suas avaliações de ' || cardinality(r.ids) || ' chamados',
               'Os chamados ' || v_codigos || ' fecham em ' || to_char(r.fecha, 'DD/MM')
                 || ' sem a sua nota. Leva 10 segundos cada.'
         where exists (select 1 from public.memberships m
                        where m.tenant_id = c.tenant_id and m.user_id = r.requester_id and m.is_active);
      end if;
      update public.tickets set avaliacao_lembrada_em = now() where id = any (r.ids);
    end loop;

    -- ---------- 1. pedido: resolvido até a véspera e ainda sem nota ----------
    for r in
      select k.requester_id, array_agg(k.id order by k.resolved_at) as ids
        from public.tickets k
       where k.tenant_id = c.tenant_id and k.status = 'resolved' and k.nps_score is null
         and k.origem_id is null and k.requester_id is not null
         and k.resolved_at < v_inicio_hoje
         and (k.avaliacao_pedida_em is null or k.avaliacao_pedida_em < k.resolved_at)
       group by k.requester_id
    loop
      if cardinality(r.ids) = 1 then
        perform public.avisos_entregar(c.tenant_id, 'chamado', k.id, k.title,
          public.avisos_para(array[k.requester_id], null,
            jsonb_build_object('evento', 'avaliar', 'quando', clock_timestamp(), 'para', v_hoje + 7),
            'Como foi o atendimento do chamado #' || ltrim(k.code::text, '#') || '?', 'ticket_avaliar', 0, 'solicitante',
            'De 0 a 10, o quanto você recomendaria o atendimento? Leva 10 segundos.'),
          p_chave => 'avaliar:' || k.id || ':' || extract(epoch from k.resolved_at)::bigint)
          from public.tickets k where k.id = r.ids[1];
      else
        select string_agg('#' || ltrim(k.code::text, '#'), ', ' order by k.resolved_at) into v_codigos
          from public.tickets k where k.id = any (r.ids);
        insert into public.notifications (tenant_id, user_id, type, title, body)
        select c.tenant_id, r.requester_id, 'ticket_avaliar',
               'Você tem ' || cardinality(r.ids) || ' chamados para avaliar',
               'Os chamados ' || v_codigos || ' foram resolvidos. Conte como foi o atendimento: leva 10 segundos cada.'
         where exists (select 1 from public.memberships m
                        where m.tenant_id = c.tenant_id and m.user_id = r.requester_id and m.is_active);
      end if;
      update public.tickets set avaliacao_pedida_em = now(), avaliacao_lembrada_em = null where id = any (r.ids);
    end loop;
  end loop;
end $$;

-- chamado só pelo cron: ninguém do app chama
revoke execute on function public.chamados_avaliacao_diario() from public, anon, authenticated;

-- 08:05 de segunda a sexta, logo depois do avisos-diario (08:00)
select cron.schedule('chamados-avaliacao', '5 11 * * 1-5', 'select public.chamados_avaliacao_diario();');

notify pgrst, 'reload schema';
