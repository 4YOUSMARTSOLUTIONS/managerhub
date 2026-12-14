-- Afastamento sem data de término (LUIZ, 14/12/2026).
--
-- Caso real: o comunicado do INSS concede o benefício e não informa a data de
-- cessação. O lançamento exigia o término, e inventar um fim faria o sistema
-- entender que a pessoa voltou naquele dia: cobraria a entrevista de retorno e
-- ela deixaria de constar como ausente.
--
-- A falta já aceitava "sem término" (17/11/2026). O afastamento passa a usar o
-- mesmo caminho: `falta_continua` quer dizer "lançado sem data de término", e o
-- end_date é 9999-12-31 enquanto segue. O que muda do afastamento para a falta:
--   * leva `rever_em`, o dia de conferir de novo no INSS. A tela sugere 120 dias
--     do início: sem prazo fixado, o benefício cessa em 120 dias, salvo pedido
--     de prorrogação (Lei 8.213/91, art. 60, § 9º);
--   * o término informado depois pode ser futuro (o INSS diz até quando vai);
--   * fica fora do lembrete semanal das faltas: o aviso é no dia de rever, e se
--     repete a cada 7 dias até alguém informar o término ou marcar outro dia.

-- ---------------------------------------------------------------------------
-- 1. as marcas
-- ---------------------------------------------------------------------------
alter table public.absenteismo_lancamentos
  add column if not exists rever_em date;

comment on column public.absenteismo_lancamentos.falta_continua is
  'Lançado sem data de término (falta, ou afastamento desde 14/12/2026): end_date 9999-12-31 enquanto segue. Encerrado, o end_date vira o último dia e a marca fica.';
comment on column public.absenteismo_lancamentos.rever_em is
  'Afastamento sem data de término: dia de conferir de novo a situação no INSS. O DP é avisado.';

alter table public.absenteismo_lancamentos
  drop constraint absenteismo_falta_continua_e_falta,
  add constraint absenteismo_falta_continua_e_falta
    check (not falta_continua or snap_kind is null or snap_kind in ('falta', 'afastamento')),
  add constraint absenteismo_rever_em_so_no_afastamento
    check (rever_em is null or (falta_continua and snap_kind is not distinct from 'afastamento'));

