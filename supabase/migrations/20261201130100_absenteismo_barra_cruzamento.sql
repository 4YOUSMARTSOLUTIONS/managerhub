-- Absenteísmo: barra períodos que se cruzam (LUIZ, 01/12/2026)
--
-- Segunda parte de 20261201130000: o envio ao DP e a aprovação passam a usar
-- `absenteismo_cruzamentos`, e o dia informado acompanha a correção do período.

-- ------------------------------------------------------- dia e período
-- O reprovado está em edição, como o em aberto: o dia é acertado no envio. E o
-- cancelado não pode ficar preso porque o rascunho tinha datas erradas.
alter table public.absenteismo_lancamentos drop constraint absenteismo_periodo_cobre_o_dia;
alter table public.absenteismo_lancamentos add constraint absenteismo_periodo_cobre_o_dia check (
  status in ('aberto', 'reprovado', 'cancelado')
  or start_date is null
  or (occurred_on >= start_date + case when primeiro_dia = 'trabalhou' then 1 else 0 end
      and occurred_on <= end_date)
);

-- ------------------------------------------- envio, separação e aprovação

do $patch$
declare
  v_def text;

  -- troca um trecho que precisa existir exatamente uma vez
  v_de text;
  v_para text;
begin
  -- 1) envio ao DP
  v_def := pg_get_functiondef('public.absenteismo_confirmar(uuid)'::regprocedure);

  v_de := E'  v_adm uuid[];\nbegin';
  v_para := E'  v_adm uuid[];\n  v_cruza jsonb;\nbegin';
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'confirmar: declare'; end if;
  v_def := replace(v_def, v_de, v_para);

  v_de := E'  update public.absenteismo_lancamentos\n     set status = ''pendente'',';
  v_para := E'  -- dois envios ao mesmo tempo para a mesma pessoa não podem passar juntos\n'
         || E'  perform pg_advisory_xact_lock(hashtextextended(''absenteismo:'' || v_l.tenant_id || '':'' || v_l.user_id, 0));\n'
         || E'  v_cruza := public.absenteismo_cruzamentos(v_l.tenant_id, v_l.user_id, v_l.ausencia_inicio, v_l.end_date,\n'
         || E'                                            p_id, v_l.partial_day, v_l.snap_kind = ''falta'' and not v_l.waived);\n'
         || E'  if (v_cruza ->> ''bloqueia'')::boolean then\n'
         || E'    raise exception ''%'', concat_ws('' '', v_cruza ->> ''cruza'', v_cruza ->> ''orientacao'');\n'
         || E'  end if;\n\n' || v_de;
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'confirmar: update'; end if;
  v_def := replace(v_def, v_de, v_para);
  execute v_def;

  -- 2) aprovação do DP
  v_def := pg_get_functiondef('public.absenteismo_decidir(uuid, boolean, text)'::regprocedure);

  v_de := E'  v_c record;\n  v_aus uuid;';
  v_para := E'  v_c record;\n  v_cruza jsonb;\n  v_aus uuid;';
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'decidir: declare'; end if;
  v_def := replace(v_def, v_de, v_para);

  v_de := E'      select e.start_date, e.end_date, e.kind into v_c\n'
       || E'        from public.employee_absences e\n'
       || E'       where e.tenant_id = v_l.tenant_id\n'
       || E'         and e.user_id = v_l.user_id\n'
       || E'         and daterange(e.start_date, e.end_date, ''[]'')\n'
       || E'          && daterange(v_l.ausencia_inicio, v_l.end_date, ''[]'')\n'
       || E'       limit 1;\n'
       || E'      if found then\n'
       || E'        raise exception ''O período de % a % cruza com uma ausência já lançada de % a %. Ajuste as datas ou corrija o período em Configurações, na aba Colaboradores.'',\n'
       || E'          to_char(v_l.ausencia_inicio, ''DD/MM/YYYY''), to_char(v_l.end_date, ''DD/MM/YYYY''),\n'
       || E'          to_char(v_c.start_date, ''DD/MM/YYYY''), to_char(v_c.end_date, ''DD/MM/YYYY'');\n'
       || E'      end if;\n';
  v_para := E'      perform pg_advisory_xact_lock(hashtextextended(''absenteismo:'' || v_l.tenant_id || '':'' || v_l.user_id, 0));\n'
         || E'      v_cruza := public.absenteismo_cruzamentos(v_l.tenant_id, v_l.user_id, v_l.ausencia_inicio, v_l.end_date,\n'
         || E'                                                p_id, false, v_l.snap_kind = ''falta'' and not v_l.waived);\n'
         || E'      if (v_cruza ->> ''bloqueia'')::boolean then\n'
         || E'        raise exception ''%'', concat_ws('' '', v_cruza ->> ''cruza'', v_cruza ->> ''orientacaoDp'');\n'
         || E'      end if;\n';
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'decidir: conferência'; end if;
  v_def := replace(v_def, v_de, v_para);
  execute v_def;

  -- 3) o dia informado acompanha o período, e dia já lançado não vira falta
  v_def := pg_get_functiondef('public.absenteismo_confirmar_e_separar(uuid, date, date, text)'::regprocedure);

  v_de := E'  v_blocos daterange[] := ''{}'';\n';
  v_para := v_de || E'  v_ocupados datemultirange;\n  v_havia_fora boolean;\n';
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'separar: declare'; end if;
  v_def := replace(v_def, v_de, v_para);

  v_de := E'  if v_l.status in (''aberto'', ''reprovado'')\n'
       || E'     and v_l.ausente_ate is not null and v_l.ausente_ate > v_l.occurred_on\n';
  v_para := E'  -- O dia informado acompanha o período (LUIZ, 01/12/2026) quando já está em\n'
         || E'  -- outro registro ou, no reprovado de um dia só, na correção. Fora disso ele\n'
         || E'  -- é um dia sem comparecer, e o período precisa incluí-lo (conferido adiante).\n'
         || E'  if v_l.status in (''aberto'', ''reprovado'')\n'
         || E'     and v_l.start_date is not null and v_l.end_date is not null\n'
         || E'     and v_l.end_date >= v_l.start_date then\n'
         || E'    v_ini := v_l.occurred_on;\n'
         || E'    v_fim := greatest(coalesce(v_l.ausente_ate, v_l.occurred_on), v_l.occurred_on);\n'
         || E'    v_cob_ini := case when v_l.primeiro_dia = ''trabalhou'' then v_l.start_date + 1 else v_l.start_date end;\n'
         || E'    if v_cob_ini <= v_l.end_date\n'
         || E'       and not (v_ini <= v_l.end_date and v_fim >= v_cob_ini)\n'
         || E'       and not (v_l.primeiro_dia = ''trabalhou'' and v_l.start_date between v_ini and v_fim)\n'
         || E'       and ((v_l.status = ''reprovado'' and v_fim = v_ini)\n'
         || E'            or datemultirange(daterange(v_ini, v_fim, ''[]''))\n'
         || E'               <@ public.absenteismo_dias_ocupados(v_l.tenant_id, v_l.user_id, v_ini, v_fim, p_id)) then\n'
         || E'      begin\n'
         || E'        update public.absenteismo_lancamentos\n'
         || E'           set occurred_on = v_cob_ini,\n'
         || E'               ausente_ate = null,\n'
         || E'               note = concat_ws('' '', nullif(btrim(coalesce(note, '''')), ''''),\n'
         || E'                      ''Antes da correção, a ausência tinha sido informada '' || public.absenteismo_por_extenso(v_ini, v_fim) || ''.''),\n'
         || E'               updated_at = now()\n'
         || E'         where id = p_id;\n'
         || E'      exception when unique_violation then\n'
         || E'        raise exception ''Já existe outro lançamento deste colaborador em %. Use esse lançamento, ou cancele-o antes de enviar este.'',\n'
         || E'          to_char(v_cob_ini, ''DD/MM/YYYY'');\n'
         || E'      end;\n'
         || E'      select l.* into v_l from public.absenteismo_lancamentos l where l.id = p_id;\n'
         || E'    end if;\n'
         || E'  end if;\n\n' || v_de;
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'separar: dia'; end if;
  v_def := replace(v_def, v_de, v_para);

  v_de := E'    if cardinality(v_blocos) > 0 then\n';
  v_para := E'    -- dia fora do documento que já está em outro registro não vira falta\n'
         || E'    v_havia_fora := cardinality(v_blocos) > 0;\n'
         || E'    v_ocupados := public.absenteismo_dias_ocupados(v_l.tenant_id, v_l.user_id, v_ini, v_fim, p_id);\n'
         || E'    select coalesce(array_agg(r order by r), ''{}'') into v_blocos\n'
         || E'      from unnest(v_blocos) b cross join lateral unnest(datemultirange(b) - v_ocupados) r;\n\n'
         || E'    if v_havia_fora and cardinality(v_blocos) = 0 then\n'
         || E'      begin\n'
         || E'        update public.absenteismo_lancamentos\n'
         || E'           set occurred_on = greatest(v_ini, v_cob_ini),\n'
         || E'               ausente_ate = least(v_fim, v_l.end_date),\n'
         || E'               note = concat_ws('' '', nullif(btrim(coalesce(note, '''')), ''''),\n'
         || E'                      ''Sem comparecer '' || public.absenteismo_por_extenso(v_ini, v_fim)\n'
         || E'                        || ''. Os dias fora do documento já estavam em outro lançamento.''),\n'
         || E'               updated_at = now()\n'
         || E'         where id = p_id;\n'
         || E'      exception when unique_violation then\n'
         || E'        raise exception ''Já existe outro lançamento deste colaborador em %. Use esse lançamento, ou cancele-o antes de enviar este.'',\n'
         || E'          to_char(greatest(v_ini, v_cob_ini), ''DD/MM/YYYY'');\n'
         || E'      end;\n'
         || E'    end if;\n\n' || v_de;
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then raise exception 'separar: blocos'; end if;
  v_def := replace(v_def, v_de, v_para);
  execute v_def;
end $patch$;

-- create or replace preserva os grants, mas a regra do AGENTS.md é terminar com eles
revoke execute on function public.absenteismo_confirmar(uuid) from public, anon;
revoke execute on function public.absenteismo_decidir(uuid, boolean, text) from public, anon;
revoke execute on function public.absenteismo_confirmar_e_separar(uuid, date, date, text) from public, anon;

notify pgrst, 'reload schema';
