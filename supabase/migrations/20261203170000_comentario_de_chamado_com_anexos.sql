-- Comentário de chamado com anexos (LUIZ, 03/12/2026).
--
-- No trâmite do chamado, o comentário passa a levar imagens e PDF, como a
-- abertura. O arquivo é um anexo do chamado como os outros (mesmo bucket, mesma
-- tabela, mesma leitura), marcado com o comentário de onde veio
-- (`comment_id`). Aparece embaixo do comentário, e não no quadro "Anexos" da
-- abertura.
--
-- O caminho é o mesmo da abertura: o servidor grava o comentário e devolve
-- endereços assinados, o navegador sobe direto para o Storage (a Vercel recusa
-- envio acima de 4,5 MB) e `registrarAnexosDoChamado` liga cada arquivo ao
-- comentário. A policy abaixo só deixa ligar a um comentário do próprio autor,
-- no mesmo chamado.

alter table public.ticket_attachments
  add column if not exists comment_id uuid references public.ticket_comments(id) on delete cascade;
create index if not exists ticket_attachments_comment_idx
  on public.ticket_attachments (comment_id) where comment_id is not null;

drop policy if exists ticket_attachments_insert on public.ticket_attachments;
create policy ticket_attachments_insert on public.ticket_attachments
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and tenant_id in (select public.my_tenant_ids())
    and ticket_id in (select t.id from public.tickets t where t.tenant_id = ticket_attachments.tenant_id)
    and split_part(path, '/', 1) = tenant_id::text
    and split_part(path, '/', 2) = ticket_id::text
    and (comment_id is null or exists (
          select 1 from public.ticket_comments c
           where c.id = ticket_attachments.comment_id
             and c.ticket_id = ticket_attachments.ticket_id
             and c.author_id = (select auth.uid())))
  );

notify pgrst, 'reload schema';
