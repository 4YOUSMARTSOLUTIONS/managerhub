-- Liga a passagem das ações no desligamento (a função está em 20261214120000).
-- Separado porque o e-mail `transferencia` precisa do app novo no ar.
drop trigger if exists acoes_no_desligamento on public.memberships;
create trigger acoes_no_desligamento
  after update of is_active on public.memberships
  for each row when (old.is_active is distinct from new.is_active)
  execute function public.acoes_no_desligamento();
