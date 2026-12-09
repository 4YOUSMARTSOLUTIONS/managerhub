-- Entrevista de absenteísmo (LUIZ, 09/12/2026).
--
-- A AMBEV pede que o gestor faça, no retorno do colaborador, a "Entrevista de
-- absenteísmo" num formulário do sistema dela (link em absenteismo_config). O
-- Manager HUB não alcança esse sistema: o gestor declara aqui que fez, e o
-- sistema cobra quem não fez.
--
-- Decisões dele:
--  * tipos que exigem: Atestado, Atestado de acompanhamento, Falta sem
--    justificativa e Afastamento (marca por tipo, o DP ajusta);
--  * prazo: 2 dias úteis depois do retorno (sem sábado, domingo e feriado da
--    unidade); passou, fica atrasada;
--  * só ausências que terminam depois da publicação (entrevista_desde; nulo =
--    desligado);
--  * atrasada: lembrete diário ao gestor, aviso ao gestor do gestor e lista no
--    resumo diário de absenteísmo.
--
-- Uma entrevista por RETORNO: se outra ausência que exige entrevista cobre o
-- dia seguinte (sequência de atestados), a entrevista fica para a última.

-- ── configuração ───────────────────────────────────────────────────────────
create table public.absenteismo_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  entrevista_link text,
  -- primeiro dia de retorno que gera entrevista; nulo = recurso desligado
  entrevista_desde date,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  constraint absenteismo_config_link check (entrevista_link is null or entrevista_link ~ '^https://')
);
alter table public.absenteismo_config enable row level security;
revoke all on table public.absenteismo_config from public, anon, authenticated;

insert into public.absenteismo_config (tenant_id, entrevista_link)
select t.id, 'https://dmpeople.com.br/shared-answer-form?form=6245cc036512b39fd0ef0d47&path=interview-form-answer'
  from public.tenants t
 where t.id = '373d5ce2-9c41-4cad-bfe7-24b80616ffa9'
on conflict (tenant_id) do nothing;

-- ── tipos que exigem entrevista ────────────────────────────────────────────
alter table public.absence_types add column exige_entrevista boolean not null default false;
update public.absence_types set exige_entrevista = true
 where tenant_id = '373d5ce2-9c41-4cad-bfe7-24b80616ffa9'
   and name in ('Atestado', 'Atestado de acompanhamento', 'Falta sem justificativa', 'Afastamento');

-- ── as entrevistas ─────────────────────────────────────────────────────────
create table public.absenteismo_entrevistas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  lancamento_id uuid not null unique references public.absenteismo_lancamentos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  gestor_id uuid references public.profiles(id) on delete set null,
  inicio date not null,
  fim date not null,
  retorno_em date not null,
  prazo date not null,
  status text not null default 'pendente',
  realizada_em date,
  marcada_por uuid references public.profiles(id) on delete set null,
  marcada_em timestamptz,
  motivo_dispensa text,
  atraso_avisado_em timestamptz,
  email_aberta_em timestamptz,
  email_atraso_em timestamptz,
  snap_full_name text,
  snap_employee_code text,
  snap_department_name text,
  snap_unit_id uuid,
  snap_unit_name text,
  snap_type_name text,
  snap_gestor_name text,
  created_at timestamptz not null default now(),
  -- o que os Logs do sistema mostram
  label text generated always as ('Entrevista de absenteísmo de ' || coalesce(snap_full_name, 'colaborador')) stored,
  constraint absenteismo_entrevistas_status check (status in ('pendente', 'realizada', 'dispensada')),
  constraint absenteismo_entrevistas_realizada check (status <> 'realizada' or realizada_em is not null)
);
create index absenteismo_entrevistas_gestor on public.absenteismo_entrevistas (gestor_id) where status = 'pendente';
create index absenteismo_entrevistas_retorno on public.absenteismo_entrevistas (tenant_id, retorno_em);
alter table public.absenteismo_entrevistas enable row level security;
revoke all on table public.absenteismo_entrevistas from public, anon, authenticated;

create trigger audit_absenteismo_entrevistas
  after update on public.absenteismo_entrevistas
  for each row execute function public.audit_trigger();

