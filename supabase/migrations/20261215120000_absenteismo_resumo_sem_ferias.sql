-- O resumo diário de absenteísmo deixa de listar e de contar quem está de férias
-- (LUIZ, 15/12/2026). Férias são programadas, não pedem ação de ninguém, e
-- ocupavam espaço no e-mail: no dia 15/12 eram 7 dos 23 "Ausentes hoje".
--
-- O filtro fica no banco, nos dois pontos que leem `ausencia_no_dia`: a
-- contagem que decide se o resumo sai (sem sinalização, entrevista atrasada
-- nem ausente fora de férias, não há e-mail) e a lista que vai para cada
-- destinatário. O card "Ausentes hoje" e o totalizador por tipo vêm dessa
-- lista, então já saem sem férias. A tela de Absenteísmos não muda.
do $$
declare
  v_def text := pg_get_functiondef('public.absenteismo_resumo_pegar(text, timestamptz)'::regprocedure);
  r record;
begin
  for r in
    select * from (values
      ('select count(*) into v_aus from public.ausencia_no_dia(t.tenant_id, coalesce(v_users, ''{}''), v_dia);',
       'select count(*) into v_aus from public.ausencia_no_dia(t.tenant_id, coalesce(v_users, ''{}''), v_dia) x where x.tipo is distinct from ''ferias'';'),
      ('select a.user_id, a.tipo, a.ate from public.ausencia_no_dia(t.tenant_id, coalesce(v_users, ''{}''), v_dia) a',
       'select a.user_id, a.tipo, a.ate from public.ausencia_no_dia(t.tenant_id, coalesce(v_users, ''{}''), v_dia) a where a.tipo is distinct from ''ferias''')
    ) as v(ancora, novo)
  loop
    if (length(v_def) - length(replace(v_def, r.ancora, ''))) / length(r.ancora) <> 1 then
      raise exception 'âncora não encontrada uma única vez: %', r.ancora;
    end if;
    v_def := replace(v_def, r.ancora, r.novo);
  end loop;
  execute v_def;
end $$;

revoke execute on function public.absenteismo_resumo_pegar(text, timestamptz) from public, anon, authenticated;
grant execute on function public.absenteismo_resumo_pegar(text, timestamptz) to service_role;

notify pgrst, 'reload schema';
