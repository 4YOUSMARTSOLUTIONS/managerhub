-- Férias a programar (LUIZ, 03/12/2026).
--
-- O DP precisa da relação de quem tem período aquisitivo com saldo e ainda não
-- programou tudo: o colaborador que pede as próprias férias e não pediu, ou o
-- gestor que programa as do operacional e não lançou. É só a relação: sem
-- botão de aviso e sem lembrete automático, o DP toma as providências.
--
-- Uma linha por período aquisitivo com saldo:
--   - completo: 'aberta', 'a_vencer' ou 'vencida' (a pessoa já pode tirar);
--   - em curso: 'em_curso' (a tela mostra só quando pedem "Todos"), desde que
--     já tenha começado: a folha manda também o próximo, ainda por começar.
-- O saldo já desconta o que a folha registrou como gozado e os pedidos do
-- módulo (solicitada, aprovada, efetivada), como em `ferias_aquisitivos_lote`.
--
-- Alcance igual ao do painel do 13º: owner, admin, DP, Gerencial e Área de
-- Gente veem a empresa; o gestor, a própria cadeia (sem ele mesmo). Fica de
-- fora quem não tira férias (`ferias_sem_ferias`), o desligado e o afastado
-- sem data de retorno. O afastado com retorno fica, com o afastamento ao lado.

create or replace function public.ferias_a_programar(p_tenant uuid, p_unit_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_empresa boolean;
  v_ids uuid[];
begin
  if not public.is_tenant_member(p_tenant) then
    raise exception 'Você não é membro desta empresa.';
  end if;

  v_empresa := public.has_tenant_role(p_tenant, '{owner,admin,hr,manager}'::public.member_role[])
               or public.is_area_de_gente(p_tenant);
  if v_empresa then
    select array_agg(m.user_id) into v_ids
      from public.memberships m
     where m.tenant_id = p_tenant and m.is_active;
  else
    select array_agg(distinct mm.user_id) into v_ids
      from public.my_managed_memberships() mm
     where mm.tenant_id = p_tenant and mm.user_id <> (select auth.uid());
  end if;
  if v_ids is null then
    return '[]'::jsonb;
  end if;

  select array_agg(m.user_id) into v_ids
    from public.memberships m
   where m.tenant_id = p_tenant
     and m.is_active
     and m.admission_date is not null
     and m.user_id = any(v_ids)
     and not public.ferias_sem_ferias(p_tenant, m.user_id)
     and not exists (select 1 from public.employee_absences a
                      where a.tenant_id = p_tenant and a.user_id = m.user_id
                        and a.end_date = date '9999-12-31' and a.start_date <= v_hoje)
     and (p_unit_ids is null or exists (
           select 1 from public.membership_units mu
            where mu.membership_id = m.id and mu.unit_id = any(p_unit_ids)));
  if v_ids is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'userId', m.user_id,
             'nome', p.full_name,
             'matricula', m.employee_code,
             'unidade', (select u.name from public.membership_units mu join public.units u on u.id = mu.unit_id
                          where mu.membership_id = m.id order by u.name limit 1),
             'setor', d.name,
             'gestorId', m.manager_id,
             'gestor', pg.full_name,
             'peloGestor', public.ferias_nivel_bloqueado(p_tenant, m.user_id),
             'aqInicio', l.aq_inicio,
             'aqFim', l.aq_fim,
             'gozarAte', l.concessivo_fim,
             'direito', l.dias_direito,
             'saldo', l.saldo,
             'gozadosFolha', l.gozados_folha,
             'pedidos', l.dias_usados - l.gozados_folha,
             'situacao', l.situacao,
             'afastamento', (
               select jsonb_build_object('situacao', coalesce(ea.motivo, ea.kind::text),
                                         'desde', ea.start_date,
                                         'retorno', nullif(ea.end_date, date '9999-12-31'),
                                         'observacao', ea.note)
                 from public.employee_absences ea
                where ea.tenant_id = p_tenant and ea.user_id = m.user_id
                  and ea.kind in ('afastamento', 'licenca')
                  and v_hoje between ea.start_date and ea.end_date
                order by ea.start_date desc
                limit 1))
             order by l.concessivo_fim, p.full_name, l.aq_inicio)
      from public.ferias_aquisitivos_lote(p_tenant, v_ids, v_hoje) l
      join public.memberships m on m.tenant_id = p_tenant and m.user_id = l.user_id
      join public.profiles p on p.id = m.user_id
      left join public.departments d on d.id = m.department_id
      left join public.profiles pg on pg.id = m.manager_id
     where l.saldo > 0
       and l.situacao in ('em_curso', 'aberta', 'a_vencer', 'vencida')
       -- o relatório da folha já traz o próximo aquisitivo, que nem começou
       and l.aq_inicio <= v_hoje
  ), '[]'::jsonb);
end;
$function$;

revoke execute on function public.ferias_a_programar(uuid, uuid[]) from public, anon;
grant execute on function public.ferias_a_programar(uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
