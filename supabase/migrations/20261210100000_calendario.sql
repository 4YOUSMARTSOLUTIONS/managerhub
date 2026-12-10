-- Calendário da empresa (LUIZ, 10/12/2026).
--
-- Os eventos e as datas importantes da empresa num lugar só, no lugar da
-- planilha "CALENDÁRIO ANUAL". Não é para as reuniões do dia a dia: essas ficam
-- em Reuniões e Salas. Decisões dele:
--   * módulo próprio; o que já existe no sistema entra sozinho, sem digitar de
--     novo: feriados (Configurações > Feriados, só o tipo feriado; dia não
--     trabalhado fica para depois, quando tiver rotina de conferência), turmas
--     de treinamento e as reuniões marcadas "Mostrar no Calendário";
--   * 8 categorias com cor fixa e legenda;
--   * cadastra quem é da hierarquia Supervisão para cima (e owner/admin);
--     edita e exclui quem cadastrou, e owner/admin;
--   * todos veem;
--   * aviso no sininho na véspera do evento.

-- ── quem cadastra: o nível mínimo da hierarquia ───────────────────────────────
create table public.calendario_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  -- este nível e os acima dele (rank menor ou igual) cadastram eventos
  nivel_minimo_id uuid references public.hierarchy_levels(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.calendario_config enable row level security;
revoke all on table public.calendario_config from public, anon, authenticated;

insert into public.calendario_config (tenant_id, nivel_minimo_id)
select h.tenant_id, h.id from public.hierarchy_levels h
 where public.nome_canonico(h.name) = 'supervisao'
on conflict (tenant_id) do nothing;

-- ── os eventos ────────────────────────────────────────────────────────────────
create table public.calendario_eventos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  titulo text not null,
  categoria text not null,
  descricao text,
  local text,
  inicio date not null,
  fim date not null,
  -- horário só no evento de um dia; sem horário = dia inteiro
  hora_inicio time,
  hora_fim time,
  -- vazio = todas as unidades
  unidades uuid[] not null default '{}',
  -- repete todo ano na mesma data (aniversário de cidade, data comemorativa)
  anual boolean not null default false,
  avisar_vespera boolean not null default true,
  responsavel_id uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  -- rótulo dos Logs do sistema
  label text generated always as (titulo) stored,
  constraint calendario_titulo check (char_length(btrim(titulo)) between 1 and 120),
  constraint calendario_categoria check (categoria in
    ('treinamento', 'reuniao', 'auditoria', 'visita', 'gente', 'seguranca', 'campanha', 'cidade')),
  constraint calendario_descricao check (descricao is null or char_length(descricao) <= 2000),
  constraint calendario_local check (local is null or char_length(local) <= 120),
  constraint calendario_periodo check (fim >= inicio and fim - inicio <= 92),
  constraint calendario_horas check (
    (hora_inicio is null and hora_fim is null)
    or (hora_inicio is not null and inicio = fim and (hora_fim is null or hora_fim > hora_inicio))),
  constraint calendario_anual_curto check (not anual or fim - inicio <= 31)
);
create index calendario_eventos_periodo on public.calendario_eventos (tenant_id, inicio, fim);

alter table public.calendario_eventos enable row level security;
revoke all on table public.calendario_eventos from public, anon, authenticated;
grant select on table public.calendario_eventos to authenticated;
create policy calendario_eventos_select on public.calendario_eventos
  for select to authenticated using (public.is_tenant_member(tenant_id));

create trigger audit_calendario_eventos after insert or delete or update on public.calendario_eventos
  for each row execute function public.audit_trigger();

-- um aviso de véspera por ocorrência (o anual tem uma por ano)
create table public.calendario_avisos (
  evento_id uuid not null references public.calendario_eventos(id) on delete cascade,
  ocorrencia date not null,
  enviado_em timestamptz not null default now(),
  primary key (evento_id, ocorrencia)
);
alter table public.calendario_avisos enable row level security;
revoke all on table public.calendario_avisos from public, anon, authenticated;

-- reunião que aparece no Calendário (as gerais: Kick off, CIPA, OBZ...)
alter table public.meeting_series add column if not exists no_calendario boolean not null default false;

-- ── permissões ────────────────────────────────────────────────────────────────
create or replace function public.calendario_pode_cadastrar(p_tenant uuid)
returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select public.is_super_admin()
      or public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[])
      or exists (
        select 1
          from public.memberships m
          join public.hierarchy_levels h on h.id = m.hierarchy_level_id
          join public.calendario_config c on c.tenant_id = m.tenant_id
          join public.hierarchy_levels minimo on minimo.id = c.nivel_minimo_id
         where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
           and h.rank <= minimo.rank);
$$;
revoke execute on function public.calendario_pode_cadastrar(uuid) from public, anon;

