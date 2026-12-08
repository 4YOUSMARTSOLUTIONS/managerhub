-- Correção de 20261208100000: o app que está no ar ainda não manda banner_ate
-- nem banner_some_visto. Corrigir um comunicado por ele apagaria a data do
-- banner (ex.: os tamanhos, até 31/12/2026). Quando o campo não vem no pedido,
-- a correção mantém o valor que está gravado.

do $$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.comunicado_salvar(uuid, uuid, jsonb)'::regprocedure);
  v_novo := replace(v_def,
    $a$banner_ate = v_banner_ate, banner_some_visto = v_some_visto,$a$,
    $b$banner_ate = case when p_dados ? 'banner_ate' then v_banner_ate else v_atual.banner_ate end,
      banner_some_visto = case when p_dados ? 'banner_some_visto' then v_some_visto else v_atual.banner_some_visto end,$b$);
  if v_novo = v_def then raise exception 'comunicado_salvar: trecho do banner não encontrado'; end if;
  if (length(v_novo) - length(replace(v_novo, 'p_dados ? ''banner_ate''', ''))) / length('p_dados ? ''banner_ate''') <> 2 then
    raise exception 'comunicado_salvar: esperava trocar os dois updates';
  end if;
  execute v_novo;
end $$;

revoke execute on function public.comunicado_salvar(uuid, uuid, jsonb) from public, anon;
grant execute on function public.comunicado_salvar(uuid, uuid, jsonb) to authenticated;
