-- Resultados da equipe (LUIZ, 03/12/2026): tela nova em Gestão de pessoas.
--
-- Ela é a soma das metas individuais por equipe, então nasce com a venda de
-- Metas individuais: cada unidade fica com o mesmo estado (ligada, vitrine ou
-- escondida) que já tem para `metas`. Daqui em diante o Painel ADM controla as
-- duas separadamente.
--
-- O acesso por nível também começa igual: quem tem lista de telas com `metas`
-- (nível ou exceção por pessoa) ganha `resultados_equipe` junto. O papel
-- (gestor, Gerencial, DP, proprietário, administrador) é conferido no app.
--
-- Sem tabela nem função nova: os dados vêm das tabelas de metas e de RV, lidos
-- pelo servidor depois de decidir o alcance de quem abre a tela.

insert into public.unit_modules (tenant_id, unit_id, module_key, state)
select um.tenant_id, um.unit_id, 'resultados_equipe', um.state
  from public.unit_modules um
 where um.module_key = 'metas'
on conflict (unit_id, module_key) do nothing;

update public.acesso_telas_nivel
   set modulos = array_append(modulos, 'resultados_equipe')
 where 'metas' = any(modulos) and not ('resultados_equipe' = any(modulos));

update public.acesso_telas_pessoa
   set modulos = array_append(modulos, 'resultados_equipe')
 where modulos is not null and 'metas' = any(modulos) and not ('resultados_equipe' = any(modulos));
