-- Absenteísmo não se lança com data futura (LUIZ, 03/12/2026).
--
-- Caso de origem: atestados do DHIEGO lançados em 03/12 com períodos de 24 a
-- 25/12 e 26 a 28/12 (erro de mês), que chegaram ao DP.
--
-- Regra, no fuso de São Paulo:
--   - o dia da ausência e o início nunca depois de hoje;
--   - o término da falta descontada também não: falta é o que já aconteceu. A
--     falta sem término segue com 9999-12-31. Abono e compensação ficam de
--     fora: o abono de parte dos dias de um atestado cobre dias que ainda vêm;
--   - o término de atestado, afastamento e licença PODE passar de hoje: o
--     atestado entregue no 1º dia cobre os dias seguintes, e o afastamento e a
--     licença têm retorno marcado.
--
-- Quando confere: no INSERT; no UPDATE, quando mexe nas datas ou no motivo, ou
-- quando o lançamento anda para o DP ou é aprovado (o reprovado com data
-- errada não volta ao DP sem corrigir). Cancelar e reprovar o que já existe
-- continuam livres.

create or replace function public.guard_absenteismo_sem_data_futura()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_conferir boolean;
begin
  if tg_op = 'INSERT' then
    v_conferir := true;
  else
    v_conferir := new.occurred_on is distinct from old.occurred_on
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.snap_kind is distinct from old.snap_kind
      or new.waived is distinct from old.waived
      or (new.status is distinct from old.status and new.status in ('pendente', 'aprovado'));
  end if;
  -- encerrar a falta sem término só mexe no término: o encerramento pela ficha
  -- já recusa dia futuro, e o do desligamento segue a data de desligamento,
  -- que pode ser lançada antes (barrar aqui barraria o desligamento)
  if not v_conferir or new.status = 'cancelado'
     or coalesce(current_setting('app.absenteismo_encerrando', true), '') = 'on' then
    return new;
  end if;

  if new.occurred_on > v_hoje then
    raise exception 'O dia da ausência (%) é depois de hoje. Absenteísmo só se lança para o que já aconteceu.',
      to_char(new.occurred_on, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if new.start_date is not null and new.start_date > v_hoje then
    raise exception 'O início (%) é depois de hoje. Absenteísmo só se lança para o que já aconteceu.',
      to_char(new.start_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if new.snap_kind = 'falta' and not coalesce(new.waived, false) and new.end_date is not null
     and new.end_date <> date '9999-12-31' and new.end_date > v_hoje then
    raise exception 'O término da falta (%) é depois de hoje. Falta só se lança até o dia de hoje.',
      to_char(new.end_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

revoke execute on function public.guard_absenteismo_sem_data_futura() from public, anon, authenticated;

drop trigger if exists trg_absenteismo_sem_data_futura on public.absenteismo_lancamentos;
create trigger trg_absenteismo_sem_data_futura
  before insert or update on public.absenteismo_lancamentos
  for each row execute function public.guard_absenteismo_sem_data_futura();
