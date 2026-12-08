-- Classe "Incidente grave" nos acidentes (LUIZ, 08/12/2026).
--
-- A notificação de acidentes da revenda tem "INCIDENTE GRAVE" ao lado de FAI,
-- MTI, MDI e LTI: evento sério (quase sempre com veículo, muitas vezes com
-- potencial de SIF e perda material) sem lesão ou com lesão superficial. Lançado
-- como FAI, distorcia o indicador de lesão. Fica antes do FAI, na base da escala,
-- e na pirâmide entra em "Incidentes".
--
-- Em migração própria: um valor novo de enum só pode ser usado depois do commit.
alter type public.seg_acidente_class add value if not exists 'incidente_grave' before 'fai';
