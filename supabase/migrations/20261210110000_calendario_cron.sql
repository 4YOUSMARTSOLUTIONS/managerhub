-- Aviso de véspera do Calendário (LUIZ, 10/12/2026): dias úteis às 10h de
-- Brasília (13h UTC). Agendado na publicação do módulo; aqui para o histórico.
select cron.unschedule('calendario-vespera') where exists (select 1 from cron.job where jobname = 'calendario-vespera');
select cron.schedule('calendario-vespera', '0 13 * * 1-5', 'select public.calendario_avisar_vespera()');
