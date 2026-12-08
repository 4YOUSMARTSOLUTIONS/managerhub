-- Banner do Feed com prazo (LUIZ, 08/12/2026). Antes, todo comunicado com
-- banner ficava 30 dias no topo do Feed, mesmo depois de o assunto vencer.
-- Agora quem envia decide, em cada comunicado:
--   - banner_ate: até que dia o banner aparece no Feed (sem data = não aparece);
--   - banner_some_visto: o banner sai do Feed de quem já abriu o comunicado.
-- As duas podem mudar depois do envio (antecipar, prorrogar), como o conteúdo.

alter table public.comunicados
  add column banner_ate date,
  add column banner_some_visto boolean not null default false;

create or replace function public.comunicado_salvar(p_tenant uuid, p_id uuid, p_dados jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_atual public.comunicados%rowtype;
  v_titulo text := btrim(coalesce(p_dados ->> 'titulo', ''));
  v_texto text := coalesce(p_dados ->> 'texto', '');
  v_banner text := nullif(btrim(coalesce(p_dados ->> 'banner_path', '')), '');
  v_rotulo text := nullif(btrim(coalesce(p_dados ->> 'botao_rotulo', '')), '');
  v_destino text := nullif(btrim(coalesce(p_dados ->> 'botao_destino', '')), '');
  v_banner_ate date := nullif(btrim(coalesce(p_dados ->> 'banner_ate', '')), '')::date;
  v_some_visto boolean := coalesce((p_dados ->> 'banner_some_visto')::boolean, false);
  v_id uuid;
begin
  if not public.has_tenant_role(p_tenant, '{owner,admin}'::public.member_role[]) then
    raise exception 'Só o proprietário e o administrador escrevem comunicados.';
  end if;
  if v_titulo = '' then
    raise exception 'Dê um título ao comunicado.';
  end if;
  if (v_rotulo is null) <> (v_destino is null) then
    raise exception 'O botão precisa de um texto e de um destino.';
  end if;
  if v_banner is not null and (
    v_banner !~ ('^' || p_tenant::text || '/[^/]+$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'comunicados' and o.name = v_banner)
  ) then
    raise exception 'A imagem do banner não chegou ao armazenamento. Envie de novo.';
  end if;
  -- sem imagem não há banner no Feed
  if v_banner is null then
    v_banner_ate := null;
    v_some_visto := false;
  end if;
  if v_banner_ate is null then
    v_some_visto := false;
  end if;

  if p_id is null then
    insert into public.comunicados (
      tenant_id, titulo, texto, banner_path, banner_ate, banner_some_visto, botao_rotulo, botao_destino, destaque, por_email,
      publico_todos, publico_niveis, publico_cargos, publico_pessoas, unidades, created_by
    ) values (
      p_tenant, v_titulo, v_texto, v_banner, v_banner_ate, v_some_visto, v_rotulo, v_destino,
      coalesce((p_dados ->> 'destaque')::boolean, false),
      coalesce((p_dados ->> 'por_email')::boolean, false),
      coalesce((p_dados ->> 'publico_todos')::boolean, true),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_niveis'))::uuid[], '{}'),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_cargos'))::uuid[], '{}'),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_pessoas'))::uuid[], '{}'),
      coalesce(array(select jsonb_array_elements_text(p_dados -> 'unidades'))::uuid[], '{}'),
      v_uid
    ) returning id into v_id;
    return v_id;
  end if;

  select * into v_atual from public.comunicados where id = p_id and tenant_id = p_tenant for update;
  if not found then
    raise exception 'Comunicado não encontrado.';
  end if;
  if v_atual.status = 'retirado' then
    raise exception 'Este comunicado foi retirado e não pode mais ser alterado.';
  end if;

  if v_atual.status = 'rascunho' then
    update public.comunicados set
      titulo = v_titulo, texto = v_texto, banner_path = v_banner,
      banner_ate = v_banner_ate, banner_some_visto = v_some_visto,
      botao_rotulo = v_rotulo, botao_destino = v_destino,
      destaque = coalesce((p_dados ->> 'destaque')::boolean, false),
      por_email = coalesce((p_dados ->> 'por_email')::boolean, false),
      publico_todos = coalesce((p_dados ->> 'publico_todos')::boolean, true),
      publico_niveis = coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_niveis'))::uuid[], '{}'),
      publico_cargos = coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_cargos'))::uuid[], '{}'),
      publico_pessoas = coalesce(array(select jsonb_array_elements_text(p_dados -> 'publico_pessoas'))::uuid[], '{}'),
      unidades = coalesce(array(select jsonb_array_elements_text(p_dados -> 'unidades'))::uuid[], '{}'),
      updated_at = now()
    where id = p_id;
  else
    update public.comunicados set
      titulo = v_titulo, texto = v_texto, banner_path = v_banner,
      banner_ate = v_banner_ate, banner_some_visto = v_some_visto,
      botao_rotulo = v_rotulo, botao_destino = v_destino,
      editado_em = now(), updated_at = now()
    where id = p_id;
    -- o aviso no sininho acompanha o título
    update public.notifications set title = v_titulo where comunicado_id = p_id and title <> v_titulo;
  end if;
  return p_id;
end;
$$;

revoke execute on function public.comunicado_salvar(uuid, uuid, jsonb) from public, anon;
grant execute on function public.comunicado_salvar(uuid, uuid, jsonb) to authenticated;

-- pedido do LUIZ: o comunicado dos tamanhos fica no banner do Feed até 31/12/2026
update public.comunicados
   set banner_ate = date '2026-12-31'
 where tenant_id = '373d5ce2-9c41-4cad-bfe7-24b80616ffa9'
   and titulo = 'Informe seus tamanhos do uniforme'
   and status = 'enviado'
   and banner_path is not null;

notify pgrst, 'reload schema';
