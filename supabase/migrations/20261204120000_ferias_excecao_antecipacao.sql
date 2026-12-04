-- Férias com exceção à regra: antecipação (LUIZ, 04/12/2026).
--
-- Caso de origem: a MAIRA vai tirar férias antes de completar o período
-- aquisitivo, por acordo com a empresa, formalizado por carta e aprovado pelo
-- jurídico. O sistema barrava (a regra "aquisitivo completo antes do gozo").
--
-- Decisões do LUIZ:
--   - só o DP (proprietário, administrador e DP) lança, como as férias em dobro;
--   - a exceção libera SÓ a antecipação; saldo, mínimo de dias, 3 períodos,
--     início de segunda a quinta fora de feriado e vésperas, prazo de
--     concessão, abono e 13º continuam valendo;
--   - motivo e documento (a carta) obrigatórios; o documento só o DP,
--     o proprietário e o administrador abrem (bucket sem policy, o servidor
--     assina o endereço depois de conferir o papel);
--   - a previsão fica marcada para sempre (quem autorizou, quando, por quê).
--
-- Partes:
--   1. colunas da exceção em `ferias_solicitacoes` e o bucket do documento;
--   2. `ferias_validar_periodos` ganha `p_antecipar` e diz quais períodos são
--      antecipados;
--   3. `ferias_lancar` ganha `p_excecao` (motivo e documento) e marca só os
--      períodos que de fato começam antes de o aquisitivo completar;
--   4. `ferias_criar_linhas` grava a exceção; a guarda a torna imutável;
--   5. a ausência efetivada leva "Férias (antecipadas por exceção)".
--
-- Reagendar ou corrigir uma previsão com exceção passa pela regra normal: para
-- mudar as datas mantendo a antecipação, cancela-se e lança-se de novo.

-- 1. Colunas e bucket ------------------------------------------------------------

alter table public.ferias_solicitacoes
  add column if not exists excecao boolean not null default false,
  add column if not exists excecao_motivo text,
  add column if not exists excecao_doc_path text,
  add column if not exists excecao_doc_nome text,
  add column if not exists excecao_por uuid references public.profiles(id),
  add column if not exists excecao_em timestamptz;

alter table public.ferias_solicitacoes drop constraint if exists ferias_excecao_completa;
alter table public.ferias_solicitacoes add constraint ferias_excecao_completa check (
  not excecao or (excecao_motivo is not null and excecao_doc_path is not null
                  and excecao_doc_nome is not null and excecao_por is not null and excecao_em is not null));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ferias-documentos', 'ferias-documentos', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

-- 2. Validação com antecipação ----------------------------------------------------

do $patch$
declare
  v_def text := pg_get_functiondef('public.ferias_validar_periodos(uuid,uuid,jsonb,date,uuid,boolean)'::regprocedure);
  v_nova text;
