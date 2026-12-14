-- Diretoria fora do cadastro das reuniões (LUIZ, 14/12/2026).
--
-- O campo "Adicionar por hierarquia" oferecia todos os níveis, e marcar a
-- Diretoria põe os diretores na lista e nos convites da reunião. O nível passa a
-- dizer se entra nesse campo. Quem é da diretoria continua podendo ser escolhido
-- pelo nome, na busca de participantes.
--
-- Fica no nível, e não no nome dentro do código: renomear "Diretoria" ou querer o
-- mesmo para outro nível é mudar um dado.

alter table public.hierarchy_levels
  add column if not exists em_reunioes boolean not null default true;
comment on column public.hierarchy_levels.em_reunioes is
  'O nível aparece em "Adicionar por hierarquia" nas reuniões. Falso: só se escolhe a pessoa pelo nome.';

update public.hierarchy_levels set em_reunioes = false where lower(btrim(name)) = 'diretoria';

-- As duas funções são trocadas pela âncora, para não copiar aqui o corpo inteiro
-- e desfazer sem querer uma mudança feita depois.
do $$
declare
  v_def text;
  a text;
begin
  -- 1. a lista que a tela mostra
  v_def := pg_get_functiondef('public.reuniao_niveis_pessoas()'::regprocedure);
  a := 'where h.tenant_id = ctx.tenant';
  if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then
    raise exception 'âncora de reuniao_niveis_pessoas mudou';
  end if;
  execute replace(v_def, a, a || ' and h.em_reunioes');

  -- 2. ao salvar: uma tela aberta antes desta mudança ainda mandaria a Diretoria
  v_def := pg_get_functiondef('public.save_meeting_series(jsonb)'::regprocedure);
  a := 'where h.tenant_id = v_tenant';
  if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then
    raise exception 'âncora de save_meeting_series mudou';
  end if;
  execute replace(v_def, a, a || ' and h.em_reunioes');
end $$;

-- A ligação que já existia (a RLP). Ninguém sai da lista: os dois diretores já
-- tinham sido tirados dela à mão.
delete from public.meeting_series_niveis n
 using public.hierarchy_levels h
 where h.id = n.hierarchy_level_id and not h.em_reunioes;

revoke execute on function public.reuniao_niveis_pessoas() from public, anon;
revoke execute on function public.save_meeting_series(jsonb) from public, anon;

notify pgrst, 'reload schema';
