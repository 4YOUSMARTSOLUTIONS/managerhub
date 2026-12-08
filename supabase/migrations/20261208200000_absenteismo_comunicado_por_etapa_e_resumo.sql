-- Comunicado de absenteísmo por etapa e resumo diário (LUIZ, 08/12/2026).
--
-- O comunicado virou spam: em 30 dias, 238 e-mails para 83 lançamentos, com 32
-- pessoas em cada um (todos os coordenadores e supervisores da unidade, de
-- qualquer área). Decidido:
--   * quem lançou, o gestor imediato e TODA a cadeia acima recebem sempre, as
--     duas etapas (a cadeia entra aqui, fixa, e não mais por regra de nível);
--   * cada regra diz o que a pessoa recebe: o aviso da ausência (não compareceu,
--     continua ausente, motivo informado, cancelado), a decisão do DP (aprovado,
--     reprovado, faltas encerradas) e/ou o resumo diário;
--   * regra nova por marca (DP, Área de Gente, Equipe de Segurança), que segue
--     quem tem a marca, e por pessoa, escolhida pelo cadastro;
--   * resumo às 12:00 e às 18:00 com o que andou no período, um e-mail por
--     pessoa, só quando houve alguma coisa.

-- ------------------------------------------------------------ 1. as regras
alter table public.absenteismo_email_recipients
  add column marca text,
  add column user_id uuid references public.profiles(id) on delete cascade,
  add column recebe_aviso boolean not null default true,
  add column recebe_decisao boolean not null default true,
  add column recebe_resumo boolean not null default false;

alter table public.absenteismo_email_recipients drop constraint absenteismo_dest_tipo;
alter table public.absenteismo_email_recipients add constraint absenteismo_dest_tipo check (
  (tipo = 'email' and email is not null and hierarchy_level_id is null and alcance is null
     and position_id is null and marca is null and user_id is null)
  or (tipo = 'hierarquia' and email is null and hierarchy_level_id is not null
     and alcance in ('cadeia', 'unidade') and position_id is null and marca is null and user_id is null)
  or (tipo = 'cargo' and email is null and position_id is not null and hierarchy_level_id is null
     and alcance is null and marca is null and user_id is null)
  or (tipo = 'marca' and email is null and marca in ('dp', 'gente', 'seguranca')
     and hierarchy_level_id is null and alcance is null and position_id is null and user_id is null)
  or (tipo = 'pessoa' and email is null and user_id is not null and hierarchy_level_id is null
     and alcance is null and position_id is null and marca is null)
);
alter table public.absenteismo_email_recipients
  add constraint absenteismo_dest_alguma_etapa check (recebe_aviso or recebe_decisao or recebe_resumo);

