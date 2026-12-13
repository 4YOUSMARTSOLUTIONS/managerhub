-- O resumo de absenteísmo não sai no domingo (LUIZ, 13/12/2026)
--
-- Nem às 12:00 nem às 18:00. O horário do cron é UTC (15 e 21), no mesmo dia do
-- horário de Brasília, então 1-6 é segunda a sábado aqui também.
--
-- Cada resumo só trazia o que foi lançado no próprio dia. Sem o de domingo, o que
-- se lança no domingo não sairia em nenhum: os de segunda passam a contar desde
-- domingo, e o e-mail mostra a data do que não é do dia.
select cron.schedule('absenteismo-resumo', '0 15,21 * * 1-6', 'select public.absenteismo_resumo_disparar();');

do $$
declare
  v_def text := pg_get_functiondef('public.absenteismo_resumo_pegar(text, timestamptz)'::regprocedure);
  v_de text := '  v_ini := v_dia::timestamp at time zone ''America/Sao_Paulo'';';
begin
  if position(v_de in v_def) = 0 then
    raise exception 'âncora não encontrada em absenteismo_resumo_pegar';
  end if;
  execute replace(v_def, v_de,
$novo$  -- domingo não tem resumo, mesmo que alguém chame fora do cron
  if extract(isodow from v_dia) = 7 then
    return v_out;
  end if;
  -- na segunda, conta desde domingo, que ficou sem resumo
  v_ini := (v_dia - case when extract(isodow from v_dia) = 1 then 1 else 0 end)::timestamp at time zone 'America/Sao_Paulo';$novo$);
end $$;
revoke execute on function public.absenteismo_resumo_pegar(text, timestamptz) from public, anon, authenticated;
grant execute on function public.absenteismo_resumo_pegar(text, timestamptz) to service_role;
