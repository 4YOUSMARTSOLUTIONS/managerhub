-- Atestado em horas: abonado, descontado ou compensado (LUIZ, 09/12/2026).
--
-- O "Na folha" só existia para falta. No atestado de horas (ex.: das 08:00 às
-- 10:00) a empresa também decide se as horas são abonadas (o padrão, o atestado
-- cobre), descontadas na folha ou compensadas no banco de horas. Atestado de
-- dias inteiros continua abonado, como manda a lei.
--   * tratamento ganha 'desconto', que NÃO é waived (é desconto de verdade);
--   * 'desconto' e o tratamento do atestado só existem no atestado em horas;
--   * a compensação do atestado é waived, como a da falta: entra em Abonos e
--     compensações para o DP lançar o débito no ponto (o aviso já segue waived).

alter table public.absenteismo_lancamentos drop constraint absenteismo_tratamento_valido;
alter table public.absenteismo_lancamentos add constraint absenteismo_tratamento_valido
  check (tratamento = any (array['abono', 'compensacao', 'desconto']));

alter table public.absenteismo_lancamentos drop constraint absenteismo_tratamento_coerente;
alter table public.absenteismo_lancamentos add constraint absenteismo_tratamento_coerente
  check (waived = coalesce(tratamento = any (array['abono', 'compensacao']), false));

-- 'desconto' só no atestado em horas; no atestado, tratamento só em horas
alter table public.absenteismo_lancamentos add constraint absenteismo_desconto_so_no_atestado
  check (tratamento is distinct from 'desconto' or snap_kind = 'atestado');
alter table public.absenteismo_lancamentos add constraint absenteismo_atestado_tratamento_em_horas
  check (snap_kind is distinct from 'atestado' or tratamento is null
         or (partial_day and tratamento = any (array['desconto', 'compensacao'])));

-- o gatilho que acerta waived x tratamento: desconto não é waived
do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.absenteismo_abono_sempre_abonado()'::regprocedure);
  v_novo := replace(v_def, $a$  new.waived := new.tratamento is not null;$a$,
                           $a$  new.waived := coalesce(new.tratamento = any (array['abono', 'compensacao']), false);$a$);
  if v_novo = v_def then raise exception 'âncora do waived'; end if;
  execute v_novo;

  -- o relatório do DP diz o desconto do atestado
  v_def := pg_get_functiondef('public.absenteismo_relatorio(uuid,date,date,uuid[])'::regprocedure);
  v_novo := replace(v_def, $a$case when l.tratamento = 'compensacao' then 'Compensação' when l.waived then 'Abono' else 'Não' end$a$,
                           $a$case when l.tratamento = 'compensacao' then 'Compensação' when l.tratamento = 'desconto' then 'Desconto' when l.waived then 'Abono' else 'Não' end$a$);
  if v_novo = v_def then raise exception 'âncora do relatório'; end if;
  execute v_novo;
end;
$do$;
revoke execute on function public.absenteismo_abono_sempre_abonado() from public, anon, authenticated;

notify pgrst, 'reload schema';