-- ------------------------------------------- 2. quem recebe cada comunicado
-- `p_etapa`: 'aviso', 'decisao' ou 'ambas' (o cancelamento do já aprovado vai a
-- quem recebeu qualquer uma das duas). O padrão 'ambas' mantém quem chama sem a
-- etapa funcionando como antes.
drop function public.absenteismo_destinatarios(uuid);
create function public.absenteismo_destinatarios(p_lancamento uuid, p_etapa text default 'ambas')
returns table(email text, nome text, origem text)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'Sem permissão';
  end if;
  if p_etapa is null or p_etapa not in ('aviso', 'decisao', 'ambas') then
    raise exception 'Etapa inválida: %', p_etapa;
  end if;

  return query
  with recursive
  l as (
    select a.* from public.absenteismo_lancamentos a where a.id = p_lancamento
  ),
  regras as (
    select r.* from public.absenteismo_email_recipients r, l
     where r.tenant_id = l.tenant_id and r.active
       and (r.unit_id is null or r.unit_id = l.snap_unit_id)
       and case p_etapa
             when 'aviso' then r.recebe_aviso
             when 'decisao' then r.recebe_decisao
             else r.recebe_aviso or r.recebe_decisao
           end
  ),
  ativos as (
    select m.* from public.memberships m, l
     where m.tenant_id = l.tenant_id and m.is_active
  ),
  cadeia(user_id, passo) as (
    select m.manager_id, 1
      from public.memberships m, l
     where m.tenant_id = l.tenant_id and m.user_id = l.user_id and m.manager_id is not null
    union
    select m.manager_id, c.passo + 1
      from cadeia c
      join l on true
      join public.memberships m on m.tenant_id = l.tenant_id and m.user_id = c.user_id
     where m.manager_id is not null and c.passo < 15
  ),
  pessoas(user_id, origem, prioridade) as (
    select m.manager_id, 'gestor', 1
      from public.memberships m, l
     where m.tenant_id = l.tenant_id and m.user_id = l.user_id and m.manager_id is not null
    union all
    select l.snap_manager_id, 'gestor', 1 from l where l.snap_manager_id is not null
    union all
    select l.created_by, 'lancou', 2 from l where l.created_by is not null
    union all
    -- toda a cadeia acima, qualquer que seja o nível (LUIZ, 08/12/2026)
    select c.user_id, 'cadeia', 2 from cadeia c
    union all
    select a.user_id, 'hierarquia', 3
      from regras r
      join ativos a on a.hierarchy_level_id = r.hierarchy_level_id
      join cadeia c on c.user_id = a.user_id
     where r.tipo = 'hierarquia' and r.alcance = 'cadeia'
    union all
    select a.user_id, 'hierarquia', 3
      from regras r
      join l on true
      join ativos a on a.hierarchy_level_id = r.hierarchy_level_id
     where r.tipo = 'hierarquia' and r.alcance = 'unidade'
       and exists (select 1 from public.membership_units mu
                    where mu.membership_id = a.id and mu.unit_id = l.snap_unit_id)
    union all
    select a.user_id, 'cargo', 3
      from regras r
      join ativos a on a.position_id = r.position_id
     where r.tipo = 'cargo'
       and (r.unit_id is null or exists (select 1 from public.membership_units mu
                                          where mu.membership_id = a.id and mu.unit_id = r.unit_id))
    union all
    select a.user_id, 'marca', 3
      from regras r
      join ativos a on (r.marca = 'dp' and a.is_hr) or (r.marca = 'gente' and a.is_gente)
     where r.tipo = 'marca'
    union all
    select s.user_id, 'marca', 3
      from regras r
      join public.seg_equipe s on s.tenant_id = r.tenant_id
     where r.tipo = 'marca' and r.marca = 'seguranca'
    union all
    select r.user_id, 'pessoa', 3 from regras r where r.tipo = 'pessoa'
  ),
  validas as (
    select p.user_id, p.origem, p.prioridade
      from pessoas p, l
     where p.user_id is not null
       and p.user_id <> l.user_id
       and not exists (select 1 from public.memberships m
                        where m.tenant_id = l.tenant_id and m.user_id = p.user_id and not m.is_active)
  ),
  todos as (
    select public.email_de_contato(v.user_id) as email, pr.full_name as nome, v.origem, v.prioridade
      from validas v
      join public.profiles pr on pr.id = v.user_id
    union all
    select lower(btrim(r.email)), r.name, 'email', 4
      from regras r
     where r.tipo = 'email' and r.email is not null
  )
  select distinct on (t.email) t.email, t.nome, t.origem
    from todos t
   where t.email is not null
   order by t.email, t.prioridade;
end;
$$;

revoke execute on function public.absenteismo_destinatarios(uuid, text) from public, anon, authenticated;

