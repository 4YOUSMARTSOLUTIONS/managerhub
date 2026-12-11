-- Atestado em horas não gera Entrevista de absenteísmo (LUIZ, 11/12/2026).
--
-- A entrevista é feita no retorno do colaborador. No atestado em horas
-- (partial_day) ele não se afastou do dia, então não há retorno a entrevistar.
--
-- Duas mudanças em absenteismo_entrevistas_gerar:
--   1. o atestado em horas sai da base: não gera entrevista e também não
--      "cobre" o dia de retorno de outra ausência (a do afastamento anterior
--      volta a ser gerada normalmente);
--   2. a pendência que já existir para um atestado em horas (gerada antes desta
--      regra, ou lançamento editado para horas depois) é dispensada com motivo,
--      como já acontece com o lançamento cancelado.

do $do$
declare
  v_def text := pg_get_functiondef('public.absenteismo_entrevistas_gerar(date)'::regprocedure);
  v_ancora_base text := $a$           and l.status in ('pendente', 'aprovado') and t.exige_entrevista
$a$;
  v_ancora_cancelado text := $a$and l.id = e.lancamento_id and l.status = 'cancelado';
$a$;
begin
  if position(v_ancora_base in v_def) = 0 then
    raise exception 'âncora da base não encontrada em absenteismo_entrevistas_gerar';
  end if;
  if position(v_ancora_cancelado in v_def) = 0 then
    raise exception 'âncora do lançamento cancelado não encontrada em absenteismo_entrevistas_gerar';
  end if;

  v_def := replace(v_def, v_ancora_base, v_ancora_base ||
$a$           and not (coalesce(l.snap_kind, t.kind) = 'atestado' and l.partial_day)
$a$);

  v_def := replace(v_def, v_ancora_cancelado, v_ancora_cancelado ||
$a$    update public.absenteismo_entrevistas e
       set status = 'dispensada', motivo_dispensa = 'Atestado em horas não tem entrevista'
      from public.absenteismo_lancamentos l
      join public.absence_types t on t.id = l.absence_type_id
     where e.tenant_id = c.tenant_id and e.status = 'pendente' and l.id = e.lancamento_id
       and coalesce(l.snap_kind, t.kind) = 'atestado' and l.partial_day;
$a$);

  execute v_def;
end;
$do$;

-- a pendência que já existe hoje (gerada antes da regra)
update public.absenteismo_entrevistas e
   set status = 'dispensada', motivo_dispensa = 'Atestado em horas não tem entrevista'
  from public.absenteismo_lancamentos l
  join public.absence_types t on t.id = l.absence_type_id
 where e.status = 'pendente' and l.id = e.lancamento_id
   and coalesce(l.snap_kind, t.kind) = 'atestado' and l.partial_day;

-- helper interno (cron): fora do alcance do app e da chave pública
revoke execute on function public.absenteismo_entrevistas_gerar(date) from public, anon, authenticated;

notify pgrst, 'reload schema';
