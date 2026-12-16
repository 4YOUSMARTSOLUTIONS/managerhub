-- O tempo sem uso que encerra a sessão passa a ir até 72 horas (LUIZ,
-- 16/12/2026). Com 8 horas, quem fechava o sistema à noite entrava de novo
-- toda manhã; 72 horas cobrem a noite e o fim de semana. A empresa passa a usar
-- 72 horas para todos, inclusive o Operacional (decisão do LUIZ, ciente do
-- celular compartilhado); o valor é gravado nos dados, não aqui.
alter table public.sessao_config drop constraint sessao_config_minutos_padrao_check;
alter table public.sessao_config add constraint sessao_config_minutos_padrao_check
  check (minutos_padrao >= 5 and minutos_padrao <= 4320);

alter table public.sessao_inatividade_nivel drop constraint sessao_inatividade_nivel_minutos_check;
alter table public.sessao_inatividade_nivel add constraint sessao_inatividade_nivel_minutos_check
  check (minutos >= 5 and minutos <= 4320);

do $$
declare
  f text;
  v_def text;
begin
  foreach f in array array['public.sessao_definir_padrao(uuid,integer)', 'public.sessao_definir_nivel(uuid,uuid,integer)'] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if (length(v_def) - length(replace(v_def, 'p_minutos > 1440', ''))) / length('p_minutos > 1440') <> 1
       or (length(v_def) - length(replace(v_def, 'e 24 horas.', ''))) / length('e 24 horas.') <> 1 then
      raise exception 'âncora não encontrada uma única vez em %', f;
    end if;
    execute replace(replace(v_def, 'p_minutos > 1440', 'p_minutos > 4320'), 'e 24 horas.', 'e 72 horas.');
  end loop;
end $$;

revoke execute on function public.sessao_definir_padrao(uuid, integer) from public, anon;
revoke execute on function public.sessao_definir_nivel(uuid, uuid, integer) from public, anon;

notify pgrst, 'reload schema';