-- ── o prazo: o 2º dia útil depois do retorno ───────────────────────────────
create or replace function public.absenteismo_entrevista_prazo(p_tenant uuid, p_retorno date, p_unidades uuid[])
returns date
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_dia date := p_retorno;
  v_uteis integer := 0;
begin
  while v_uteis < 2 loop
    v_dia := v_dia + 1;
    if extract(isodow from v_dia) < 6
       and not public.feriado_nas_unidades(p_tenant, v_dia, coalesce(p_unidades, '{}'), true) then
      v_uteis := v_uteis + 1;
    end if;
  end loop;
  return v_dia;
end;
$$;

-- ── quem alcança uma entrevista (ver na lista e marcar) ────────────────────
-- o gestor dela, a cadeia acima do colaborador, e DP, Gente, Gerencial,
-- administrador e proprietário (a empresa toda)
create or replace function public.absenteismo_entrevista_alcanca(p_tenant uuid, p_user uuid, p_gestor uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select p_gestor = (select auth.uid())
      or public.manages_user(p_user, p_tenant)
      or exists (select 1 from public.memberships m
                  where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
                    and (m.role in ('owner', 'admin', 'manager') or m.is_hr or m.is_gente));
$$;

-- quem pode MARCAR: o gestor dela, a cadeia acima do colaborador e o DP
-- (Gente e Gerencial fora da cadeia acompanham, mas não registram)
create or replace function public.absenteismo_entrevista_marca(p_tenant uuid, p_user uuid, p_gestor uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select p_gestor = (select auth.uid())
      or public.manages_user(p_user, p_tenant)
      or exists (select 1 from public.memberships m
                  where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
                    and (m.role in ('owner', 'admin') or m.is_hr));
$$;

-- ── a rotina diária: abre as pendências e cobra as atrasadas ───────────────
create or replace function public.absenteismo_entrevistas_gerar(p_hoje date default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date);
  c record;
  r record;
  v_novas integer := 0;
  v_prazo date;
begin
  for c in select * from public.absenteismo_config where entrevista_desde is not null loop

    -- cancelado ou desligado: a pendência é dispensada
    update public.absenteismo_entrevistas e
       set status = 'dispensada', motivo_dispensa = 'Lançamento cancelado'
      from public.absenteismo_lancamentos l
     where e.tenant_id = c.tenant_id and e.status = 'pendente' and l.id = e.lancamento_id and l.status = 'cancelado';
    update public.absenteismo_entrevistas e
       set status = 'dispensada', motivo_dispensa = 'Colaborador desligado'
     where e.tenant_id = c.tenant_id and e.status = 'pendente'
       and not exists (select 1 from public.memberships m
                        where m.tenant_id = e.tenant_id and m.user_id = e.user_id and m.is_active);

    for r in
      with base as (
        select l.*, t.name as tipo_nome,
               coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) as d_inicio,
               case when l.end_date is not null then l.end_date
                    when l.ausente_ate is not null then l.ausente_ate
                    when l.falta_continua then date '9999-12-31'
                    else coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) end as d_fim
          from public.absenteismo_lancamentos l
          join public.absence_types t on t.id = l.absence_type_id
         where l.tenant_id = c.tenant_id and not coalesce(l.importado, false)
           and l.status in ('pendente', 'aprovado') and t.exige_entrevista
      )
      select b.*, m.id as membership_id, m.manager_id, m.employee_code,
             coalesce(m.manager_id, b.created_by) as gestor
        from base b
        join public.memberships m on m.tenant_id = b.tenant_id and m.user_id = b.user_id and m.is_active
       where b.d_fim < date '9999-01-01'
         and b.d_fim + 1 <= v_hoje
         and b.d_fim + 1 >= c.entrevista_desde
         and not exists (select 1 from public.absenteismo_entrevistas e where e.lancamento_id = b.id)
         -- sequência: outra ausência que exige entrevista cobre o dia do retorno
         and not exists (select 1 from base b2
                          where b2.user_id = b.user_id and b2.id <> b.id
                            and b2.d_inicio <= b.d_fim + 1 and b2.d_fim >= b.d_fim + 1)
    loop
      insert into public.absenteismo_entrevistas (
        tenant_id, lancamento_id, user_id, gestor_id, inicio, fim, retorno_em, prazo,
        snap_full_name, snap_employee_code, snap_department_name, snap_unit_id, snap_unit_name,
        snap_type_name, snap_gestor_name)
      values (
        r.tenant_id, r.id, r.user_id, r.gestor, r.d_inicio, r.d_fim, r.d_fim + 1,
        public.absenteismo_entrevista_prazo(r.tenant_id, r.d_fim + 1,
          array(select mu.unit_id from public.membership_units mu where mu.membership_id = r.membership_id)),
        r.snap_full_name, coalesce(r.employee_code, r.snap_employee_code), r.snap_department_name,
        r.snap_unit_id, r.snap_unit_name, r.tipo_nome,
        (select full_name from public.profiles where id = r.gestor))
      on conflict (lancamento_id) do nothing
      returning prazo into v_prazo;
      if found then
        v_novas := v_novas + 1;
      end if;
      -- a que já nasce atrasada (efetivada depois do prazo) recebe só o aviso de atraso, logo abaixo
      if found and v_prazo >= v_hoje then
        perform public.notify_users_sistema(r.tenant_id, array[r.gestor], 'absenteismo_entrevista',
          'Entrevista de absenteísmo: ' || coalesce(r.snap_full_name, 'colaborador') || ' voltou',
          'Faça a entrevista no sistema da AMBEV e marque como realizada no Manager HUB.');
      end if;
    end loop;

    -- atrasou hoje: avisa o gestor e o gestor do gestor (uma vez)
    for r in
      select e.*, (select m.manager_id from public.memberships m
                    where m.tenant_id = e.tenant_id and m.user_id = e.gestor_id and m.is_active) as superior
        from public.absenteismo_entrevistas e
       where e.tenant_id = c.tenant_id and e.status = 'pendente' and e.prazo < v_hoje and e.atraso_avisado_em is null
    loop
      perform public.notify_users_sistema(r.tenant_id, array[r.gestor_id], 'absenteismo_entrevista_atrasada',
        'Entrevista de absenteísmo atrasada: ' || coalesce(r.snap_full_name, 'colaborador'),
        'O prazo era ' || to_char(r.prazo, 'DD/MM') || '. Faça a entrevista no sistema da AMBEV e marque como realizada.');
      if r.superior is not null and r.superior <> r.gestor_id then
        perform public.notify_users_sistema(r.tenant_id, array[r.superior], 'absenteismo_entrevista_atrasada',
          'Entrevista de absenteísmo atrasada na sua equipe',
          coalesce(r.snap_gestor_name, 'O gestor') || ' ainda não fez a entrevista de ' || coalesce(r.snap_full_name, 'colaborador')
            || ' (prazo ' || to_char(r.prazo, 'DD/MM') || ').');
      end if;
      update public.absenteismo_entrevistas set atraso_avisado_em = now() where id = r.id;
    end loop;

    -- lembrete diário de quem tem atrasada (um aviso por gestor, o de ontem sai)
    delete from public.notifications n
     where n.tenant_id = c.tenant_id and n.type = 'absenteismo_entrevista_lembrete' and not n.is_read;
    for r in
      select e.gestor_id, count(*) as n
        from public.absenteismo_entrevistas e
       where e.tenant_id = c.tenant_id and e.status = 'pendente' and e.prazo < v_hoje
         and e.atraso_avisado_em < now() - interval '20 hours'
         and e.gestor_id is not null
       group by e.gestor_id
    loop
      perform public.notify_users_sistema(c.tenant_id, array[r.gestor_id], 'absenteismo_entrevista_lembrete',
        case when r.n = 1 then 'Você tem 1 entrevista de absenteísmo atrasada'
             else 'Você tem ' || r.n || ' entrevistas de absenteísmo atrasadas' end,
        'Faça no sistema da AMBEV e marque como realizada em Absenteísmos > Entrevistas.');
    end loop;
  end loop;
  return v_novas;