-- ---------------------------------------------------------------------------
-- 2. as funções que só precisam de um trecho: trocadas pela âncora, para não
--    copiar o corpo inteiro e desfazer sem querer uma mudança de outro dia
-- ---------------------------------------------------------------------------
do $mig$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- a guarda: encerrar também mexe no dia de rever, e fora disso ele não
      -- muda depois do envio ao DP
      (1, 'public.guard_absenteismo_lancamento()',
       $a$array['end_date', 'falta_encerrada_no_desligamento', 'updated_at', 'ausencia_inicio']$a$,
       $b$array['end_date', 'falta_encerrada_no_desligamento', 'rever_em', 'updated_at', 'ausencia_inicio']$b$),
      (2, 'public.guard_absenteismo_lancamento()',
       $a$or new.falta_continua is distinct from old.falta_continua$a$,
       $b$or new.falta_continua is distinct from old.falta_continua
       or new.rever_em is distinct from old.rever_em$b$),

      -- o envio ao DP: sem término, o dia de rever é obrigatório e futuro
      (3, 'public.absenteismo_confirmar(uuid)',
       $a$elsif v_l.snap_kind = 'afastamento' then$a$,
       $b$elsif v_l.snap_kind = 'afastamento' then
    if v_l.falta_continua and (v_l.rever_em is null
       or v_l.rever_em <= (now() at time zone 'America/Sao_Paulo')::date) then
      raise exception 'Informe quando conferir de novo a situação no INSS, num dia depois de hoje.';
    end if;$b$),
      -- o aviso ao DP dizia "de 21/10 a 31/12" para o que não tem fim
      (4, 'public.absenteismo_confirmar(uuid)',
       $a$to_char(v_l.start_date, 'DD/MM') || ' a ' || to_char(v_l.end_date, 'DD/MM') ||$a$,
       $b$to_char(v_l.start_date, 'DD/MM') ||
      case when v_l.end_date = date '9999-12-31' then ', sem data de término'
           else ' a ' || to_char(v_l.end_date, 'DD/MM') end ||$b$),

      -- o lembrete de segunda-feira segue só das faltas
      (5, 'public.absenteismo_lembrar_faltas_sem_termino()',
       $a$where l.falta_continua and l.end_date = date '9999-12-31'$a$,
       $b$where l.falta_continua and l.snap_kind is distinct from 'afastamento'
       and l.end_date = date '9999-12-31'$b$),

      -- o relatório do DP
      (6, 'public.absenteismo_relatorio(uuid, date, date, uuid[])',
       $a$concat_ws('. ', 'Sem término: segue faltando (dias contados até hoje)', l.note)$a$,
       $b$concat_ws('. ', case when l.snap_kind = 'afastamento'
                                 then 'Sem data de término: segue afastado (dias contados até hoje)'
                                 else 'Sem término: segue faltando (dias contados até hoje)' end, l.note)$b$),

      -- quem tenta lançar por cima do que segue sem término recebe a saída
      (7, 'public.absenteismo_cruzamentos(uuid, uuid, date, date, uuid, boolean, boolean)',
       $a$v_falta_aberta date;$a$,
       $b$v_falta_aberta date;
  v_sem_termino date;$b$),
      (8, 'public.absenteismo_cruzamentos(uuid, uuid, date, date, uuid, boolean, boolean)',
       $a$filter (where i.bloqueia and i.tipo = 'falta' and i.fim = date '9999-12-31')$a$,
       $b$filter (where i.bloqueia and i.tipo = 'falta' and i.fim = date '9999-12-31'),
         min(i.inicio) filter (where i.bloqueia and i.tipo = 'ausencia' and i.autor is not null
                                 and i.fim = date '9999-12-31' and i.inicio < p_inicio)$b$),
      (9, 'public.absenteismo_cruzamentos(uuid, uuid, date, date, uuid, boolean, boolean)',
       $a$v_tem_ausencia, v_falta_aberta$a$,
       $b$v_tem_ausencia, v_falta_aberta, v_sem_termino$b$),
      (10, 'public.absenteismo_cruzamentos(uuid, uuid, date, date, uuid, boolean, boolean)',
       $a$'orientacao', concat_ws(' ', v_da_falta, v_novos,$a$,
       $b$'orientacao', concat_ws(' ', v_da_falta, v_novos,
      case when v_sem_termino is not null
             then 'O outro lançamento segue sem data de término: se a pessoa já voltou, peça ao DP para informar o término dele.' end,$b$),
      (11, 'public.absenteismo_cruzamentos(uuid, uuid, date, date, uuid, boolean, boolean)',
       $a$case when v_tem_ausencia then 'Reprove para quem lançou corrigir.' end,$a$,
       $b$case when v_sem_termino is not null
             then 'O outro lançamento segue sem data de término: se a pessoa já voltou, informe antes o término na ficha dele.'
           when v_tem_ausencia then 'Reprove para quem lançou corrigir.' end,$b$)
    ) as t(ordem, funcao, de, para)
    order by ordem
  loop
    v_def := pg_get_functiondef(r.funcao::regprocedure);
    if (length(v_def) - length(replace(v_def, r.de, ''))) / length(r.de) <> 1 then
      raise exception 'âncora % de % mudou', r.ordem, r.funcao;
    end if;
    execute replace(v_def, r.de, r.para);
  end loop;
end $mig$;

-- ---------------------------------------------------------------------------
-- 3. encerrar (falta) ou informar o término (afastamento)
-- ---------------------------------------------------------------------------
create or replace function public.absenteismo_encerrar_falta(p_id uuid, p_ultimo_dia date)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_l public.absenteismo_lancamentos%rowtype;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_afast boolean;
  v_inicio date;
  v_deslig date;
  v_fim date;
  v_c record;
begin
  select l.* into v_l from public.absenteismo_lancamentos l where l.id = p_id;
  if v_l.id is null then
    raise exception 'Lançamento não encontrado.';
  end if;
  v_afast := v_l.snap_kind = 'afastamento';
  if not public.has_tenant_role(v_l.tenant_id, '{owner,admin,hr}'::public.member_role[]) then
    raise exception '%', case when v_afast then 'Só o DP informa o término do afastamento.' else 'Só o DP encerra as faltas.' end
      using errcode = '42501';
  end if;
  if not v_l.falta_continua then
    raise exception 'Este lançamento já foi feito com data de término.';
  end if;
  if v_l.status not in ('pendente', 'aprovado') then
    raise exception '%', case when v_afast
      then 'Só dá para informar o término do afastamento enviado ao DP ou aprovado. Em aberto, ajuste pelo Efetivar.'
      else 'Só dá para encerrar a falta enviada ao DP ou aprovada. Em aberto, ajuste pelo Efetivar.' end;
  end if;

  v_inicio := coalesce(v_l.ausencia_inicio, v_l.start_date);
  select m.dismissed_at into v_deslig from public.memberships m
   where m.tenant_id = v_l.tenant_id and m.user_id = v_l.user_id;

  if p_ultimo_dia is null then
    if v_deslig is not null then
      raise exception 'O colaborador está desligado desde %: % não pode seguir sem término.', to_char(v_deslig, 'DD/MM/YYYY'),
        case when v_afast then 'o afastamento' else 'a falta' end;
    end if;
    v_fim := date '9999-12-31';
  else
    if p_ultimo_dia < v_inicio then
      raise exception 'O último dia % não pode ser antes do início (%).',
        case when v_afast then 'do afastamento' else 'de falta' end, to_char(v_inicio, 'DD/MM/YYYY');
    end if;
    -- a falta é o que já aconteceu; o afastamento pode ter o término no futuro
    if not v_afast and p_ultimo_dia > v_hoje then
      raise exception 'O último dia de falta não pode ser depois de hoje.';
    end if;
    if v_afast and p_ultimo_dia > v_hoje + 3650 then
      raise exception 'Confira o ano do término: % está longe demais.', to_char(p_ultimo_dia, 'DD/MM/YYYY');
    end if;
    if v_deslig is not null and p_ultimo_dia > v_deslig then
      raise exception 'O último dia % não pode passar do desligamento (%).',
        case when v_afast then 'do afastamento' else 'de falta' end, to_char(v_deslig, 'DD/MM/YYYY');
    end if;
    v_fim := p_ultimo_dia;
  end if;

  perform set_config('app.absenteismo_encerrando', 'on', true);
  update public.absenteismo_lancamentos
     set end_date = v_fim, falta_encerrada_no_desligamento = false, updated_at = now(),
         -- reaberto com o dia de rever vencido: daqui a 30 dias, e o DP ajusta
         rever_em = case when v_afast and p_ultimo_dia is null and coalesce(rever_em, v_hoje) <= v_hoje
                         then v_hoje + 30 else rever_em end
   where id = p_id;
  if v_l.absence_id is not null then
    begin
      update public.employee_absences set end_date = v_fim where id = v_l.absence_id;
    exception when exclusion_violation then
      select e.start_date, e.end_date into v_c from public.employee_absences e
       where e.tenant_id = v_l.tenant_id and e.user_id = v_l.user_id and e.id <> v_l.absence_id
         and daterange(e.start_date, e.end_date, '[]') && daterange(v_inicio, v_fim, '[]')
       limit 1;
      raise exception '% cruzaria com uma ausência já lançada: %.',
        case when v_afast then 'O afastamento' else 'A falta' end,
        public.absenteismo_por_extenso(v_c.start_date, v_c.end_date);
    end;
  end if;
  perform set_config('app.absenteismo_encerrando', 'off', true);

  -- o término mudou (prorrogação, correção): a entrevista gerada para o retorno
  -- antigo sai, e a rotina diária gera a certa quando a pessoa de fato voltar
  delete from public.absenteismo_entrevistas e
   where e.lancamento_id = p_id and e.status = 'pendente' and e.retorno_em <> v_fim + 1;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. marcar outro dia para conferir no INSS
-- ---------------------------------------------------------------------------
create or replace function public.absenteismo_marcar_revisao(p_id uuid, p_data date)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_l public.absenteismo_lancamentos%rowtype;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select l.* into v_l from public.absenteismo_lancamentos l where l.id = p_id;
  if v_l.id is null then
    raise exception 'Lançamento não encontrado.';
  end if;
  if not public.has_tenant_role(v_l.tenant_id, '{owner,admin,hr}'::public.member_role[]) then
    raise exception 'Só o DP muda o dia de conferir no INSS.' using errcode = '42501';
  end if;
  if not v_l.falta_continua or v_l.snap_kind is distinct from 'afastamento'
     or v_l.end_date <> date '9999-12-31' or v_l.status not in ('pendente', 'aprovado') then
    raise exception 'Só o afastamento que segue sem data de término tem dia de conferir no INSS.';
  end if;
  if p_data is null or p_data <= v_hoje then
    raise exception 'Escolha um dia depois de hoje.';
  end if;
  if p_data > v_hoje + 730 then
    raise exception 'Confira o ano: % está longe demais.', to_char(p_data, 'DD/MM/YYYY');
  end if;

  perform set_config('app.absenteismo_encerrando', 'on', true);
  update public.absenteismo_lancamentos set rever_em = p_data, updated_at = now() where id = p_id;
  perform set_config('app.absenteismo_encerrando', 'off', true);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 5. o aviso ao DP no dia de rever
-- ---------------------------------------------------------------------------
create or replace function public.absenteismo_lembrar_afastamentos()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
  v_dp uuid[];
begin
  for r in
    select l.tenant_id, count(*) as n,
           string_agg(
             coalesce(l.snap_full_name, 'Colaborador') || ' (afastado desde ' ||
             to_char(coalesce(l.ausencia_inicio, l.start_date), 'DD/MM/YYYY') || ', ' ||
             (v_hoje - coalesce(l.ausencia_inicio, l.start_date) + 1) || ' dias)',
             '; ' order by l.start_date) as lista
      from public.absenteismo_lancamentos l
     where l.falta_continua and l.snap_kind = 'afastamento' and l.end_date = date '9999-12-31'
       and l.status in ('pendente', 'aprovado')
       -- no dia e, sem resposta, a cada 7 dias
       and l.rever_em <= v_hoje and (v_hoje - l.rever_em) % 7 = 0
     group by l.tenant_id
  loop
    select array_agg(m.user_id) into v_dp
      from public.memberships m
     where m.tenant_id = r.tenant_id and m.is_active
       and (m.role in ('owner', 'admin') or m.is_hr);
    if v_dp is null then continue; end if;

    perform public.notify_users_sistema(
      r.tenant_id, v_dp, 'absenteismo_afastamento_rever',
      case when r.n = 1 then 'Conferir no INSS: 1 afastamento sem término'
           else 'Conferir no INSS: ' || r.n || ' afastamentos sem término' end,
      r.lista || '. Informe o término pela ficha do lançamento ou marque outro dia para conferir.');
  end loop;
end;
$function$;

select cron.schedule('absenteismo-afastamentos-rever', '0 11 * * *',
                     'select public.absenteismo_lembrar_afastamentos();');

-- ---------------------------------------------------------------------------
-- 6. fora do alcance da chave pública
-- ---------------------------------------------------------------------------
revoke execute on function public.absenteismo_encerrar_falta(uuid, date) from public, anon;
revoke execute on function public.absenteismo_marcar_revisao(uuid, date) from public, anon;
grant execute on function public.absenteismo_marcar_revisao(uuid, date) to authenticated;
revoke execute on function public.absenteismo_lembrar_afastamentos() from public, anon, authenticated;
revoke execute on function public.absenteismo_lembrar_faltas_sem_termino() from public, anon, authenticated;
revoke execute on function public.guard_absenteismo_lancamento() from public, anon, authenticated;
revoke execute on function public.absenteismo_confirmar(uuid) from public, anon;
revoke execute on function public.absenteismo_relatorio(uuid, date, date, uuid[]) from public, anon;

notify pgrst, 'reload schema';
