-- Absenteísmo: períodos que se cruzam (LUIZ, 01/12/2026)
--
-- Caso real: o VAILDE tinha afastamento aprovado de 20/10 a 18/11, e outro foi
-- lançado de 21/10 a 18/01. Antes da aprovação, a única conferência era o índice
-- do DIA informado (`absenteismo_do_dia_uk`), e os dias eram diferentes. O
-- cruzamento só aparecia quando o DP clicava em Aprovar.
--
-- Uma regra só (`absenteismo_cruzamentos`), usada pela tela, pelo envio ao DP e
-- pela aprovação:
--   * ausência que já vale e lançamento com o DP BLOQUEIAM, e a resposta traz os
--     dias novos;
--   * falta que já vale não é pulada: o documento pode justificá-la, então ela
--     precisa ser cancelada antes;
--   * em aberto, reprovado, ausência de horas e férias aprovadas só AVISAM;
--   * ausência de horas não ocupa o dia: nada a bloqueia.
--
-- E o dia informado passa a acompanhar a correção do período.

-- ---------------------------------------------------------------- helpers

-- Os dias do intervalo que já estão em outra ausência ou com o DP.
create or replace function public.absenteismo_dias_ocupados(
  p_tenant uuid, p_user uuid, p_inicio date, p_fim date, p_excluir uuid)
returns datemultirange
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(range_agg(d.r), '{}'::datemultirange)
    from (
      select daterange(e.start_date, e.end_date, '[]') as r
        from public.employee_absences e
       where e.tenant_id = p_tenant and e.user_id = p_user
      union all
      select daterange(l.ausencia_inicio, l.end_date, '[]')
        from public.absenteismo_lancamentos l
       where l.tenant_id = p_tenant and l.user_id = p_user
         and l.status = 'pendente' and not l.partial_day
         and l.id is distinct from p_excluir
    ) d
   where d.r && daterange(p_inicio, p_fim, '[]');
$$;

revoke execute on function public.absenteismo_dias_ocupados(uuid, uuid, date, date, uuid) from public, anon, authenticated;

-- "de 20/10/2026 a 18/11/2026", "em 24/11/2026" ou "desde 20/10/2026, sem data de término"
create or replace function public.absenteismo_por_extenso(p_inicio date, p_fim date)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_fim = date '9999-12-31' then 'desde ' || to_char(p_inicio, 'DD/MM/YYYY') || ', sem data de término'
    when p_fim = p_inicio then 'em ' || to_char(p_inicio, 'DD/MM/YYYY')
    else 'de ' || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY')
  end;
$$;

revoke execute on function public.absenteismo_por_extenso(date, date) from public, anon, authenticated;

/*
 * A regra. `p_inicio` é o primeiro dia de ausência que VALE (ausencia_inicio).
 * p_parcial: o lançamento conferido é de horas. p_falta: é falta comum (não
 * abonada nem compensada); para ela, outra falta no dia é só dia já lançado.
 *
 * Devolve: itens (o que cruza), bloqueia, sugestoes (os dias novos; fim nulo =
 * sem término), cruza, orientacao (para quem lança) e orientacaoDp.
 * Só motivo, datas, situação e autor: nenhum dado médico.
 */