-- edita e exclui quem cadastrou (se ainda pode cadastrar), e owner/admin
create or replace function public.calendario_pode_editar(p_evento uuid)
returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select exists (
    select 1 from public.calendario_eventos e
     where e.id = p_evento
       and (public.is_super_admin()
            or public.has_tenant_role(e.tenant_id, '{owner,admin}'::public.member_role[])
            or (e.created_by = (select auth.uid()) and public.calendario_pode_cadastrar(e.tenant_id))));
$$;
revoke execute on function public.calendario_pode_editar(uuid) from public, anon;

-- ── gravar e excluir ──────────────────────────────────────────────────────────
create or replace function public.calendario_salvar(p_tenant uuid, p_id uuid, p_dados jsonb)
returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_id uuid := p_id;
  v_titulo text := btrim(coalesce(p_dados->>'titulo', ''));
  v_categoria text := p_dados->>'categoria';
  v_inicio date := nullif(p_dados->>'inicio', '')::date;
  v_fim date := coalesce(nullif(p_dados->>'fim', '')::date, nullif(p_dados->>'inicio', '')::date);
  v_hi time := nullif(p_dados->>'hora_inicio', '')::time;
  v_hf time := nullif(p_dados->>'hora_fim', '')::time;
  v_unidades uuid[] := coalesce(array(select jsonb_array_elements_text(coalesce(p_dados->'unidades', '[]'::jsonb))::uuid), '{}');
  v_resp uuid := nullif(p_dados->>'responsavel_id', '')::uuid;
begin
  if p_id is null then
    if not public.calendario_pode_cadastrar(p_tenant) then
      raise exception 'Só a hierarquia de Supervisão para cima cadastra eventos no Calendário';
    end if;
  else
    if not exists (select 1 from public.calendario_eventos where id = p_id and tenant_id = p_tenant) then
      raise exception 'Evento não encontrado';
    end if;
    if not public.calendario_pode_editar(p_id) then
      raise exception 'Só quem cadastrou o evento, um administrador ou o proprietário podem alterá-lo';
    end if;
  end if;

  if v_titulo = '' then raise exception 'Informe o título do evento'; end if;
  if v_categoria is null or v_categoria not in ('treinamento', 'reuniao', 'auditoria', 'visita', 'gente', 'seguranca', 'campanha', 'cidade') then
    raise exception 'Escolha a categoria do evento';
  end if;
  if v_inicio is null then raise exception 'Informe a data do evento'; end if;
  if v_fim < v_inicio then raise exception 'O término não pode ser antes do início'; end if;
  if v_hf is not null and v_hi is null then raise exception 'Informe o horário de início'; end if;
  if v_hi is not null and v_fim <> v_inicio then raise exception 'Evento com horário precisa ser de um dia só'; end if;
  if exists (select 1 from unnest(v_unidades) u
              where not exists (select 1 from public.units x where x.id = u and x.tenant_id = p_tenant)) then
    raise exception 'Unidade de outra empresa';
  end if;
  if v_resp is not null and not exists (
       select 1 from public.memberships m where m.tenant_id = p_tenant and m.user_id = v_resp) then
    raise exception 'O responsável precisa ser da empresa';
  end if;

  if p_id is null then
    insert into public.calendario_eventos (tenant_id, titulo, categoria, descricao, local, inicio, fim,
      hora_inicio, hora_fim, unidades, anual, avisar_vespera, responsavel_id, created_by, updated_by)
    values (p_tenant, v_titulo, v_categoria, nullif(btrim(coalesce(p_dados->>'descricao', '')), ''),
      nullif(btrim(coalesce(p_dados->>'local', '')), ''), v_inicio, v_fim, v_hi, v_hf, v_unidades,
      coalesce((p_dados->>'anual')::boolean, false), coalesce((p_dados->>'avisar_vespera')::boolean, true),
      v_resp, (select auth.uid()), (select auth.uid()))
    returning id into v_id;
  else
    update public.calendario_eventos set
      titulo = v_titulo, categoria = v_categoria,
      descricao = nullif(btrim(coalesce(p_dados->>'descricao', '')), ''),
      local = nullif(btrim(coalesce(p_dados->>'local', '')), ''),
      inicio = v_inicio, fim = v_fim, hora_inicio = v_hi, hora_fim = v_hf, unidades = v_unidades,
      anual = coalesce((p_dados->>'anual')::boolean, false),
      avisar_vespera = coalesce((p_dados->>'avisar_vespera')::boolean, true),
      responsavel_id = v_resp, updated_at = now(), updated_by = (select auth.uid())
     where id = p_id;
    -- mudou a data: o aviso da data nova ainda não saiu
    delete from public.calendario_avisos a where a.evento_id = p_id and a.ocorrencia >= current_date;
  end if;
  return v_id;
