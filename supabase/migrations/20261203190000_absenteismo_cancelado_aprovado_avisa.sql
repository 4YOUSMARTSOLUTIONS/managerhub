-- Cancelamento de absenteísmo já aprovado avisa quem recebeu o comunicado
-- (LUIZ, 03/12/2026).
--
-- Só o administrador e o proprietário cancelam um lançamento aprovado
-- (`absenteismo_cancelar`). Até aqui, quem tinha recebido o comunicado e a
-- aprovação não ficava sabendo que a ausência deixou de valer. O e-mail novo
-- (`cancelado_aprovado`) vai aos mesmos destinatários, pede para desconsiderar
-- e leva o motivo preenchido no cancelamento.

alter table public.absenteismo_emails drop constraint if exists absenteismo_emails_event_check;
alter table public.absenteismo_emails add constraint absenteismo_emails_event_check
  check (event = any (array[
    'aberto', 'confirmado', 'aprovado', 'reprovado', 'reenvio', 'direto',
    'cancelado', 'cancelado_aprovado', 'continua', 'encerrada'
  ]));
