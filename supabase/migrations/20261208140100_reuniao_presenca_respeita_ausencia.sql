-- Reuniões: quem está ausente no dia não pode ter presença (LUIZ, 08/12/2026).
-- Férias, atestado, falta, licença, afastamento e lançamento em aberto contam;
-- ausência de só algumas horas não conta (a pessoa pode estar na reunião).
--
-- A base é a mesma da aba "Ausentes agora" (ausentes_em): ausência efetivada,
-- lançamento aberto ou aguardando o DP e férias aprovadas.

-- 1) Quem, entre p_users, está fora em p_data. Interno.
create or replace function public.ausencia_no_dia(p_tenant uuid, p_users uuid[], p_data date)
 returns table(user_id uuid, tipo text, ate date)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with candidatos as (
    select e.user_id as uid, e.kind::text as tipo, e.start_date as de, e.end_date as ate, 1 as prioridade
      from public.employee_absences e
     where e.tenant_id = p_tenant and e.user_id = any(p_users)
       and e.start_date <= p_data and e.end_date >= p_data
       and not exists (select 1 from public.absenteismo_lancamentos l
                        where l.absence_id = e.id and coalesce(l.partial_day, false))
    union all
    select l.user_id,
           coalesce(l.snap_kind::text, 'a_definir'),
           coalesce(l.start_date, l.ausencia_inicio, l.occurred_on),
           case when l.end_date is not null then l.end_date
                when l.ausente_ate is not null then l.ausente_ate
                when l.falta_continua then date '9999-12-31'
                else coalesce(l.start_date, l.ausencia_inicio, l.occurred_on) end,
           case when l.status = 'pendente' then 2 else 3 end
      from public.absenteismo_lancamentos l
     where l.tenant_id = p_tenant and l.user_id = any(p_users)
       and l.status in ('aberto', 'pendente')
       and not coalesce(l.partial_day, false)
    union all
    select f.user_id, 'ferias', f.start_date, f.end_date, 4
      from public.ferias_solicitacoes f
     where f.tenant_id = p_tenant and f.user_id = any(p_users) and f.status = 'aprovada'
       and f.start_date <= p_data and f.end_date >= p_data
  )
  select distinct on (c.uid) c.uid, c.tipo,
         case when c.ate >= date '9999-01-01' then null else c.ate end
    from candidatos c
   where c.de <= p_data and c.ate >= p_data
   order by c.uid, c.prioridade, c.de;
$function$;

revoke execute on function public.ausencia_no_dia(uuid, uuid[], date) from public, anon, authenticated;

-- 2) O dia da ocorrência, no fuso de São Paulo quando não houver data.
create or replace function public.reuniao_dia_da_ocorrencia(o public.meeting_occurrences)
 returns date
 language sql
 stable
 set search_path to 'public'
as $function$
  select coalesce(o.occurred_on, (coalesce(o.started_at, now()) at time zone 'America/Sao_Paulo')::date);
$function$;

-- 3) Para a tela do registro: quem da lista está fora no dia da reunião.
--    O tipo só aparece para quem já vê a aba "Ausentes agora"; os demais veem "ausente".
create or replace function public.reuniao_ausentes(p_occurrence uuid, p_users uuid[])
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_occ public.meeting_occurrences;
  v_ve_tipo boolean;
begin
  select * into v_occ from public.meeting_occurrences o where o.id = p_occurrence and o.deleted_at is null;
  if v_occ.id is null
     or not exists (select 1 from public.meeting_series s where s.id = v_occ.series_id and public.pode_operar_serie(s)) then
    raise exception 'Você não participa desta reunião' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_users), 0) = 0 then
    return '[]'::jsonb;
  end if;
  if cardinality(p_users) > 1000 then
    raise exception 'Lista de participantes grande demais.';
  end if;

  v_ve_tipo := public.is_super_admin() or exists (
    select 1 from public.memberships m
     where m.tenant_id = v_occ.tenant_id and m.user_id = auth.uid() and m.is_active
       and (m.role in ('owner', 'admin', 'manager', 'team_lead')
            or m.is_hr or coalesce(m.is_gente, false) or m.is_ve_ausentes));

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'userId', a.user_id,
             'tipo', case when v_ve_tipo then a.tipo else 'ausente' end,
             'ate', a.ate))
      from public.ausencia_no_dia(v_occ.tenant_id, p_users, public.reuniao_dia_da_ocorrencia(v_occ)) a
  ), '[]'::jsonb);
end;
$function$;

revoke execute on function public.reuniao_ausentes(uuid, uuid[]) from public, anon;
grant execute on function public.reuniao_ausentes(uuid, uuid[]) to authenticated;

-- 4) A trava: vale para a tela, para o encerramento automático e para escrita direta.
create or replace function public.reuniao_presenca_respeita_ausencia()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_occ public.meeting_occurrences;
begin
  if not coalesce(new.present, false) then
    return new;
  end if;
  select * into v_occ from public.meeting_occurrences o where o.id = new.occurrence_id;
  if v_occ.id is not null and exists (
    select 1 from public.ausencia_no_dia(v_occ.tenant_id, array[new.user_id], public.reuniao_dia_da_ocorrencia(v_occ))
  ) then
    new.present := false;
  end if;
  return new;
end;
$function$;

revoke execute on function public.reuniao_presenca_respeita_ausencia() from public, anon, authenticated;

drop trigger if exists meeting_attendance_respeita_ausencia on public.meeting_attendance;
create trigger meeting_attendance_respeita_ausencia
  before insert or update of present on public.meeting_attendance
  for each row execute function public.reuniao_presenca_respeita_ausencia();

notify pgrst, 'reload schema';