end $$;
revoke execute on function public.calendario_salvar(uuid, uuid, jsonb) from public, anon;

create or replace function public.calendario_excluir(p_id uuid)
returns void
language plpgsql security definer set search_path to 'public'
as $$
begin
  if not public.calendario_pode_editar(p_id) then
    raise exception 'Só quem cadastrou o evento, um administrador ou o proprietário podem excluí-lo';
  end if;
  delete from public.calendario_eventos where id = p_id;
end $$;
revoke execute on function public.calendario_excluir(uuid) from public, anon;

-- ── a reunião no Calendário ──────────────────────────────────────────────────
-- Quem edita a reunião decide. Reunião privada nunca aparece.
create or replace function public.reuniao_no_calendario(p_series uuid, p_ligado boolean)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_s record;
begin
  select s.tenant_id, s.owner_user_id, s.created_by, s.is_private into v_s
    from public.meeting_series s where s.id = p_series and s.deleted_at is null;
  if not found or not public.is_tenant_member(v_s.tenant_id) then
    raise exception 'Reunião não encontrada';
  end if;
  if not (public.is_super_admin()
          or public.has_tenant_role(v_s.tenant_id, '{owner,admin}'::public.member_role[])
          or v_s.owner_user_id = (select auth.uid())
          or v_s.created_by = (select auth.uid())) then
    raise exception 'Só o dono da reunião, um administrador ou o proprietário mudam isso';
  end if;
  update public.meeting_series set no_calendario = coalesce(p_ligado, false) and not v_s.is_private
   where id = p_series and no_calendario is distinct from (coalesce(p_ligado, false) and not v_s.is_private);
end $$;
revoke execute on function public.reuniao_no_calendario(uuid, boolean) from public, anon;

-- ── o que o Calendário mostra num período ────────────────────────────────────
-- Eventos (com as ocorrências do anual), feriados, turmas e reuniões marcadas.
create or replace function public.calendario_periodo(p_tenant uuid, p_de date, p_ate date)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_eu uuid := (select auth.uid());
  v_admin boolean;
  v_pode boolean;
begin
  if not public.is_tenant_member(p_tenant) then
    raise exception 'Sem acesso';
  end if;
  if p_ate < p_de or p_ate - p_de > 400 then
    raise exception 'Período inválido';
  end if;
  v_admin := public.is_super_admin() or public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]);
  v_pode := public.calendario_pode_cadastrar(p_tenant);

  return jsonb_build_object(
    'pode_cadastrar', v_pode,
    'eventos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'titulo', o.titulo, 'categoria', o.categoria, 'descricao', o.descricao, 'local', o.local,
        'inicio', o.oc_inicio, 'fim', o.oc_fim, 'inicio_original', o.inicio,
        'hora_inicio', to_char(o.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(o.hora_fim, 'HH24:MI'),
        'unidades', to_jsonb(o.unidades), 'anual', o.anual, 'avisar_vespera', o.avisar_vespera,
        'responsavel_id', o.responsavel_id, 'responsavel', pr.full_name,
        'criado_por', pc.full_name,
        'pode_editar', v_admin or (o.created_by = v_eu and v_pode)
      ) order by o.oc_inicio, o.hora_inicio nulls first, o.titulo)
      from (
        select e.*, e.inicio as oc_inicio, e.fim as oc_fim
          from public.calendario_eventos e
         where e.tenant_id = p_tenant and not e.anual and e.inicio <= p_ate and e.fim >= p_de
        union all
        select e.*, (e.inicio + make_interval(years => y))::date, (e.fim + make_interval(years => y))::date
          from public.calendario_eventos e
          cross join generate_series(0, greatest(0, extract(year from p_ate)::int - extract(year from e.inicio)::int)) y
         where e.tenant_id = p_tenant and e.anual
           and (e.inicio + make_interval(years => y))::date <= p_ate
           and (e.fim + make_interval(years => y))::date >= p_de
      ) o
      left join public.profiles pr on pr.id = o.responsavel_id
      left join public.profiles pc on pc.id = o.created_by
    ), '[]'::jsonb),
    -- feriado (o dia não trabalhado fica para depois)
    'feriados', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'nome', h.name, 'dia', h.day, 'unidade', h.unit_id) order by h.day)
        from public.holidays h
       where h.tenant_id = p_tenant and h.day between p_de and p_ate
         and coalesce(h.tipo, 'feriado') = 'feriado'
    ), '[]'::jsonb),
    'turmas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', coalesce(nullif(btrim(s.name), ''), t.name), 'treinamento', t.name,
        'inicio', (s.starts_at at time zone 'America/Sao_Paulo')::date,
        'fim', coalesce((s.ends_at at time zone 'America/Sao_Paulo')::date, (s.starts_at at time zone 'America/Sao_Paulo')::date),
        'hora', to_char(s.starts_at at time zone 'America/Sao_Paulo', 'HH24:MI'),
        'local', s.location, 'unidade', s.unit_id
      ) order by s.starts_at)
        from public.training_sessions s
        join public.trainings t on t.id = s.training_id
       where s.tenant_id = p_tenant and s.status <> 'cancelada'
         and (s.starts_at at time zone 'America/Sao_Paulo')::date <= p_ate
         and coalesce((s.ends_at at time zone 'America/Sao_Paulo')::date, (s.starts_at at time zone 'America/Sao_Paulo')::date) >= p_de
    ), '[]'::jsonb),
    'reunioes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'serie', s.id, 'nome', s.name,
        'dia', (m.starts_at at time zone 'America/Sao_Paulo')::date,
        'hora', to_char(m.starts_at at time zone 'America/Sao_Paulo', 'HH24:MI'),
        'online', s.is_online,
        'unidades', coalesce((select jsonb_agg(su.unit_id) from public.meeting_series_units su where su.series_id = s.id), '[]'::jsonb)
      ) order by m.starts_at)
        from public.meetings m
        join public.meeting_series s on s.id = m.series_id
       where s.tenant_id = p_tenant and s.no_calendario and not s.is_private and s.deleted_at is null
         and m.status <> 'cancelled'
         and (m.starts_at at time zone 'America/Sao_Paulo')::date between p_de and p_ate
    ), '[]'::jsonb)
  );
