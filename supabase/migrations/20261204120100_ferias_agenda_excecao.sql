-- A Programação de férias mostra a exceção à regra (LUIZ, 04/12/2026), como já
-- mostra as férias em dobro. Só acrescenta `excecao` a cada item de
-- `ferias_agenda`; o alcance e o resto da função não mudam.

do $patch$
declare
  v_nova text := pg_get_functiondef('public.ferias_agenda(uuid,date,date,uuid[])'::regprocedure);
  a1 text := E'''emDobro'', x.em_dobro,';
  a2 text := 'coalesce(f.em_dobro, false) as em_dobro,';
  a3 text := 'f.start_date, f.end_date, f.abono_dias, f.em_dobro,';
begin
  if position(a1 in v_nova) = 0 or position(a2 in v_nova) = 0 or position(a3 in v_nova) = 0 then
    raise exception 'ferias_agenda mudou: trecho não encontrado';
  end if;
  v_nova := replace(v_nova, a1, E'''emDobro'', x.em_dobro,\n           ''excecao'', x.excecao,');
  v_nova := replace(v_nova, a2, 'coalesce(f.em_dobro, false) as em_dobro, coalesce(f.excecao, false) as excecao,');
  v_nova := replace(v_nova, a3, 'f.start_date, f.end_date, f.abono_dias, f.em_dobro, f.excecao,');
  execute v_nova;
end;
$patch$;

revoke execute on function public.ferias_agenda(uuid, date, date, uuid[]) from public, anon;
grant execute on function public.ferias_agenda(uuid, date, date, uuid[]) to authenticated;
