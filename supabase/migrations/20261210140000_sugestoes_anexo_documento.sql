-- Sugestões: anexar documentos, não só imagens (LUIZ, 10/12/2026).
--
-- A imagem segue como era (`<uid>/<uuid>.png`). O documento guarda o nome
-- original para a ficha mostrar (`<uid>/<uuid>/<nome>.pdf`). Até 5 anexos, de
-- até 10 MB cada (o upload grande já passa pelo bucket `envios`).

update storage.buckets
   set allowed_mime_types = array[
         'image/png', 'image/jpeg', 'image/webp', 'image/gif',
         'application/pdf',
         'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'text/plain', 'text/csv'],
       file_size_limit = 10485760
 where id = 'sugestoes';

create or replace function public.sugestao_imagens_ok(p_imagens text[], p_user uuid)
returns boolean
language sql immutable set search_path to 'public'
as $$
  select coalesce(cardinality(p_imagens), 0) <= 5
     and not exists (
       select 1 from unnest(coalesce(p_imagens, '{}')) i
       where split_part(i, '/', 1) <> p_user::text
          or i !~ '^[0-9a-f-]+/[0-9a-f-]+(\.(png|jpg|webp|gif)|/[A-Za-z0-9 ._()-]{1,120}\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv))$'
     );
$$;
