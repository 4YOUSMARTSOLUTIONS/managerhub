-- CID-10: os códigos de uso emergencial da COVID-19.
--
-- A tabela `cid10` veio da lista do DATASUS anterior à pandemia: o CID U07 de um
-- atestado não aparecia na busca (LUIZ, 08/12/2026). Os textos são os do
-- Ministério da Saúde: "Protocolos de codificações especiais em mortalidade",
-- Anexo G (CID-10 2019, Capítulo XXII), e "Orientações sobre novos códigos de
-- emergência para as causas de morte relacionadas à covid-19" (U09.9 e U92.1,
-- este uma adaptação do MS no Brasil).
--
-- Só acrescenta: não mexe em código que já existe.

insert into public.cid10 (code, description) values
  ('U07',   'Uso emergencial de U07'),
  ('U07.0', 'Doença relacionada ao uso de cigarro eletrônico'),
  ('U07.1', 'Covid-19, vírus identificado'),
  ('U07.2', 'Covid-19, vírus não identificado'),
  ('U09',   'Condição de saúde posterior à covid-19'),
  ('U09.9', 'Condição de saúde posterior à covid-19, não especificada'),
  ('U10',   'Síndrome inflamatória multissistêmica associada à covid-19'),
  ('U10.9', 'Síndrome inflamatória multissistêmica associada à covid-19, não especificada'),
  ('U11',   'Necessidade de imunização contra a covid-19'),
  ('U11.9', 'Necessidade de imunização contra a covid-19, não especificada'),
  ('U12',   'Vacinas contra a covid-19 usadas com finalidade terapêutica causando efeitos adversos'),
  ('U12.9', 'Vacinas contra a covid-19 usadas com finalidade terapêutica causando efeitos adversos, sem especificação'),
  ('U92.1', 'Reincidência de covid-19, confirmado')
on conflict (code) do nothing;
