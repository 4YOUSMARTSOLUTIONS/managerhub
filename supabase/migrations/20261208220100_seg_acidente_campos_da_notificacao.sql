-- Campos da notificação de acidentes que o sistema não guardava (LUIZ, 08/12/2026),
-- vindos da planilha histórica da revenda.
--
--   * potencial de SIF: o evento causou ou podia causar risco de vida ou
--     fatalidade (é potencial, não a classe: um FAI pode ter potencial de SIF);
--   * veículo: se envolveu veículo, qual, e se o acidentado tem direção defensiva;
--   * encaminhado ao hospital.
--
-- E o LTI passa a aceitar os dias "a confirmar" (nulo): o histórico tem LTI sem
-- os dias anotados, que o time completa depois. A tela continua exigindo os dias
-- num lançamento novo; o banco só não recusa mais o vazio.

alter table public.seg_acidentes
  add column potencial_sif text check (potencial_sif in ('risco_de_vida', 'fatalidade')),
  add column com_veiculo boolean not null default false,
  add column veiculo text,
  add column direcao_defensiva boolean,
  add column encaminhado_hospital boolean;

alter table public.seg_acidentes drop constraint seg_acidente_lti_tem_afastamento;
alter table public.seg_acidentes add constraint seg_acidente_lti_tem_afastamento
  check (classe <> 'lti' or dias_afastamento is null or dias_afastamento > 0);

-- Pirâmide: o incidente grave sobe para a camada "Incidentes", junto dos quase
-- acidentes relatados; "Acidente sem afastamento" segue só FAI, MTI e MDI.
create or replace function public.seg_dashboard(p_ano integer, p_unit_ids uuid[] default null::uuid[], p_tipo seg_acidente_tipo default null::seg_acidente_tipo)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_tenant  uuid := public.my_active_tenant();
  v_de      date;
  v_ate     date;
  v_out     jsonb;
  v_restrito jsonb;
