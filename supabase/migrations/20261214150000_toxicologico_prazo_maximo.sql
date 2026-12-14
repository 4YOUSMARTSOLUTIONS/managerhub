-- O toxicológico vale 2 anos e 6 meses a partir da coleta (CTB, art. 148-A), e o sistema
-- passa a recusar vencimento acima disso (14/12/2026, LUIZ).
--
-- No inventário, dois motoristas vieram com o vencimento da CNH (2034 e 2036) no lugar do
-- do exame e apareciam "Em dia". Com a data do exame, o limite é a partir dela; sem a
-- data, a partir de hoje. A trava fica em `seg_toxicologico_gravar`, por onde passa toda
-- gravação. Os dois registros antigos ficam até a Segurança corrigir pelo laudo.
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.seg_toxicologico_gravar(uuid, uuid, date, date, text, uuid)'::regprocedure);
  v_novo := replace(v_def, '  v_depois jsonb;
begin
', '  v_depois jsonb;
  v_limite date := (coalesce(p_data_exame, (now() at time zone ''America/Sao_Paulo'')::date) + interval ''30 months'')::date;
begin
  if p_vencimento > v_limite then
    if p_data_exame is not null then
      raise exception ''O toxicológico vale 2 anos e 6 meses: com o exame em %, o vencimento vai até %.'',
        to_char(p_data_exame, ''DD/MM/YYYY''), to_char(v_limite, ''DD/MM/YYYY'');
    end if;
    raise exception ''O toxicológico vale 2 anos e 6 meses: nem um exame feito hoje passaria de %. Confira se a data não é a da CNH.'',
      to_char(v_limite, ''DD/MM/YYYY'');
  end if;

');
  if v_novo = v_def then raise exception 'âncora de seg_toxicologico_gravar não encontrada'; end if;
  execute v_novo;
end $$;
revoke execute on function public.seg_toxicologico_gravar(uuid, uuid, date, date, text, uuid) from public, anon, authenticated;