end;
$$;

-- ── os e-mails (a rota /api/absenteismo-entrevistas, chamada pelo cron) ────
create or replace function public.absenteismo_entrevistas_pegar(p_segredo text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_out jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_segredo is null
     or p_segredo is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_webhook_segredo') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;

  perform public.absenteismo_entrevistas_gerar(v_hoje);

  -- uma leitura só e um update só: a pendência que já nasce atrasada (o
  -- gestor efetivou depois do prazo) manda só o e-mail de atraso
  with pend as (
    select e.id, e.email_aberta_em is null as nova, (e.prazo < v_hoje and e.email_atraso_em is null) as atrasou
      from public.absenteismo_entrevistas e
     where e.status = 'pendente'
       and (e.email_aberta_em is null or (e.prazo < v_hoje and e.email_atraso_em is null))
  ),
  marcadas as (
    update public.absenteismo_entrevistas e
       set email_aberta_em = coalesce(e.email_aberta_em, now()),
           email_atraso_em = case when p.atrasou then now() else e.email_atraso_em end
      from pend p
     where e.id = p.id
    returning e.*, p.nova, p.atrasou
  ),
  envios as (
    select tenant_id, id, case when atrasou then 'atrasada' else 'nova' end as tipo, gestor_id as para_id,
           snap_full_name, snap_employee_code, snap_department_name, snap_unit_name,
           snap_type_name, snap_gestor_name, inicio, fim, retorno_em, prazo
      from marcadas
    union all
    select a.tenant_id, a.id, 'atrasada_equipe', m.manager_id,
           a.snap_full_name, a.snap_employee_code, a.snap_department_name, a.snap_unit_name,
           a.snap_type_name, a.snap_gestor_name, a.inicio, a.fim, a.retorno_em, a.prazo
      from marcadas a
      join public.memberships m on m.tenant_id = a.tenant_id and m.user_id = a.gestor_id and m.is_active
     where a.atrasou and m.manager_id is not null and m.manager_id <> a.gestor_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'tipo', v.tipo,
           'email', public.email_de_contato(v.para_id),
           'para', (select full_name from public.profiles where id = v.para_id),
           'empresa', tn.name,
           'link', cfg.entrevista_link,
           'nome', v.snap_full_name, 'matricula', v.snap_employee_code, 'setor', v.snap_department_name,
           'unidade', v.snap_unit_name, 'motivo', v.snap_type_name, 'gestor', v.snap_gestor_name,
           'inicio', v.inicio, 'fim', v.fim, 'retorno', v.retorno_em, 'prazo', v.prazo)), '[]'::jsonb)
    into v_out
    from envios v
    join public.tenants tn on tn.id = v.tenant_id
    left join public.absenteismo_config cfg on cfg.tenant_id = v.tenant_id
   where v.para_id is not null;

  return (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_out) x where x ->> 'email' is not null);