-- ------------------------------------------ 3. quem cada regra alcança hoje
create or replace function public.absenteismo_alcance_das_regras(p_tenant uuid)
returns table(regra_id uuid, user_id uuid, nome text, tem_email boolean)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[]) then
    raise exception 'Apenas proprietário, administrador e DP veem os destinatários.' using errcode = '42501';
  end if;

  return query
  with ativos as (
    select m.* from public.memberships m where m.tenant_id = p_tenant and m.is_active
  ),
  alcance(regra_id, user_id) as (
    select r.id, a.user_id
      from public.absenteismo_email_recipients r
      join ativos a on a.hierarchy_level_id = r.hierarchy_level_id
     where r.tenant_id = p_tenant and r.tipo = 'hierarquia'
       and (r.unit_id is null or exists (select 1 from public.membership_units mu
                                          where mu.membership_id = a.id and mu.unit_id = r.unit_id))
    union all
    select r.id, a.user_id
      from public.absenteismo_email_recipients r
      join ativos a on a.position_id = r.position_id
     where r.tenant_id = p_tenant and r.tipo = 'cargo'
       and (r.unit_id is null or exists (select 1 from public.membership_units mu
                                          where mu.membership_id = a.id and mu.unit_id = r.unit_id))
    union all
    select r.id, a.user_id
      from public.absenteismo_email_recipients r
      join ativos a on (r.marca = 'dp' and a.is_hr) or (r.marca = 'gente' and a.is_gente)
     where r.tenant_id = p_tenant and r.tipo = 'marca'
    union all
    select r.id, s.user_id
      from public.absenteismo_email_recipients r
      join public.seg_equipe s on s.tenant_id = r.tenant_id
     where r.tenant_id = p_tenant and r.tipo = 'marca' and r.marca = 'seguranca'
       and exists (select 1 from ativos a where a.user_id = s.user_id)
    union all
    select r.id, r.user_id
      from public.absenteismo_email_recipients r
     where r.tenant_id = p_tenant and r.tipo = 'pessoa'
       and exists (select 1 from ativos a where a.user_id = r.user_id)
    union all
    select distinct null::uuid, a.manager_id
      from ativos a
     where a.manager_id is not null
       and exists (select 1 from ativos g where g.user_id = a.manager_id)
  )
  select x.regra_id, x.user_id, p.full_name, public.email_de_contato(x.user_id) is not null
    from alcance x
    join public.profiles p on p.id = x.user_id;
end;
$$;

revoke execute on function public.absenteismo_alcance_das_regras(uuid) from public, anon;

-- ------------------------------------------------------- 4. o resumo diário
-- Um registro por empresa e horário: é a trava contra mandar o mesmo resumo
-- duas vezes, e o histórico do que saiu. Só o servidor (service role) mexe.
create table public.absenteismo_resumos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  slot timestamptz not null,
  de timestamptz not null,
  criado_em timestamptz not null default now(),
  itens integer not null default 0,
  destinatarios integer not null default 0,
  enviados integer not null default 0,
  erro text,
  unique (tenant_id, slot)
);
alter table public.absenteismo_resumos enable row level security;
revoke all on table public.absenteismo_resumos from public, anon, authenticated;

/**
 * O que cada pessoa recebe no resumo do horário atual (12:00 ou 18:00 de São
 * Paulo). A janela vai do horário anterior até este: 12:00 cobre desde as 18:00
 * da véspera, 18:00 cobre desde as 12:00. Entra todo lançamento que teve algum
 * comunicado na janela, na situação em que está agora.
 *
 * Por pessoa, conforme a regra: nível na unidade (as unidades dela), nível na
 * cadeia (só quem está abaixo), cargo, marca, pessoa e e-mail avulso (todas as
 * unidades, ou a da regra). Ninguém recebe a própria ausência. Empresa sem nada
 * no período não gera resumo. Chamada pelo servidor com o segredo do Vault.
 */