end $$;
revoke execute on function public.calendario_periodo(uuid, date, date) from public, anon;

-- ── aviso no sininho na véspera ──────────────────────────────────────────────
-- Roda de manhã nos dias úteis. Na sexta, avisa o sábado, o domingo e a
-- segunda. Vai para os ativos das unidades do evento (sem unidade = todos).
create or replace function public.calendario_avisar_vespera()
returns integer
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_dow int := extract(isodow from (now() at time zone 'America/Sao_Paulo'))::int;
  v_ate date;
  v_n int := 0;
  r record;
  v_users uuid[];
  v_quando text;
  v_rotulo text;
begin
  if v_dow >= 6 then
    return 0;
  end if;
  v_ate := v_hoje + case when v_dow = 5 then 3 else 1 end;

  for r in
    select o.*
      from (
        select e.*, e.inicio as oc
          from public.calendario_eventos e
         where not e.anual and e.inicio > v_hoje and e.inicio <= v_ate
        union all
        select e.*, (e.inicio + make_interval(years => extract(year from v_hoje)::int - extract(year from e.inicio)::int))::date
          from public.calendario_eventos e
         where e.anual and extract(year from e.inicio) <= extract(year from v_hoje)
        union all
        select e.*, (e.inicio + make_interval(years => extract(year from v_ate)::int - extract(year from e.inicio)::int))::date
          from public.calendario_eventos e
         where e.anual and extract(year from v_ate) > extract(year from v_hoje)
           and extract(year from e.inicio) <= extract(year from v_ate)
      ) o
     where o.avisar_vespera and o.oc > v_hoje and o.oc <= v_ate
       and not exists (select 1 from public.calendario_avisos a where a.evento_id = o.id and a.ocorrencia = o.oc)
  loop
    select coalesce(array_agg(distinct m.user_id), '{}') into v_users
      from public.memberships m
     where m.tenant_id = r.tenant_id and m.is_active
       and (cardinality(r.unidades) = 0
            or exists (select 1 from public.membership_units mu
                        where mu.membership_id = m.id and mu.unit_id = any (r.unidades)));

    v_quando := case when r.oc = v_hoje + 1 then 'Amanhã'
                     else (array['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo'])[extract(isodow from r.oc)::int]
                          || ', ' || to_char(r.oc, 'DD/MM') end;
    v_rotulo := case r.categoria
      when 'treinamento' then 'Treinamento geral' when 'reuniao' then 'Reunião geral'
      when 'auditoria' then 'Auditoria e inventário' when 'visita' then 'Visita'
      when 'gente' then 'Gente e endomarketing' when 'seguranca' then 'Segurança'
      when 'campanha' then 'Campanha e data comemorativa' else 'Aniversário de cidade' end;

    perform public.notify_users_sistema(r.tenant_id, v_users, 'calendario_evento',
      v_quando || ': ' || r.titulo,
      v_rotulo
        || case when r.hora_inicio is not null then ', às ' || to_char(r.hora_inicio, 'HH24:MI') else '' end
        || case when r.local is not null then ', ' || r.local else '' end
        || '. Veja no Calendário.');
    insert into public.calendario_avisos (evento_id, ocorrencia) values (r.id, r.oc) on conflict do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function public.calendario_avisar_vespera() from public, anon, authenticated;

notify pgrst, 'reload schema';