end;
$$;

create or replace function public.absenteismo_entrevistas_disparar()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_segredo text;
begin
  if not exists (select 1 from public.absenteismo_config where entrevista_desde is not null) then
    return;
  end if;
  select s.decrypted_secret into v_segredo from vault.decrypted_secrets s where s.name = 'push_webhook_segredo';
  if v_segredo is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://managerhub.4yousmartsolutions.com.br/api/absenteismo-entrevistas',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-segredo', v_segredo),
    timeout_milliseconds := 30000
  );
end;
$$;

-- ── a tela: a lista do período e as pendências ─────────────────────────────
create or replace function public.absenteismo_entrevistas_lista(p_tenant uuid, p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_dp boolean;
begin
  if not exists (select 1 from public.memberships m
                  where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active) then
    raise exception 'Você não faz parte desta empresa.';
  end if;
  v_dp := exists (select 1 from public.memberships m
                   where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
                     and (m.role in ('owner', 'admin') or m.is_hr));
  return jsonb_build_object(
    'link', (select entrevista_link from public.absenteismo_config where tenant_id = p_tenant),
    'ligado', (select entrevista_desde is not null from public.absenteismo_config where tenant_id = p_tenant),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'lancamentoId', e.lancamento_id,
               'colaboradorId', e.user_id, 'nome', e.snap_full_name, 'matricula', e.snap_employee_code,
               'setor', e.snap_department_name, 'unidadeId', e.snap_unit_id, 'unidade', e.snap_unit_name,
               'tipo', e.snap_type_name, 'inicio', e.inicio, 'fim', e.fim, 'retorno', e.retorno_em, 'prazo', e.prazo,
               'status', e.status, 'atrasada', e.status = 'pendente' and e.prazo < v_hoje,
               'realizadaEm', e.realizada_em, 'marcadaEm', e.marcada_em,
               'marcadaPor', (select full_name from public.profiles where id = e.marcada_por),
               'noPrazo', e.status = 'realizada' and e.realizada_em <= e.prazo,
               'motivoDispensa', e.motivo_dispensa,
               'gestorId', e.gestor_id, 'gestor', e.snap_gestor_name,
               'souGestor', e.gestor_id = (select auth.uid()),
               'podeMarcar', e.status = 'pendente' and public.absenteismo_entrevista_marca(e.tenant_id, e.user_id, e.gestor_id),
               'podeDesfazer', e.status = 'realizada' and e.marcada_em > now() - interval '7 days'
                                 and (e.marcada_por = (select auth.uid()) or v_dp),
               'podeDispensar', e.status = 'pendente' and v_dp)
             order by e.retorno_em desc, e.snap_full_name)
        from public.absenteismo_entrevistas e
       where e.tenant_id = p_tenant
         and ((e.retorno_em between p_de and p_ate) or e.status = 'pendente')
         and public.absenteismo_entrevista_alcanca(e.tenant_id, e.user_id, e.gestor_id)
    ), '[]'::jsonb));
