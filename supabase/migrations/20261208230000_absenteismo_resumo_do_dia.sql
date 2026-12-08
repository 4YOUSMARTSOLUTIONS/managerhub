-- O resumo de absenteísmo vira a foto do dia (LUIZ, 08/12/2026).
--
-- Antes: o que teve comunicado desde o envio anterior. Agora, às 12:00 e às
-- 18:00, para quem tem a etapa "resumo":
--   * os absenteísmos SINALIZADOS no dia (lançados de 00:00 até o horário do
--     envio), cada um na situação de agora; o das 18:00 repete os da manhã já
--     atualizados;
--   * os colaboradores AUSENTES no dia, com o total, pela mesma regra de
--     "Ausentes agora" e da presença nas reuniões (`ausencia_no_dia`).
-- Cada pessoa vê as unidades dela (ou só a cadeia, na regra de cadeia), e
-- ninguém se vê na própria linha. Sem nada nas duas listas, não sai.
create or replace function public.absenteismo_resumo_pegar(p_segredo text, p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_local timestamp := p_agora at time zone 'America/Sao_Paulo';
  v_hoje date := (p_agora at time zone 'America/Sao_Paulo')::date;
  v_dia date;
  v_slot timestamptz;
  v_ini timestamptz;
  v_out jsonb := '[]'::jsonb;
  v_id uuid;
  v_sinal integer;
  v_aus integer;
  v_users uuid[];
  v_para jsonb;
  t record;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_segredo is null
     or p_segredo is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;

  if extract(hour from v_local) >= 18 then
    v_dia := v_hoje; v_slot := (v_dia + time '18:00') at time zone 'America/Sao_Paulo';
  elsif extract(hour from v_local) >= 12 then
    v_dia := v_hoje; v_slot := (v_dia + time '12:00') at time zone 'America/Sao_Paulo';
  else
    -- o das 18:00 de ontem que não saiu
    v_dia := v_hoje - 1; v_slot := (v_dia + time '18:00') at time zone 'America/Sao_Paulo';
  end if;
  v_ini := v_dia::timestamp at time zone 'America/Sao_Paulo';

  for t in
    select distinct r.tenant_id, tn.name as empresa
      from public.absenteismo_email_recipients r
      join public.tenants tn on tn.id = r.tenant_id
     where r.active and r.recebe_resumo
  loop
    select count(*) into v_sinal
      from public.absenteismo_lancamentos l
     where l.tenant_id = t.tenant_id and not coalesce(l.importado, false)
       and l.created_at >= v_ini and l.created_at < v_slot;

    select array_agg(m.user_id) into v_users
      from public.memberships m where m.tenant_id = t.tenant_id and m.is_active;
    select count(*) into v_aus from public.ausencia_no_dia(t.tenant_id, coalesce(v_users, '{}'), v_dia);

    if v_sinal = 0 and v_aus = 0 then
      continue;
    end if;

    v_id := null;
    insert into public.absenteismo_resumos (tenant_id, slot, de, itens)
    values (t.tenant_id, v_slot, v_ini, v_sinal + v_aus)
    on conflict (tenant_id, slot) do nothing
    returning id into v_id;
    if v_id is null then
      continue;  -- este horário já saiu
    end if;

    with recursive
    ausentes as (
      select a.user_id, a.tipo, a.ate from public.ausencia_no_dia(t.tenant_id, coalesce(v_users, '{}'), v_dia) a
    ),
    itens as (
      select l.id, l.user_id, l.snap_unit_id,
             jsonb_build_object(
               'tipoItem', 'sinal', 'id', l.id, 'nome', l.snap_full_name, 'matricula', l.snap_employee_code,
               'setor', l.snap_department_name, 'unidade', l.snap_unit_name,
               'situacao', l.status::text, 'ocorreu', l.occurred_on,
               'inicio', l.start_date, 'fim', l.end_date, 'ausenteAte', l.ausente_ate,
               'parcial', coalesce(l.partial_day, false), 'horaInicio', l.hours_start, 'horaFim', l.hours_end,
               'motivo', l.snap_type_name, 'sinalizadoEm', l.created_at) as j
        from public.absenteismo_lancamentos l
       where l.tenant_id = t.tenant_id and not coalesce(l.importado, false)
         and l.created_at >= v_ini and l.created_at < v_slot
      union all
      select m.user_id, m.user_id, u.unit_id,
             jsonb_build_object(
               'tipoItem', 'ausente', 'id', m.user_id, 'nome', p.full_name, 'matricula', m.employee_code,
               'setor', d.name, 'unidade', un.name, 'tipo', a.tipo, 'ate', a.ate)
        from ausentes a
        join public.memberships m on m.tenant_id = t.tenant_id and m.user_id = a.user_id
        join public.profiles p on p.id = a.user_id
        left join public.departments d on d.id = m.department_id
        left join lateral (
          select mu.unit_id from public.membership_units mu
            join public.units x on x.id = mu.unit_id
           where mu.membership_id = m.id order by x.name limit 1
        ) u on true
        left join public.units un on un.id = u.unit_id
    ),
    cadeia(item_id, uid, passo) as (
      select i.id, m.manager_id, 1
        from itens i
        join public.memberships m on m.tenant_id = t.tenant_id and m.user_id = i.user_id
       where m.manager_id is not null
      union
      select c.item_id, m.manager_id, c.passo + 1
        from cadeia c
        join public.memberships m on m.tenant_id = t.tenant_id and m.user_id = c.uid
       where m.manager_id is not null and c.passo < 15
    ),
    regras as (
      select r.* from public.absenteismo_email_recipients r
       where r.tenant_id = t.tenant_id and r.active and r.recebe_resumo
    ),
    ativos as (
      select m.* from public.memberships m where m.tenant_id = t.tenant_id and m.is_active
    ),
    alvo(user_id, email, nome, item_id, motivo, prioridade) as (
      select a.user_id, null::text, null::text, i.id, 'por estar no nível ' || h.name, 1
        from regras r
        join public.hierarchy_levels h on h.id = r.hierarchy_level_id
        join ativos a on a.hierarchy_level_id = r.hierarchy_level_id
        join itens i on (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'hierarquia' and r.alcance = 'unidade'
         and exists (select 1 from public.membership_units mu
                      where mu.membership_id = a.id and mu.unit_id = i.snap_unit_id)
      union all
      select a.user_id, null, null, i.id, 'por estar no nível ' || h.name, 1
        from regras r
        join public.hierarchy_levels h on h.id = r.hierarchy_level_id
        join ativos a on a.hierarchy_level_id = r.hierarchy_level_id
        join cadeia c on c.uid = a.user_id
        join itens i on i.id = c.item_id and (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'hierarquia' and r.alcance = 'cadeia'
      union all
      select a.user_id, null, null, i.id, 'por ter o cargo ' || p.name, 2
        from regras r
        join public.positions p on p.id = r.position_id
        join ativos a on a.position_id = r.position_id
        join itens i on (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'cargo'
      union all
      select a.user_id, null, null, i.id,
             case r.marca when 'dp' then 'por ser do Departamento Pessoal' else 'por ser da Área de Gente' end, 2
        from regras r
        join ativos a on (r.marca = 'dp' and a.is_hr) or (r.marca = 'gente' and a.is_gente)
        join itens i on (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'marca' and r.marca in ('dp', 'gente')
      union all
      select s.user_id, null, null, i.id, 'por ser da Equipe de Segurança', 2
        from regras r
        join public.seg_equipe s on s.tenant_id = r.tenant_id
        join ativos a on a.user_id = s.user_id
        join itens i on (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'marca' and r.marca = 'seguranca'
      union all
      select r.user_id, null, null, i.id, 'por estar na lista do resumo', 3
        from regras r
        join ativos a on a.user_id = r.user_id
        join itens i on (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'pessoa'
      union all
      select null, lower(btrim(r.email)), r.name, i.id, 'por estar na lista do resumo', 4
        from regras r
        join itens i on (r.unit_id is null or i.snap_unit_id = r.unit_id)
       where r.tipo = 'email' and r.email is not null
    ),
    com_email as (
      select coalesce(x.email, public.email_de_contato(x.user_id)) as email,
             coalesce(pr.full_name, x.nome) as nome, x.item_id, x.motivo, x.prioridade
        from alvo x
        left join public.profiles pr on pr.id = x.user_id
       where not exists (select 1 from itens i where i.id = x.item_id and i.user_id = x.user_id)
    ),
    por_pessoa as (
      select c.email,
             max(c.nome) as nome,
             (array_agg(c.motivo order by c.prioridade, c.motivo))[1] as motivo,
             coalesce(jsonb_agg(distinct i.j) filter (where i.j ->> 'tipoItem' = 'sinal'), '[]'::jsonb) as sinalizados,
             coalesce(jsonb_agg(distinct i.j) filter (where i.j ->> 'tipoItem' = 'ausente'), '[]'::jsonb) as ausentes
        from com_email c
        join itens i on i.id = c.item_id
       where c.email is not null
       group by c.email
    )
    select coalesce(jsonb_agg(jsonb_build_object('email', p.email, 'nome', p.nome, 'motivo', p.motivo,
                                                 'sinalizados', p.sinalizados, 'ausentes', p.ausentes)), '[]'::jsonb)
      into v_para
      from por_pessoa p;

    update public.absenteismo_resumos set destinatarios = jsonb_array_length(v_para) where id = v_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'empresa', t.empresa, 'dia', v_dia, 'ate', v_slot, 'para', v_para));
  end loop;

  return v_out;
end;
$$;

revoke execute on function public.absenteismo_resumo_pegar(text, timestamptz) from public, anon, authenticated;