create or replace function public.absenteismo_cruzamentos(
  p_tenant uuid, p_user uuid, p_inicio date, p_fim date,
  p_excluir uuid, p_parcial boolean, p_falta boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_periodo daterange;
  v_itens jsonb;
  v_bloqueia boolean;
  v_ocupado datemultirange;
  v_sugestoes jsonb := '[]'::jsonb;
  v_lista text;
  v_tem_falta boolean;
  v_tem_pendente boolean;
  v_tem_ausencia boolean;
  v_falta_aberta date;
  v_novos text;
  v_n int := 0;
  v_da_falta text;
begin
  if p_inicio is null or p_fim is null or p_fim < p_inicio then
    return jsonb_build_object('itens', '[]'::jsonb, 'bloqueia', false, 'sugestoes', '[]'::jsonb,
                              'cruza', null, 'orientacao', null, 'orientacaoDp', null);
  end if;
  v_periodo := daterange(p_inicio, p_fim, '[]');

  with achados as (
    -- o que já vale no cadastro (aprovado, importado, registro direto, férias)
    select case when e.kind = 'falta' and not p_falta then 'falta' else 'ausencia' end as tipo,
           coalesce(nullif(btrim(l.snap_type_name), ''), case e.kind
             when 'ferias' then 'Férias' when 'licenca' then 'Licença'
             when 'afastamento' then 'Afastamento' when 'atestado' then 'Atestado'
             else 'Falta' end) as nome,
           e.start_date as inicio, e.end_date as fim, l.created_by as autor
      from public.employee_absences e
      left join public.absenteismo_lancamentos l on l.absence_id = e.id
     where e.tenant_id = p_tenant and e.user_id = p_user
       and daterange(e.start_date, e.end_date, '[]') && v_periodo
    union all
    -- os outros lançamentos; o aprovado de dias já entrou acima
    select case when l.partial_day then 'horas' else l.status::text end,
           coalesce(nullif(btrim(l.snap_type_name), ''), 'Ausência sem motivo confirmado'),
           d.inicio, d.fim, l.created_by
      from public.absenteismo_lancamentos l
      cross join lateral (
        select coalesce(l.ausencia_inicio, l.occurred_on) as inicio,
               greatest(coalesce(l.end_date, l.ausente_ate, l.occurred_on),
                        coalesce(l.ausencia_inicio, l.occurred_on)) as fim
      ) d
     where l.tenant_id = p_tenant and l.user_id = p_user
       and l.status <> 'cancelado' and l.absence_id is null
       and l.id is distinct from p_excluir
       and daterange(d.inicio, d.fim, '[]') && v_periodo
    union all
    -- férias aprovadas pelo gestor e ainda não efetivadas
    select 'ferias', 'Férias aprovadas', f.start_date, f.end_date, null::uuid
      from public.ferias_solicitacoes f
     where f.tenant_id = p_tenant and f.user_id = p_user and f.status = 'aprovada'
       and daterange(f.start_date, f.end_date, '[]') && v_periodo
  ), itens as (
    select a.*, (not p_parcial and a.tipo in ('ausencia', 'falta', 'pendente')) as bloqueia
      from achados a
  )
  select coalesce(jsonb_agg(jsonb_build_object(
             'tipo', i.tipo, 'bloqueia', i.bloqueia, 'nome', i.nome, 'inicio', i.inicio,
             'fim', nullif(i.fim, date '9999-12-31'), 'autor', p.full_name)
           order by i.bloqueia desc, i.inicio, i.nome), '[]'::jsonb),
         coalesce(bool_or(i.bloqueia), false),
         range_agg(daterange(i.inicio, i.fim, '[]')) filter (where i.bloqueia and i.tipo in ('ausencia', 'pendente')),
         string_agg(i.nome || ', ' || public.absenteismo_por_extenso(i.inicio, i.fim)
                    || case when i.tipo = 'pendente' then ' (aguardando o DP)' else ' (já vale no cadastro)' end,
                    '; ' order by i.inicio, i.nome) filter (where i.bloqueia),
         coalesce(bool_or(i.bloqueia and i.tipo = 'falta'), false),
         coalesce(bool_or(i.bloqueia and i.tipo = 'pendente'), false),
         coalesce(bool_or(i.bloqueia and i.tipo = 'ausencia'), false),
         min(i.inicio) filter (where i.bloqueia and i.tipo = 'falta' and i.fim = date '9999-12-31')
    into v_itens, v_bloqueia, v_ocupado, v_lista, v_tem_falta, v_tem_pendente, v_tem_ausencia, v_falta_aberta
    from itens i
    left join public.profiles p on p.id = i.autor;

  if not v_bloqueia then
    return jsonb_build_object('itens', v_itens, 'bloqueia', false, 'sugestoes', '[]'::jsonb,
                              'cruza', null, 'orientacao', null, 'orientacaoDp', null);
  end if;

  if v_ocupado is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
               'inicio', s.inicio,
               'fim', nullif(s.fim, date '9999-12-31'),
               'dias', case when s.fim = date '9999-12-31' then null else s.fim - s.inicio + 1 end)
             order by s.inicio), '[]'::jsonb),
           count(*)::int,
           string_agg(public.absenteismo_por_extenso(s.inicio, s.fim), ' e ' order by s.inicio)
      into v_sugestoes, v_n, v_novos
      from (select lower(r) as inicio, upper(r) - 1 as fim
              from unnest(datemultirange(v_periodo) - v_ocupado) r) s;
    v_novos := case
      when v_n = 0 and not v_tem_ausencia then 'Os dias deste lançamento estão todos no outro.'
      when v_n = 0 then 'Todos esses dias já estão lançados.'
      when v_n = 1 then 'Dias novos: ' || v_novos || '.'
      else 'Há dias novos em partes separadas, ' || v_novos || ': é um lançamento para cada parte.'
    end;
  end if;

  if v_tem_falta then
    v_da_falta := case
      when v_falta_aberta is not null and v_falta_aberta < p_inicio
        then 'Para a falta sem data de término, peça ao DP para encerrá-la em ' || to_char(p_inicio - 1, 'DD/MM/YYYY') || '.'
      else 'Se o documento justifica a falta, peça a um administrador ou ao proprietário para cancelá-la antes.'
    end;
  end if;

  return jsonb_build_object(
    'itens', v_itens, 'bloqueia', true, 'sugestoes', v_sugestoes,
    'cruza', 'O período cruza com ' || v_lista || '.',
    'orientacao', concat_ws(' ', v_da_falta, v_novos,
      case when v_tem_pendente then 'Se este lançamento substitui o que está com o DP, peça a reprovação do outro.' end),
    'orientacaoDp', concat_ws(' ',
      case when v_tem_falta and v_falta_aberta is not null and v_falta_aberta < p_inicio
             then 'Encerre a falta sem data de término em ' || to_char(p_inicio - 1, 'DD/MM/YYYY') || ' antes de aprovar.'
           when v_tem_falta
             then 'Se o documento justifica a falta, um administrador ou o proprietário precisa cancelá-la antes da aprovação.' end,
      case when v_tem_pendente then 'Dois lançamentos com o DP cobrem os mesmos dias: reprove um deles antes de aprovar o outro.' end,
      case when v_tem_ausencia then 'Reprove para quem lançou corrigir.' end,
      v_novos));
