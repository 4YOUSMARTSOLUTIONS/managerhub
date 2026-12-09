-- E-mail fora do alcance da chave pública (09/12/2026), passo 2 de 2.
--
-- A policy `profiles_self_select` libera a LINHA de todo colega da mesma
-- empresa, e o grant de coluna incluía `email`. Com a anon key no navegador,
-- qualquer funcionário lia o e-mail de todos pelo PostgREST: em 09/12/2026, 199
-- dos 315 ativos da Cervantes tinham e-mail PESSOAL cadastrado.
--
-- Mesmo remédio do CPF (ver AGENTS.md): derrubar o SELECT de tabela, o que leva
-- junto os privilégios de coluna, e devolver só as colunas públicas. Quem precisa
-- do e-mail lê pelo servidor: as RPCs de dados pessoais (passo 1) ou o service
-- role depois de checar a permissão (envio de comunicado, convite de reunião,
-- aviso de absenteísmo). O e-mail CORPORATIVO segue no perfil e no diretório de
-- Pessoas, por pessoa_perfil e pessoas_diretorio.
--
-- ORDEM DE PUBLICAÇÃO: aplicar DEPOIS que o código que não lê mais
-- `profiles.email` com a sessão estiver no ar. Antes disso, as telas que ainda
-- pedem a coluna recebem 42501.

revoke select on table public.profiles from anon, authenticated;
grant select (id, full_name, avatar_url, created_at, updated_at)
  on table public.profiles to authenticated;