end;
$$;

-- ── marcar, desfazer, dispensar ────────────────────────────────────────────
create or replace function public.absenteismo_entrevista_registrar(p_id uuid, p_data date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  e public.absenteismo_entrevistas%rowtype;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into e from public.absenteismo_entrevistas where id = p_id for update;
  if not found or not public.absenteismo_entrevista_alcanca(e.tenant_id, e.user_id, e.gestor_id) then
    raise exception 'Entrevista não encontrada.';
  end if;
  if not public.absenteismo_entrevista_marca(e.tenant_id, e.user_id, e.gestor_id) then
    raise exception 'Quem registra a entrevista é o gestor do colaborador, alguém acima dele ou o DP.';
  end if;
  if e.status <> 'pendente' then
    raise exception 'Esta entrevista já foi registrada.';
  end if;
  if p_data is null or p_data > v_hoje then
    raise exception 'Informe a data da entrevista (até hoje).';
  end if;
  if p_data < e.fim then
    raise exception 'A entrevista é feita no retorno: a data não pode ser antes do fim da ausência (%).', to_char(e.fim, 'DD/MM/YYYY');
  end if;
  update public.absenteismo_entrevistas
     set status = 'realizada', realizada_em = p_data, marcada_por = (select auth.uid()), marcada_em = now()
   where id = p_id;
  delete from public.notifications
   where tenant_id = e.tenant_id and user_id = e.gestor_id and not is_read
     and type in ('absenteismo_entrevista', 'absenteismo_entrevista_atrasada')
     and title like '%' || coalesce(e.snap_full_name, '') || '%';
end;
$$;

create or replace function public.absenteismo_entrevista_desfazer(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  e public.absenteismo_entrevistas%rowtype;
begin
  select * into e from public.absenteismo_entrevistas where id = p_id for update;
  if not found or e.status <> 'realizada' then
    raise exception 'Entrevista não encontrada.';
  end if;
  if not (e.marcada_por = (select auth.uid())
          or exists (select 1 from public.memberships m
                      where m.tenant_id = e.tenant_id and m.user_id = (select auth.uid()) and m.is_active
                        and (m.role in ('owner', 'admin') or m.is_hr))) then
    raise exception 'Só quem registrou ou o DP desfazem o registro.';
  end if;
  if e.marcada_em < now() - interval '7 days' then
    raise exception 'O registro tem mais de 7 dias e não pode mais ser desfeito.';
  end if;
  update public.absenteismo_entrevistas
     set status = 'pendente', realizada_em = null, marcada_por = null, marcada_em = null
   where id = p_id;
end;
$$;

create or replace function public.absenteismo_entrevista_dispensar(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  e public.absenteismo_entrevistas%rowtype;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  select * into e from public.absenteismo_entrevistas where id = p_id for update;
  if not found or e.status <> 'pendente' then
    raise exception 'Entrevista não encontrada.';
  end if;
  if not exists (select 1 from public.memberships m
                  where m.tenant_id = e.tenant_id and m.user_id = (select auth.uid()) and m.is_active
                    and (m.role in ('owner', 'admin') or m.is_hr)) then
    raise exception 'Só o DP dispensa uma entrevista.';
  end if;
  if v_motivo is null then
    raise exception 'Conte o motivo da dispensa.';
  end if;
  update public.absenteismo_entrevistas
     set status = 'dispensada', motivo_dispensa = left(v_motivo, 300), marcada_por = (select auth.uid()), marcada_em = now()
   where id = p_id;
end;
$$;

-- ── o link (Configurações > Absenteísmos) ──────────────────────────────────
create or replace function public.absenteismo_entrevista_link_salvar(p_tenant uuid, p_link text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if not exists (select 1 from public.memberships m
                  where m.tenant_id = p_tenant and m.user_id = (select auth.uid()) and m.is_active
                    and (m.role in ('owner', 'admin') or m.is_hr)) then
    raise exception 'Só proprietário, administrador e DP alteram o link.';
  end if;
  if v_link is not null and v_link !~ '^https://' then
    raise exception 'O link precisa começar com https://';
  end if;
  insert into public.absenteismo_config (tenant_id, entrevista_link, updated_at, updated_by)
  values (p_tenant, v_link, now(), (select auth.uid()))
  on conflict (tenant_id) do update
    set entrevista_link = excluded.entrevista_link, updated_at = now(), updated_by = excluded.updated_by;
end;
$$;

-- ── "Para você" no Feed: as minhas pendentes ───────────────────────────────
create or replace function public.minhas_entrevistas_pendentes(p_tenant uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'pendentes', count(*) filter (where e.prazo >= (now() at time zone 'America/Sao_Paulo')::date),
    'atrasadas', count(*) filter (where e.prazo < (now() at time zone 'America/Sao_Paulo')::date))
    from public.absenteismo_entrevistas e
   where e.tenant_id = p_tenant and e.gestor_id = (select auth.uid()) and e.status = 'pendente';
$$;

create or replace function public.inicio_para_voce(p_tenant uuid)
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  partes as (
    select d.due_date
      from public.action_demanda_assignees a
      join public.action_demandas d on d.id = a.demanda_id
     where a.user_id = auth.uid()
       and d.tenant_id = p_tenant
       and a.completed_at is null
       and a.done_requested_at is null
       and d.status in ('open', 'in_progress', 'blocked')
  )
  select jsonb_build_object(
    'acoesAtrasadas', (select count(*) from partes, hoje where partes.due_date < hoje.d),
    'acoesNoPrazo', (select count(*) from partes, hoje where partes.due_date is null or partes.due_date >= hoje.d),
    'comunicadosNaoVistos', (
      select count(*)
        from public.comunicado_destinatarios cd
        join public.comunicados c on c.id = cd.comunicado_id
       where cd.user_id = auth.uid() and cd.tenant_id = p_tenant
         and cd.visto_em is null and c.status = 'enviado'
    ),
    'entrevistas', public.minhas_entrevistas_pendentes(p_tenant)
  );
$$;

-- ── o resumo diário passa a listar as entrevistas atrasadas ────────────────
-- (a função é longa: o corpo atual é ajustado em quatro pontos, conferidos)
do $mig$
declare
  d text := pg_get_functiondef('public.absenteismo_resumo_pegar(text,timestamptz)'::regprocedure);
begin
  d := replace(d, '  v_aus integer;', '  v_aus integer;
  v_ent integer;');
  d := replace(d, '    if v_sinal = 0 and v_aus = 0 then', '    select count(*) into v_ent
      from public.absenteismo_entrevistas e
     where e.tenant_id = t.tenant_id and e.status = ''pendente'' and e.prazo < v_dia;

    if v_sinal = 0 and v_aus = 0 and v_ent = 0 then');
  d := replace(d, 'values (t.tenant_id, v_slot, v_ini, v_sinal + v_aus)', 'values (t.tenant_id, v_slot, v_ini, v_sinal + v_aus + v_ent)');
  d := replace(d, '        left join public.units un on un.id = u.unit_id
    ),', '        left join public.units un on un.id = u.unit_id
      union all
      select e.id, e.user_id, e.snap_unit_id,
             jsonb_build_object(
               ''tipoItem'', ''entrevista'', ''id'', e.id, ''nome'', e.snap_full_name, ''matricula'', e.snap_employee_code,
               ''setor'', e.snap_department_name, ''unidade'', e.snap_unit_name, ''gestor'', e.snap_gestor_name,
               ''motivo'', e.snap_type_name, ''retorno'', e.retorno_em, ''prazo'', e.prazo)
        from public.absenteismo_entrevistas e
       where e.tenant_id = t.tenant_id and e.status = ''pendente'' and e.prazo < v_dia
    ),');
  d := replace(d, '             coalesce(jsonb_agg(distinct i.j) filter (where i.j ->> ''tipoItem'' = ''ausente''), ''[]''::jsonb) as ausentes', '             coalesce(jsonb_agg(distinct i.j) filter (where i.j ->> ''tipoItem'' = ''ausente''), ''[]''::jsonb) as ausentes,
             coalesce(jsonb_agg(distinct i.j) filter (where i.j ->> ''tipoItem'' = ''entrevista''), ''[]''::jsonb) as entrevistas');
  d := replace(d, '''sinalizados'', p.sinalizados, ''ausentes'', p.ausentes)', '''sinalizados'', p.sinalizados, ''ausentes'', p.ausentes,
                                                 ''entrevistas'', p.entrevistas)');
  if position('v_ent integer' in d) = 0 or position('v_sinal + v_aus + v_ent' in d) = 0
     or position('''tipoItem'', ''entrevista''' in d) = 0 or position('as entrevistas' in d) = 0
     or position('''entrevistas'', p.entrevistas' in d) = 0 or position('v_aus = 0 and v_ent = 0' in d) = 0 then
    raise exception 'resumo: algum ponto do ajuste não casou';
  end if;
  execute d;
end
$mig$;

-- ── rotina diária ──────────────────────────────────────────────────────────
-- 06:50 abre as pendências e cobra as atrasadas; 07:00 sai o e-mail
select cron.schedule('absenteismo-entrevistas-gerar', '50 9 * * *', 'select public.absenteismo_entrevistas_gerar();');
select cron.schedule('absenteismo-entrevistas-email', '0 10 * * *', 'select public.absenteismo_entrevistas_disparar();');

-- ── privilégios ────────────────────────────────────────────────────────────
revoke execute on function public.absenteismo_entrevista_prazo(uuid, date, uuid[]) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevista_alcanca(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevista_marca(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_gerar(date) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_pegar(text) from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_disparar() from public, anon, authenticated;
revoke execute on function public.absenteismo_entrevistas_lista(uuid, date, date) from public, anon;
revoke execute on function public.absenteismo_entrevista_registrar(uuid, date) from public, anon;
revoke execute on function public.absenteismo_entrevista_desfazer(uuid) from public, anon;
revoke execute on function public.absenteismo_entrevista_dispensar(uuid, text) from public, anon;
revoke execute on function public.absenteismo_entrevista_link_salvar(uuid, text) from public, anon;
revoke execute on function public.minhas_entrevistas_pendentes(uuid) from public, anon;
grant execute on function public.absenteismo_entrevistas_pegar(text) to service_role;
grant execute on function public.absenteismo_entrevistas_lista(uuid, date, date) to authenticated;
grant execute on function public.absenteismo_entrevista_registrar(uuid, date) to authenticated;
grant execute on function public.absenteismo_entrevista_desfazer(uuid) to authenticated;
grant execute on function public.absenteismo_entrevista_dispensar(uuid, text) to authenticated;
grant execute on function public.absenteismo_entrevista_link_salvar(uuid, text) to authenticated;
grant execute on function public.minhas_entrevistas_pendentes(uuid) to authenticated;

notify pgrst, 'reload schema';
