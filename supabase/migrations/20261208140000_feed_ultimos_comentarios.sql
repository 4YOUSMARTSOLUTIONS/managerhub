-- Feed: cada publicação já chega com os 3 últimos comentários (LUIZ, 08/12/2026).
-- Antes os comentários só apareciam depois de clicar em Comentar. Os demais
-- seguem por feed_comentarios_do_post, quando a pessoa pede para ver todos.

create or replace function public.feed_post_json(p_post uuid, p_eu uuid, p_modera boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', p.id, 'tipo', p.tipo, 'texto', p.texto, 'fixado', p.fixado,
    'criadoEm', p.created_at, 'editadoEm', p.editado_em,
    'autor', jsonb_build_object(
      'id', p.autor_id, 'nome', coalesce(pr.full_name, 'Sem nome'), 'avatar', pr.avatar_url,
      'setor', (select d.name from public.memberships m join public.departments d on d.id = m.department_id
                 where m.tenant_id = p.tenant_id and m.user_id = p.autor_id order by m.created_at limit 1)),
    'midias', coalesce((select jsonb_agg(md.path order by md.ordem) from public.feed_midias md where md.post_id = p.id), '[]'::jsonb),
    'reconhecidos', coalesce((select jsonb_agg(jsonb_build_object('id', r.user_id, 'nome', coalesce(rp.full_name, 'Sem nome')) order by rp.full_name)
                                from public.feed_reconhecidos r join public.profiles rp on rp.id = r.user_id
                               where r.post_id = p.id), '[]'::jsonb),
    'curtidas', (select count(*) from public.feed_curtidas c where c.post_id = p.id),
    'curtidoPorMim', exists (select 1 from public.feed_curtidas c where c.post_id = p.id and c.user_id = p_eu),
    'comentarios', (select count(*) from public.feed_comentarios k where k.post_id = p.id and k.excluido_em is null),
    'ultimosComentarios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', u.id, 'texto', u.texto, 'criadoEm', u.created_at,
               'autor', jsonb_build_object('id', u.autor_id, 'nome', coalesce(up.full_name, 'Sem nome'), 'avatar', up.avatar_url),
               'podeExcluir', u.autor_id = p_eu or p_modera)
             order by u.created_at)
        from (select k.id, k.texto, k.created_at, k.autor_id
                from public.feed_comentarios k
               where k.post_id = p.id and k.excluido_em is null
               order by k.created_at desc
               limit 3) u
        left join public.profiles up on up.id = u.autor_id
    ), '[]'::jsonb),
    'podeEditar', p.autor_id = p_eu,
    'podeExcluir', p.autor_id = p_eu or p_modera,
    'podeFixar', p_modera
  )
  from public.feed_posts p
  left join public.profiles pr on pr.id = p.autor_id
  where p.id = p_post;
$function$;

-- interno: só feed_pagina e feed_publicacao chamam, já com a guarda
revoke execute on function public.feed_post_json(uuid, uuid, boolean) from public, anon, authenticated;