begin
  if v_tenant is null or not public.is_tenant_member(v_tenant) then
    raise exception 'Você não tem acesso a esta empresa.';
  end if;

  v_de  := make_date(p_ano, 1, 1);
  v_ate := make_date(p_ano, 12, 31);

  with relatos as (
    select r.*
      from public.seg_relatos r
     where r.tenant_id = v_tenant
       and r.occurred_on between v_de and v_ate
       and (p_unit_ids is null or r.unit_id = any(p_unit_ids) or r.unit_id is null)
  ),
  validos as (
    select * from relatos where status not in ('improcedente', 'duplicado')
  ),
  acidentes as (
    select a.*
      from public.seg_acidentes a
     where a.tenant_id = v_tenant
       and a.occurred_on between v_de and v_ate
       and (p_unit_ids is null or a.snap_unit_id = any(p_unit_ids) or a.snap_unit_id is null) and (p_tipo is null or a.tipo = p_tipo)
  )
  select jsonb_build_object(
    'ano', p_ano,
    'piramide', jsonb_build_object(
      'desvios',    (select count(*) from validos where snap_natureza = 'desvio'),
      'incidentes', (select count(*) from validos where snap_natureza = 'incidente')
                    + (select count(*) from acidentes where classe = 'incidente_grave'),
      'atendimento',(select count(*) from acidentes where classe in ('fai','mti','mdi')),
      'lti',        (select count(*) from acidentes where classe = 'lti'),
      'sif',        (select count(*) from acidentes where classe = 'sif')
    ),
    'relatos', jsonb_build_object(
      'total',        (select count(*) from relatos),
      'validos',      (select count(*) from validos),
      'positivos',    (select count(*) from validos where snap_natureza = 'positivo'),
      'aguardando',   (select count(*) from relatos where status = 'aberto'),
      'improcedentes',(select count(*) from relatos where status = 'improcedente'),
      'duplicados',   (select count(*) from relatos where status = 'duplicado'),
      'triados',      (select count(*) from validos where status in ('triado','tratado')),
      'com_causa',    (select count(*) from validos where status in ('triado','tratado') and causa_id is not null)
    ),
    'acidentes', jsonb_build_object(
      'total',         (select count(*) from acidentes),
      'abertos',       (select count(*) from acidentes where status = 'aberto'),
      'dias_perdidos', (select coalesce(sum(dias_afastamento), 0) from acidentes),
      'com_perdas',       (select count(*) from acidentes where houve_perdas),
      'perdas_valor',     (select coalesce(sum(perdas_valor), 0) from acidentes where houve_perdas),
      'perdas_sem_valor', (select count(*) from acidentes where houve_perdas and perdas_valor is null),
      'por_classe',    (
        select coalesce(jsonb_object_agg(classe, n), '{}'::jsonb)
          from (select classe, count(*) as n from acidentes group by classe) x
      )
    ),
    'mensal', (
      select jsonb_agg(jsonb_build_object(
        'mes', m,
        'desvios',    (select count(*) from validos v where extract(month from v.occurred_on) = m and v.snap_natureza = 'desvio'),
        'incidentes', (select count(*) from validos v where extract(month from v.occurred_on) = m and v.snap_natureza = 'incidente'),
        'positivos',  (select count(*) from validos v where extract(month from v.occurred_on) = m and v.snap_natureza = 'positivo'),
        'acidentes',  (select count(*) from acidentes a where extract(month from a.occurred_on) = m)
      ) order by m)
      from generate_series(1, 12) as m
    ),
    'por_local', (
      select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'relatos', rel, 'acidentes', aci) order by (rel + aci) desc), '[]'::jsonb)
      from (
        select coalesce(l.name, 'Não informado') as nome,
               count(*) filter (where origem = 'relato')   as rel,
               count(*) filter (where origem = 'acidente') as aci
          from (
            select local_id, 'relato'::text as origem from validos
            union all
            select local_id, 'acidente'::text from acidentes
          ) t
          left join public.seg_locais l on l.id = t.local_id
         group by 1
      ) x
    ),
    'por_area', (
      select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'relatos', rel, 'acidentes', aci) order by (rel + aci) desc), '[]'::jsonb)
      from (
        select coalesce(a2.name, 'Não informada') as nome,
               count(*) filter (where origem = 'relato')   as rel,
               count(*) filter (where origem = 'acidente') as aci
          from (
            select area_id, 'relato'::text as origem from validos
            union all
            select area_id, 'acidente'::text from acidentes
          ) t
          left join public.seg_areas a2 on a2.id = t.area_id
         group by 1
      ) x
    ),
    'por_tipo', (
      select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'total', n) order by n desc), '[]'::jsonb)
      from (
        select coalesce(t.name, 'Sem tipo') as nome, count(*) as n
          from validos v
          left join public.seg_tipos_relato t on t.id = v.tipo_id
         group by 1
      ) x
    ),
    'por_causa', (
      select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'relatos', rel, 'acidentes', aci) order by (rel + aci) desc), '[]'::jsonb)
      from (
        select coalesce(c.name, 'Sem causa apontada') as nome,
               count(*) filter (where origem = 'relato')   as rel,
               count(*) filter (where origem = 'acidente') as aci
          from (
            select causa_id, 'relato'::text as origem from validos where status in ('triado','tratado')
            union all
            select causa_id, 'acidente'::text from acidentes
          ) t
          left join public.seg_causas c on c.id = t.causa_id
         group by 1
      ) x
    )
  ) into v_out;

  if public.pode_tratar_seguranca(v_tenant) then
    with relatos as (
      select r.* from public.seg_relatos r
       where r.tenant_id = v_tenant
         and r.occurred_on between v_de and v_ate
         and (p_unit_ids is null or r.unit_id = any(p_unit_ids) or r.unit_id is null)
    ),
    validos as (
      select * from relatos where status not in ('improcedente', 'duplicado')
    ),
    acidentes as (
      select a.* from public.seg_acidentes a
       where a.tenant_id = v_tenant
         and a.occurred_on between v_de and v_ate
         and (p_unit_ids is null or a.snap_unit_id = any(p_unit_ids) or a.snap_unit_id is null) and (p_tipo is null or a.tipo = p_tipo)
    )
    select jsonb_build_object(
      'taxa_tratamento', (
        select case when count(*) = 0 then null
                    else round(100.0 * count(*) filter (where status = 'tratado') / count(*), 1)
               end
          from validos
      ),
      'por_setor', (
        select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'relatos', rel, 'acidentes', aci) order by (rel + aci) desc), '[]'::jsonb)
        from (
          select coalesce(nome, 'Sem setor') as nome,
                 count(*) filter (where origem = 'relato')   as rel,
                 count(*) filter (where origem = 'acidente') as aci
            from (
              select e.snap_department_name as nome, 'relato'::text as origem
                from public.seg_relato_envolvidos e
                join validos v on v.id = e.relato_id
              union all
              select a.snap_department_name, 'acidente'::text from acidentes a
            ) t
           group by 1
        ) x
      ),
      'por_gestor', (
        select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'relatos', rel, 'acidentes', aci) order by (rel + aci) desc), '[]'::jsonb)
        from (
          select coalesce(nome, 'Sem gestor') as nome,
                 count(*) filter (where origem = 'relato')   as rel,
                 count(*) filter (where origem = 'acidente') as aci
            from (
              select e.snap_manager_name as nome, 'relato'::text as origem
                from public.seg_relato_envolvidos e
                join validos v on v.id = e.relato_id
              union all
              select a.snap_manager_name, 'acidente'::text from acidentes a
            ) t
           group by 1
        ) x
      ),
      'causa_por_area', (
        select coalesce(jsonb_agg(jsonb_build_object('area', area, 'causa', causa, 'total', n) order by area, n desc), '[]'::jsonb)
        from (
          select coalesce(a2.name, 'Área não informada') as area,
                 coalesce(c.name, 'Sem causa apontada')  as causa,
                 count(*) as n
            from (
              select area_id, causa_id from validos where status in ('triado','tratado')
              union all
              select area_id, causa_id from acidentes
            ) t
            left join public.seg_areas  a2 on a2.id = t.area_id
            left join public.seg_causas c  on c.id  = t.causa_id
           group by 1, 2
        ) x
      )
    ) into v_restrito;

    v_out := v_out || jsonb_build_object('restrito', v_restrito);
  end if;

  return v_out;
end;
$function$;

revoke execute on function public.seg_dashboard(integer, uuid[], seg_acidente_tipo) from public, anon;

notify pgrst, 'reload schema';
