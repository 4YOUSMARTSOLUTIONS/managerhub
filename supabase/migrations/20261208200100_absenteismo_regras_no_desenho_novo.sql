-- As regras do comunicado de absenteísmo no desenho novo (LUIZ, 08/12/2026).
-- Pelo nome do nível e pelo e-mail, sem id fixo. Ver 20261208200000.

-- 1. Coordenação e Supervisão "na unidade inteira": desligadas. Quem está acima
--    do colaborador já recebe pela cadeia, que agora é fixa.
update public.absenteismo_email_recipients r
   set active = false, updated_at = now()
  from public.hierarchy_levels h
 where h.id = r.hierarchy_level_id and r.tipo = 'hierarquia' and r.alcance = 'unidade'
   and h.name in ('Coordenação', 'Supervisão') and r.active;

-- 2. Diretoria, Gerência e Sucessão: só o resumo diário. O comunicado de cada
--    lançamento chega a quem deles está na cadeia da pessoa.
update public.absenteismo_email_recipients r
   set recebe_aviso = false, recebe_decisao = false, recebe_resumo = true, updated_at = now()
  from public.hierarchy_levels h
 where h.id = r.hierarchy_level_id and r.tipo = 'hierarquia'
   and h.name in ('Diretoria', 'Gerência', 'Sucessão');

-- 3. DP, Área de Gente e Equipe de Segurança pela marca: o aviso da ausência e o resumo.
insert into public.absenteismo_email_recipients (tenant_id, tipo, marca, recebe_aviso, recebe_decisao, recebe_resumo)
select t.tenant_id, 'marca', m.marca, true, false, true
  from (select distinct tenant_id from public.absenteismo_email_recipients) t
 cross join (values ('dp'), ('gente'), ('seguranca')) as m(marca)
 where not exists (select 1 from public.absenteismo_email_recipients x
                    where x.tenant_id = t.tenant_id and x.tipo = 'marca' and x.marca = m.marca);

-- 4. E-mails avulsos de colaboradores.
--    a) quem já entra por uma marca: a regra do e-mail é desligada;
update public.absenteismo_email_recipients r
   set active = false, updated_at = now()
 where r.tipo = 'email' and r.active
   and exists (
     select 1 from public.profiles p
       join public.memberships m on m.user_id = p.id and m.tenant_id = r.tenant_id and m.is_active
      where lower(p.email) = lower(btrim(r.email))
        and (m.is_hr or m.is_gente
             or exists (select 1 from public.seg_equipe s where s.tenant_id = r.tenant_id and s.user_id = p.id)));

--    b) os demais viram "pessoa", com as duas etapas e o resumo, como recebiam
--       até aqui; o DP ajusta quem cuida do ponto (decisão e resumo).
update public.absenteismo_email_recipients r
   set tipo = 'pessoa',
       user_id = (select p.id from public.profiles p
                    join public.memberships m on m.user_id = p.id and m.tenant_id = r.tenant_id and m.is_active
                   where lower(p.email) = lower(btrim(r.email))
                   order by p.id limit 1),
       email = null, name = null,
       recebe_aviso = true, recebe_decisao = true, recebe_resumo = true, updated_at = now()
 where r.tipo = 'email' and r.active
   and exists (select 1 from public.profiles p
                 join public.memberships m on m.user_id = p.id and m.tenant_id = r.tenant_id and m.is_active
                where lower(p.email) = lower(btrim(r.email)));
