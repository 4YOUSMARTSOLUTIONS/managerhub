-- Envio de arquivos grandes (LUIZ, 01/12/2026)
--
-- A Vercel recusa (413) todo envio acima de 4,5 MB antes de chegar ao sistema.
-- Quando os arquivos de um formulário passam disso, o navegador os sobe para
-- este bucket e a action os busca daqui, seguindo com as regras de cada módulo.
--
-- Sem policy de propósito: ninguém lista, lê ou apaga por aqui. A subida só
-- acontece com endereço assinado pelo servidor (src/lib/actions/envios.ts), e a
-- leitura é do servidor, que só aceita o que a própria pessoa enviou.
insert into storage.buckets (id, name, public, file_size_limit)
values ('envios', 'envios', false, 26214400)
on conflict (id) do nothing;

-- O servidor apaga cada arquivo assim que o lê. Aqui aparece o que subiu e nunca
-- foi usado (a pessoa fechou a tela no meio). A remoção é pela API do Storage.
create or replace function public.envios_vencidos()
returns text[]
language sql
stable
security invoker
set search_path to ''
as $$
  select coalesce(array_agg(v.name), '{}'::text[])
    from (select o.name
            from storage.objects o
           where o.bucket_id = 'envios'
             and o.created_at < now() - interval '1 day'
           order by o.created_at
           limit 500) v;
$$;

revoke execute on function public.envios_vencidos() from public, anon, authenticated;
grant execute on function public.envios_vencidos() to service_role;

notify pgrst, 'reload schema';
