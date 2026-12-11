-- Minha CNH aceita só o PDF do app CNH do Brasil (LUIZ, 11/12/2026): a foto
-- chegava cortada. O app e o servidor já recusam; o bucket também.
update storage.buckets set allowed_mime_types = array['application/pdf'] where id = 'seg-documentos';