create or replace function public.absenteismo_resumo_pegar(p_segredo text, p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_local timestamp := p_agora at time zone 'America/Sao_Paulo';
  v_dia date := (p_agora at time zone 'America/Sao_Paulo')::date;
  v_slot timestamptz;
  v_de timestamptz;
  v_out jsonb := '[]'::jsonb;
  v_id uuid;
  v_itens integer;
  v_para jsonb;
  t record;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_segredo is null
     or p_segredo is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;

  if extract(hour from v_local) >= 18 then
    v_slot := (v_dia + time '18:00') at time zone 'America/Sao_Paulo';
    v_de := (v_dia + time '12:00') at time zone 'America/Sao_Paulo';
  elsif extract(hour from v_local) >= 12 then
    v_slot := (v_dia + time '12:00') at time zone 'America/Sao_Paulo';
    v_de := ((v_dia - 1) + time '18:00') at time zone 'America/Sao_Paulo';
  else
    v_slot := ((v_dia - 1) + time '18:00') at time zone 'America/Sao_Paulo';
    v_de := ((v_dia - 1) + time '12:00') at time zone 'America/Sao_Paulo';
  end if;

  for t in
    select distinct r.tenant_id, tn.name as empresa
      from public.absenteismo_email_recipients r
      join public.tenants tn on tn.id = r.tenant_id
     where r.active and r.recebe_resumo
  loop
    select count(*) into v_itens
      from public.absenteismo_lancamentos l
     where l.tenant_id = t.tenant_id
       and exists (select 1 from public.absenteismo_emails e
                    where e.lancamento_id = l.id and e.sent_at >= v_de and e.sent_at < v_slot);
    if v_itens = 0 then
      continue;
    end if;

    v_id := null;
    insert into public.absenteismo_resumos (tenant_id, slot, de, itens)
    values (t.tenant_id, v_slot, v_de, v_itens)
    on conflict (tenant_id, slot) do nothing
    returning id into v_id;
    if v_id is null then
      continue;  -- este horário já saiu
    end if;

    with recursive
    itens as (
      select l.id, l.user_id, l.snap_unit_id,
             jsonb_build_object(
               'id', l.id, 'nome', l.snap_full_name, 'matricula', l.snap_employee_code,
               'setor', l.snap_department_name, 'unidade', l.snap_unit_name,
               'situacao', l.status::text, 'ocorreu', l.occurred_on,
               'inicio', l.start_date, 'fim', l.end_date, 'ausenteAte', l.ausente_ate,
               'parcial', coalesce(l.partial_day, false), 'horaInicio', l.hours_start, 'horaFim', l.hours_end,
               'motivo', l.snap_type_name) as j
        from public.absenteismo_lancamentos l
       where l.tenant_id = t.tenant_id
         and exists (select 1 from public.absenteismo_emails e
                      where e.lancamento_id = l.id and e.sent_at >= v_de and e.sent_at < v_slot)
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
             jsonb_agg(distinct i.j) as itens
        from com_email c
        join itens i on i.id = c.item_id
       where c.email is not null
       group by c.email
    )
    select coalesce(jsonb_agg(jsonb_build_object('email', p.email, 'nome', p.nome, 'motivo', p.motivo, 'itens', p.itens)), '[]'::jsonb)
      into v_para
      from por_pessoa p;

    update public.absenteismo_resumos set destinatarios = jsonb_array_length(v_para) where id = v_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'empresa', t.empresa, 'de', v_de, 'ate', v_slot, 'para', v_para));
  end loop;

  return v_out;
end;
$$;

revoke execute on function public.absenteismo_resumo_pegar(text, timestamptz) from public, anon, authenticated;

-- O disparo: o banco chama o servidor, que monta e envia. Às 12:00 e às 18:00
-- de São Paulo (15:00 e 21:00 UTC; o Brasil não tem mais horário de verão).
create or replace function public.absenteismo_resumo_disparar()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_segredo text;
begin
  if not exists (select 1 from public.absenteismo_email_recipients r where r.active and r.recebe_resumo) then
    return;
  end if;
  select s.decrypted_secret into v_segredo from vault.decrypted_secrets s where s.name = 'push_webhook_segredo';
  if v_segredo is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://managerhub.4yousmartsolutions.com.br/api/absenteismo-resumo',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-segredo', v_segredo),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke execute on function public.absenteismo_resumo_disparar() from public, anon, authenticated;

select cron.schedule('absenteismo-resumo', '0 15,21 * * *', 'select public.absenteismo_resumo_disparar();');

notify pgrst, 'reload schema';