end $$;

revoke execute on function public.absenteismo_cruzamentos(uuid, uuid, date, date, uuid, boolean, boolean) from public, anon, authenticated;

-- ------------------------------------------------------------ para o app

/*
 * A conferência da tela. Responde a quem pode lançar para a pessoa (a mesma
 * regra do insert) e a quem criou o lançamento que está corrigindo.
 * `jaLancados`: os dias sem comparecer deste lançamento que já estão em outro.
 */
create or replace function public.absenteismo_conferir_periodo(
  p_tenant uuid, p_user uuid, p_inicio date, p_fim date,
  p_excluir uuid default null, p_parcial boolean default false, p_falta boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_de date;
  v_ate date;
  v_autor uuid;
  v_ja jsonb := '[]'::jsonb;
begin
  if p_excluir is not null then
    select l.occurred_on, greatest(coalesce(l.ausente_ate, l.occurred_on), l.occurred_on), l.created_by
      into v_de, v_ate, v_autor
      from public.absenteismo_lancamentos l
     where l.id = p_excluir and l.tenant_id = p_tenant and l.user_id = p_user;
    if not found then
      raise exception 'Lançamento não encontrado.';
    end if;
  end if;

  if not coalesce(
       public.is_tenant_member(p_tenant)
       and (public.manages_user(p_user, p_tenant)
            or public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[])
            or v_autor = (select auth.uid())),
       false) then
    raise exception 'Você só confere ausências de quem está na sua equipe.';
  end if;

  if p_excluir is not null then
    select coalesce(jsonb_agg(jsonb_build_object('inicio', lower(r), 'fim', upper(r) - 1) order by lower(r)), '[]'::jsonb)
      into v_ja
      from unnest(datemultirange(daterange(v_de, v_ate, '[]'))
                  * public.absenteismo_dias_ocupados(p_tenant, p_user, v_de, v_ate, p_excluir)) r;
  end if;

  return public.absenteismo_cruzamentos(p_tenant, p_user, p_inicio, p_fim, p_excluir,
                                        coalesce(p_parcial, false), coalesce(p_falta, false))
         || jsonb_build_object('jaLancados', v_ja);
end $$;

revoke execute on function public.absenteismo_conferir_periodo(uuid, uuid, date, date, uuid, boolean, boolean) from public, anon;
grant execute on function public.absenteismo_conferir_periodo(uuid, uuid, date, date, uuid, boolean, boolean) to authenticated;

-- A fila do DP: { id do lançamento: cruzamento }, só dos que não podem ser aprovados.
create or replace function public.absenteismo_cruzamentos_na_fila(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not coalesce(public.has_tenant_role(p_tenant, '{owner,admin,hr}'::public.member_role[])
                  or public.is_area_de_gente(p_tenant), false) then
    raise exception 'Só o DP e a Área de Gente veem a fila.';
  end if;
  return (
    select coalesce(jsonb_object_agg(l.id, c.dados), '{}'::jsonb)
      from public.absenteismo_lancamentos l
      cross join lateral (
        select public.absenteismo_cruzamentos(l.tenant_id, l.user_id, l.ausencia_inicio, l.end_date, l.id,
                                              l.partial_day, l.snap_kind = 'falta' and not l.waived) as dados
      ) c
     where l.tenant_id = p_tenant and l.status = 'pendente'
       and (c.dados ->> 'bloqueia')::boolean
  );
end $$;

revoke execute on function public.absenteismo_cruzamentos_na_fila(uuid) from public, anon;
grant execute on function public.absenteismo_cruzamentos_na_fila(uuid) to authenticated;

notify pgrst, 'reload schema';