begin
  v_nova := v_def;
  foreach v_def in array array[
    'p_dobro_ok boolean DEFAULT false)',
    E'    if aq_fim[v_k] >= v_ini[i] then\n      raise exception ''O período aquisitivo de % a % só se completa em %.',
    E'''em_dobro'', v_dobro);'
  ] loop
    if position(v_def in v_nova) = 0 then
      raise exception 'ferias_validar_periodos mudou: trecho não encontrado: %', v_def;
    end if;
  end loop;
  v_nova := replace(v_nova, 'p_dobro_ok boolean DEFAULT false)',
                    'p_dobro_ok boolean DEFAULT false, p_antecipar boolean DEFAULT false)');
  v_nova := replace(v_nova,
    E'    if aq_fim[v_k] >= v_ini[i] then\n      raise exception ''O período aquisitivo de % a % só se completa em %.',
    E'    -- exceção do DP (LUIZ, 04/12/2026): a antecipação passa, marcada no resultado\n'
    || E'    if aq_fim[v_k] >= v_ini[i] and not coalesce(p_antecipar, false) then\n      raise exception ''O período aquisitivo de % a % só se completa em %.');
  v_nova := replace(v_nova, E'''em_dobro'', v_dobro);',
                    E'''em_dobro'', v_dobro, ''antecipada'', aq_fim[v_k] >= v_ini[i]);');
  drop function public.ferias_validar_periodos(uuid, uuid, jsonb, date, uuid, boolean);
  execute v_nova;
end;
$patch$;

revoke execute on function public.ferias_validar_periodos(uuid, uuid, jsonb, date, uuid, boolean, boolean)
  from public, anon, authenticated;

-- 3. Lançamento com exceção ---------------------------------------------------------

do $patch$
declare
  v_def text := pg_get_functiondef('public.ferias_lancar(uuid,uuid,jsonb,date,text)'::regprocedure);
  v_nova text := v_def;
  v_trechos text[] := array[
    'p_justificativa_dobro text DEFAULT NULL::text)',
    E'  v_just text := nullif(btrim(coalesce(p_justificativa_dobro, '''')), '''');\n',
    E'    raise exception ''Só o departamento pessoal lança férias em dobro.'';\n  end if;\n',
    'ferias_validar_periodos(p_tenant, p_user, p_periodos, p_hoje, null, v_just is not null)',
    E'  v_n := public.ferias_criar_linhas('
  ];
  t text;
begin
  foreach t in array v_trechos loop
    if position(t in v_nova) = 0 then
      raise exception 'ferias_lancar mudou: trecho não encontrado: %', t;
    end if;
  end loop;

  v_nova := replace(v_nova, 'p_justificativa_dobro text DEFAULT NULL::text)',
                    'p_justificativa_dobro text DEFAULT NULL::text, p_excecao jsonb DEFAULT NULL::jsonb)');

  v_nova := replace(v_nova,
    E'  v_just text := nullif(btrim(coalesce(p_justificativa_dobro, '''')), '''');\n',
    E'  v_just text := nullif(btrim(coalesce(p_justificativa_dobro, '''')), '''');\n'
    || E'  -- exceção à regra (LUIZ, 04/12/2026): só a antecipação, só o DP, com documento\n'
    || E'  v_excecao boolean := p_excecao is not null and jsonb_typeof(p_excecao) = ''object'';\n'
    || E'  v_exc_motivo text := nullif(btrim(coalesce(p_excecao->>''motivo'', '''')), '''');\n'
    || E'  v_exc_path text := nullif(btrim(coalesce(p_excecao->>''doc_path'', '''')), '''');\n'
    || E'  v_exc_nome text := nullif(btrim(coalesce(p_excecao->>''doc_nome'', '''')), '''');\n');

  v_nova := replace(v_nova,
    E'    raise exception ''Só o departamento pessoal lança férias em dobro.'';\n  end if;\n',
    E'    raise exception ''Só o departamento pessoal lança férias em dobro.'';\n  end if;\n'
    || E'  if v_excecao then\n'
    || E'    if not v_eh_dp then\n'
    || E'      raise exception ''Só o departamento pessoal lança férias com exceção à regra.'';\n'
    || E'    end if;\n'
    || E'    if v_exc_motivo is null then\n'
    || E'      raise exception ''Informe o motivo da exceção à regra.'';\n'
    || E'    end if;\n'
    || E'    if v_exc_path is null or v_exc_nome is null then\n'
    || E'      raise exception ''Anexe o documento que formaliza a exceção.'';\n'
    || E'    end if;\n'
    || E'    if v_exc_path !~ (''^'' || p_tenant::text || ''/'' || p_user::text || ''/[^/]+$'')\n'
    || E'       or not exists (select 1 from storage.objects o\n'
    || E'                       where o.bucket_id = ''ferias-documentos'' and o.name = v_exc_path) then\n'
    || E'      raise exception ''O documento da exceção não chegou ao armazenamento. Anexe de novo.'';\n'
    || E'    end if;\n'
    || E'  end if;\n');

  v_nova := replace(v_nova,
    'ferias_validar_periodos(p_tenant, p_user, p_periodos, p_hoje, null, v_just is not null)',
    'ferias_validar_periodos(p_tenant, p_user, p_periodos, p_hoje, null, v_just is not null, v_excecao)');

  v_nova := replace(v_nova, E'  v_n := public.ferias_criar_linhas(',
    E'  -- a exceção vai só nos períodos que de fato começam antes de o aquisitivo\n'
    || E'  -- completar; sem nenhum, a exceção não é necessária e não se registra\n'
    || E'  if v_excecao then\n'
    || E'    if not exists (select 1 from jsonb_array_elements(v_val) e\n'
    || E'                    where coalesce((e->>''antecipada'')::boolean, false)) then\n'
    || E'      raise exception ''Estas datas não precisam de exceção: o período aquisitivo já estará completo no início das férias. Lance sem marcar a exceção.'';\n'
    || E'    end if;\n'
    || E'    select coalesce(jsonb_agg(\n'
    || E'             case when coalesce((t.e->>''antecipada'')::boolean, false)\n'
    || E'                  then t.e || jsonb_build_object(''excecao'', true, ''excecao_motivo'', v_exc_motivo,\n'
    || E'                                                 ''excecao_doc_path'', v_exc_path, ''excecao_doc_nome'', v_exc_nome)\n'
    || E'                  else t.e end\n'
    || E'             order by t.o), ''[]''::jsonb)\n'
    || E'      into v_val\n'
    || E'      from jsonb_array_elements(v_val) with ordinality as t(e, o);\n'
    || E'  end if;\n\n'
    || E'  v_n := public.ferias_criar_linhas(');

  drop function public.ferias_lancar(uuid, uuid, jsonb, date, text);
  execute v_nova;
end;
$patch$;

revoke execute on function public.ferias_lancar(uuid, uuid, jsonb, date, text, jsonb) from public, anon;
grant execute on function public.ferias_lancar(uuid, uuid, jsonb, date, text, jsonb) to authenticated;

-- 4. Gravação e imutabilidade -------------------------------------------------------

do $patch$
declare
  v_nova text := pg_get_functiondef('public.ferias_criar_linhas(uuid,uuid,jsonb,jsonb,ferias_status,boolean)'::regprocedure);
  a1 text := E'      abono_fora_prazo, decimo_fora_prazo)\n';
  a2 text := E'      coalesce((e->>''decimo_fora_prazo'')::boolean, false));';
begin
  if position(a1 in v_nova) = 0 or position(a2 in v_nova) = 0 then
    raise exception 'ferias_criar_linhas mudou: trecho não encontrado';
  end if;
  v_nova := replace(v_nova, a1,
    E'      abono_fora_prazo, decimo_fora_prazo,\n'
    || E'      excecao, excecao_motivo, excecao_doc_path, excecao_doc_nome, excecao_por, excecao_em)\n');
  v_nova := replace(v_nova, a2,
    E'      coalesce((e->>''decimo_fora_prazo'')::boolean, false),\n'
    || E'      coalesce((e->>''excecao'')::boolean, false),\n'
    || E'      case when coalesce((e->>''excecao'')::boolean, false) then e->>''excecao_motivo'' end,\n'
    || E'      case when coalesce((e->>''excecao'')::boolean, false) then e->>''excecao_doc_path'' end,\n'
    || E'      case when coalesce((e->>''excecao'')::boolean, false) then e->>''excecao_doc_nome'' end,\n'
    || E'      case when coalesce((e->>''excecao'')::boolean, false) then (select auth.uid()) end,\n'
    || E'      case when coalesce((e->>''excecao'')::boolean, false) then now() end);');
  execute v_nova;
end;
$patch$;

revoke execute on function public.ferias_criar_linhas(uuid, uuid, jsonb, jsonb, public.ferias_status, boolean)
  from public, anon, authenticated;

do $patch$
declare
  v_nova text := pg_get_functiondef('public.guard_ferias_solicitacao()'::regprocedure);
  a text := E'begin\n  -- A escolha anual do 13º';
begin
  if position(a in v_nova) = 0 then
    raise exception 'guard_ferias_solicitacao mudou: trecho não encontrado';
  end if;
  v_nova := replace(v_nova, a,
    E'begin\n'
    || E'  -- a exceção à regra fica como foi lançada (LUIZ, 04/12/2026)\n'
    || E'  if new.excecao is distinct from old.excecao\n'
    || E'     or new.excecao_motivo is distinct from old.excecao_motivo\n'
    || E'     or new.excecao_doc_path is distinct from old.excecao_doc_path\n'
    || E'     or new.excecao_doc_nome is distinct from old.excecao_doc_nome\n'
    || E'     or new.excecao_por is distinct from old.excecao_por\n'
    || E'     or new.excecao_em is distinct from old.excecao_em then\n'
    || E'    raise exception ''A exceção à regra fica registrada como foi lançada e não se altera.'';\n'
    || E'  end if;\n\n'
    || E'  -- A escolha anual do 13º');
  execute v_nova;
end;
$patch$;

revoke execute on function public.guard_ferias_solicitacao() from public, anon, authenticated;

-- 5. A ausência efetivada diz que foi antecipada ----------------------------------

do $patch$
declare
  v_nova text := pg_get_functiondef('public.ferias_efetivar(uuid,boolean,text)'::regprocedure);
  a text := E'case when v_l.em_dobro then ''Férias (em dobro)'' else ''Férias'' end';
begin
  if position(a in v_nova) = 0 then
    raise exception 'ferias_efetivar mudou: trecho não encontrado';
  end if;
  v_nova := replace(v_nova, a,
    E'case when v_l.em_dobro then ''Férias (em dobro)'' when v_l.excecao then ''Férias (antecipadas por exceção)'' else ''Férias'' end');
  execute v_nova;
end;
$patch$;

revoke execute on function public.ferias_efetivar(uuid, boolean, text) from public, anon;
grant execute on function public.ferias_efetivar(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
