import { requireContext, getMembers, effectiveUnitFilter } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { kindsComRedutor, type RegraRedutor } from "@/lib/rv-redutores";
import { linhaDoTempoRv, trechosDeFuncao, type HistoricoFuncaoRow } from "@/lib/rv-funcao";
import { PageHeader } from "@/components/ui/PageHeader";
import { IndividualGoalsFarol, type GoalRow, type GoalEntryLite, type GoalEvidenceLite, type RvDiasRow, type RvCongeladoRow } from "@/components/IndividualGoalsFarol";
import { moduleGate } from "@/lib/module-gate";
import { fetchAll, emLotes } from "@/lib/supabase/fetch-all";
import type { Tables } from "@/types/database";

export default async function GoalsPage({
  searchParams,
}: {
  /** `colaborador`: abre já nas metas desta pessoa (link de Resultados da equipe) */
  searchParams: Promise<{ colaborador?: string; ano?: string }>;
}) {
  const gate = await moduleGate("metas");
  if (gate) return gate;

  const { tenant, user, role, unitScope } = await requireContext();
  const isAdmin = role === "owner" || role === "admin";
  const supabase = await createClient();

  // ---------- ONDA 1: tudo o que nao depende de nada ----------
  //
  // Antes esta tela fazia 7 idas ao banco EM FILA, e so 3 eram dependencias de
  // verdade: setores, subsetores e a lista de pessoas nao precisavam de nada e
  // mesmo assim esperavam a vez.
  //
  // A equipe passa a ser lida para TODO MUNDO, admin inclusive: agora ela não serve
  // só de permissão, serve de escopo padrão da tela. Antes o admin nem consultava,
  // porque abria a empresa inteira de uma vez.
  const reportsP = supabase.rpc("my_managed_memberships").eq("tenant_id", tenant.id);
  // quem pode ampliar o escopo para fora da própria cadeia. É o mesmo conjunto que a
  // policy individual_goals_select passou a aceitar.
  const podeAmpliar = isAdmin || role === "manager";

  // Meta individual não tem unidade própria: quem tem é o DONO dela. Para o
  // seletor do topo valer aqui, o recorte é pela unidade do dono. Só custa uma
  // consulta quando há unidade escolhida; em "Todas" nem sai.
  const unidadesDoEscopo = effectiveUnitFilter(unitScope);
  // duas leituras em vez de um embed: `membership_units` não tem relação
  // declarada em `src/types/database.ts` (mantido à mão), então o embed não
  // compila. Juntar na memória custa o mesmo e não depende do gerador de tipos.
  const donosP = unidadesDoEscopo
    ? Promise.all([
        fetchAll(() => supabase.from("memberships").select("id, user_id").eq("tenant_id", tenant.id).order("id")),
        fetchAll(() => supabase.from("membership_units").select("membership_id, unit_id").order("membership_id").order("unit_id")),
      ])
    : Promise.resolve(null);

  // Metas, lotação, regras de redutor, faixas e cadeados também não dependem de
  // nada e saem aqui (desempenho, LUIZ 18/11/2026): antes eram mais duas ondas.
  //
  // A lotação vem inteira para quem não é Funcionário (pode ver várias pessoas).
  // O Funcionário lê só a própria linha; se ele tiver cadeia (raro), a lotação
  // inteira sai na onda 2.
  const goalsQuery = supabase
    .from("individual_goals")
    .select("id, name, description, unit, direction, partial_pct, evidence_required, owner_id, owner:profiles!owner_id(full_name)")
    .eq("tenant_id", tenant.id);
  const lotacao = (soPropria: boolean) => fetchAll(() => {
    const q = supabase
      .from("memberships")
      .select("user_id, manager_id, department_id, subdepartment_id")
      .eq("tenant_id", tenant.id);
    return (soPropria ? q.eq("user_id", user.id) : q).order("id");
  });

  const [{ data: reports }, { data: deps }, { data: subs }, { data: cargos }, { data: unidadesTodas }, todosMembros, donos,
         { data: goals }, { data: memsOnda1 }, { data: regrasRaw }, { data: faixasRaw }, { data: cadeados }] = await Promise.all([
    reportsP,
    supabase.from("departments").select("id, name").eq("tenant_id", tenant.id).order("name"),
    supabase.from("subdepartments").select("id, name, department_id").eq("tenant_id", tenant.id).order("name"),
    // cargos e unidades só para dar nome ao vínculo carimbado nos retratos de RV
    supabase.from("positions").select("id, name").eq("tenant_id", tenant.id),
    supabase.from("units").select("id, name").eq("tenant_id", tenant.id),
    getMembers(tenant.id),
    donosP,
    goalsQuery.order("name"),
    lotacao(role === "member"),
    // Regras e faixas são configuração: leitura de membro, então cliente normal.
    supabase.from("rv_reducer_rules").select("id, name, source, absence_kind, absence_kinds, sanction_type_id").eq("tenant_id", tenant.id).eq("active", true).order("sort"),
    supabase.from("rv_reducer_bands").select("rule_id, min_qtd, max_qtd, reduction_pct").eq("tenant_id", tenant.id).order("min_qtd"),
    // Competências fechadas. Leitura de membro, de propósito: se só o
    // administrador enxergasse o cadeado, o colaborador veria o valor
    // recalculado ao vivo e o chefe veria o congelado, cada um com um número na
    // mão e ninguém sabendo qual vale.
    supabase.from("rv_period_locks").select("period, locked_at").eq("tenant_id", tenant.id),
  ]);

  // Dono sem NENHUMA unidade continua aparecendo em qualquer recorte, igual ao
  // que /acoes e /checklists fazem com registro sem unidade: sumir sem erro é
  // pior que aparecer demais.
  let donosVisiveis: Set<string> | null = null;
  if (donos && unidadesDoEscopo) {
    const [{ data: vinculos }, { data: vinculoUnidades }] = donos;
    const unidadesPorVinculo = new Map<string, string[]>();
    for (const vu of vinculoUnidades ?? []) {
      const arr = unidadesPorVinculo.get(vu.membership_id) ?? [];
      arr.push(vu.unit_id);
      unidadesPorVinculo.set(vu.membership_id, arr);
    }
    donosVisiveis = new Set<string>();
    for (const v of vinculos ?? []) {
      const us = unidadesPorVinculo.get(v.id) ?? [];
      if (us.length === 0 || us.some((id) => unidadesDoEscopo.includes(id))) donosVisiveis.add(v.user_id);
    }
  }

  // a CADEIA inteira abaixo (recursiva). É a base de PERMISSÃO: quem eu posso
  // editar, fechar e apurar. Não confundir com o escopo padrão de exibição.
  const reportIds: string[] = (reports ?? []).map((r) => r.user_id);
  // Cadastram metas individuais: admin/owner, quem tem subordinados e, por
  // exceção, o Gerencial — que passa a cadastrar as PRÓPRIAS metas mesmo sem
  // equipe (antes dependia de um admin para as metas dele). A RLS aplica o
  // mesmo recorte: para si, não para terceiros.
  const canCreateGoals = isAdmin || reportIds.length > 0 || role === "manager";
  // Ve metas de mais de um colaborador. Desacoplado de canCreateGoals de propósito:
  // um Gerencial sem equipe não cadastra meta, mas acompanha a empresa inteira, e
  // sem isto a coluna Colaborador sumiria justamente da tela dele.
  const canSeeMultiple = canCreateGoals || podeAmpliar;

  // ---------- ONDA 2: o que depende das metas ----------
  // Sem recorte por dono nas metas: o teto é a RLS, e só ela. São poucas centenas
  // no total, então carregar tudo o que a policy entrega e recortar em memória é
  // mais barato que uma ida ao servidor por troca de escopo. Se um dia forem
  // milhares, isto vira filtro no banco, como já é em /acoes.
  //
  // O recorte por unidade entra ANTES de buscar lançamentos e RV: não adianta
  // carregar o histórico de metas que não vão aparecer.
  const goalsNoEscopo = donosVisiveis ? (goals ?? []).filter((g) => donosVisiveis.has(g.owner_id)) : (goals ?? []);
  const goalIds = goalsNoEscopo.map((g) => g.id);
  const ownerIds = [...new Set(goalsNoEscopo.map((g) => g.owner_id))];
  const admin = ownerIds.length ? createServiceClient() : null;

  // `manager_id` entra para o escopo padrão (subordinados DIRETOS). fetchAll: a
  // empresa passa de 1000 vínculos, e quem vê várias pessoas perdia o resto calado.
  const lotacaoCompletaP = role === "member" && canSeeMultiple ? lotacao(false) : null;

  // Tudo o que vai por lista de ids sai em lotes (emLotes): a lista inteira na
  // URL é recusada pelo gateway entre 600 e 800 ids, e cada lote ainda passa
  // pelo teto de 1000 linhas (fetchAll).
  const porDono = <T,>(ler: (lote: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) =>
    admin ? emLotes(ownerIds, ler) : Promise.resolve({ data: [] as T[], error: null });

  const [{ data: entriesDb }, { data: rvCfgs }, { data: ownerMemsDb }, { data: ausencias },
         { data: sancoes }, { data: retratos }, lotacaoCompleta] = await Promise.all([
    // um lançamento por meta por mês: já são ~500 e passam de 1000 com o
    // tempo, e o PostgREST cortaria o histórico calado. Lista vazia não consulta.
    //
    // As evidências vêm EMBUTIDAS no lançamento (antes eram uma onda à parte,
    // com todos os ids de lançamento num `.in()` só, que com ~500 ids já beirava
    // o limite da URL e passaria dele no mês seguinte, sumindo com os anexos).
    // A RLS dos anexos espelha a do lançamento.
    emLotes(goalIds, (lote) => fetchAll(() => supabase
      .from("individual_goal_entries")
      .select("id, goal_id, period, target_value, actual_value, weight, note, partial_value, rv_value, approval_status, approved_at, reproval_note, anexos:individual_goal_entry_attachments(id, path, filename, size, created_at)")
      .in("goal_id", lote)
      .order("id"))),
    // RV configurada em Configuracoes (vigencias por funcao/colaborador). Leitura via
    // service client (a RLS da config e owner/admin) - escopo restrito aos owners visiveis.
    admin
      ? admin.from("individual_rv_config").select("scope, position_id, user_id, effective_from, value").eq("tenant_id", tenant.id)
      : Promise.resolve({ data: [] as { scope: string; position_id: string | null; user_id: string | null; effective_from: string; value: number }[] }),
    // admissao/desligamento entram junto: quem trabalhou meio mês recebe meio mês,
    // e a data do vínculo é o mesmo tipo de recorte que as férias
    //
    // A função de cada dia vem do histórico com data, embutido no vínculo (antes
    // era uma onda à parte, em lotes um depois do outro): quem trocou de função
    // no meio do mês tem o valor cheio pesado pelos dias de cada uma
    // (rv-funcao.ts, o mesmo cálculo do fechamento da competência).
    porDono((lote) => admin!
      .from("memberships")
      .select("id, user_id, position_id, admission_date, dismissed_at, historico:membership_history!membership_history_membership_id_fkey(id, membership_id, effective_from, effective_to, position_id)")
      .eq("tenant_id", tenant.id)
      .in("user_id", lote)),
    // Férias e afastamentos que descontam. Pelo service client, como a RV: a RLS
    // da tabela é owner/admin, mas o GESTOR precisa do fator para entender o valor
    // da equipe dele. O que chega aqui é só o intervalo, já recortado aos donos
    // visíveis, e o que chega ao navegador é a contagem de dias.
    //
    // Vêm TODAS, e não só as que descontam: o `discounts_rv` governa o
    // proporcional, mas o redutor por faixa (atestado, falta) precisa contar os
    // dias mesmo com a marcação desligada — que é justamente como esses dois
    // tipos nascem.
    porDono((lote) => fetchAll(() => admin!
      .from("employee_absences")
      .select("user_id, kind, start_date, end_date, discounts_rv, waived")
      .eq("tenant_id", tenant.id)
      .in("user_id", lote)
      .order("id"))),
    // Punições: service client pelo mesmo motivo das ausências, e o que chega ao
    // NAVEGADOR é só a contagem por mês dentro do fator. A lista de punições, com
    // tipo e observação, não sai daqui.
    porDono((lote) => fetchAll(() => admin!
      .from("employee_sanctions")
      .select("user_id, sanction_type_id, occurred_on")
      .eq("tenant_id", tenant.id)
      .in("user_id", lote)
      .order("id"))),
    // O retrato de cada competência fechada. Leitura de membro, pelo mesmo
    // motivo do cadeado (onda 1).
    ownerIds.length
      ? emLotes(ownerIds, (lote) => fetchAll(() => supabase
          .from("rv_period_snapshots")
          .select("period, user_id, rv_full, prop_factor, reducer_pct, detail, department_id, position_id, manager_id, unit_ids")
          .eq("tenant_id", tenant.id)
          .in("user_id", lote)
          .order("id")))
      : Promise.resolve({ data: [] as { period: string; user_id: string; rv_full: number; prop_factor: number; reducer_pct: number; detail: unknown; department_id: string | null; position_id: string | null; manager_id: string | null; unit_ids: string[] }[] }),
    lotacaoCompletaP,
  ]);
  const mems = lotacaoCompleta?.data ?? memsOnda1;

  // O typegen (mantido à mão) não declara estas duas relações; o formato da
  // linha é declarado aqui e o cast acontece num ponto só.
  type EntryDb = Pick<Tables<"individual_goal_entries">,
    "id" | "goal_id" | "period" | "target_value" | "actual_value" | "weight" | "note" | "partial_value"
    | "rv_value" | "approval_status" | "approved_at" | "reproval_note"> & {
    anexos: Pick<Tables<"individual_goal_entry_attachments">, "id" | "path" | "filename" | "size" | "created_at">[] | null;
  };
  type VinculoDb = {
    id: string; user_id: string; position_id: string | null;
    admission_date: string | null; dismissed_at: string | null;
    historico: HistoricoFuncaoRow[] | null;
  };
  const entries = (entriesDb ?? []) as unknown as EntryDb[];
  const ownerMems = (ownerMemsDb ?? []) as unknown as VinculoDb[];

  const entriesByGoal = new Map<string, GoalEntryLite[]>();
  for (const e of entries) {
    const evidences: GoalEvidenceLite[] = [...(e.anexos ?? [])]
      .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0))
      .map((a) => ({ id: a.id, path: a.path, filename: a.filename, size: a.size }));
    const arr = entriesByGoal.get(e.goal_id) ?? [];
    arr.push({ period: e.period, target: e.target_value, actual: e.actual_value, weight: e.weight, note: e.note, partial: e.partial_value, status: e.approval_status, approvedAt: e.approved_at, reprovalNote: e.reproval_note, evidences });
    entriesByGoal.set(e.goal_id, arr);
  }

  const historicoDe = new Map<string, HistoricoFuncaoRow[]>();
  for (const m of ownerMems) historicoDe.set(m.id, m.historico ?? []);

  // Linha do tempo do valor cheio por dono: um ponto em cada mês em que o valor
  // pode mudar; a tela pega o último ponto <= competência
  const rvTimelines: { ownerId: string; from: string; value: number }[] = [];
  {
    const cfgs = rvCfgs ?? [];
    for (const m of ownerMems ?? []) {
      const linha = linhaDoTempoRv(
        m.user_id, trechosDeFuncao(historicoDe.get(m.id) ?? []), cfgs,
        { admissao: m.admission_date, desligamento: m.dismissed_at }, m.position_id,
      );
      for (const t of linha) rvTimelines.push({ ownerId: m.user_id, ...t });
    }
  }

  // Regras de redução configuradas pela empresa, já com as faixas penduradas.
  // Sem regra ativa a lista fica vazia, `redutoresDoMes` devolve fator 1 e o
  // valor pago é exatamente o de antes desta funcionalidade existir.
  const faixasPorRegra = new Map<string, { min: number; max: number | null; pct: number }[]>();
  for (const b of faixasRaw ?? []) {
    const arr = faixasPorRegra.get(b.rule_id) ?? [];
    arr.push({ min: b.min_qtd, max: b.max_qtd, pct: Number(b.reduction_pct) });
    faixasPorRegra.set(b.rule_id, arr);
  }
  const regrasRedutor: RegraRedutor[] = (regrasRaw ?? [])
    .map((r) => ({
      id: r.id, nome: r.name, fonte: r.source as "absence" | "sanction",
      absenceKind: r.absence_kind, absenceKinds: r.absence_kinds ?? [], sanctionTypeId: r.sanction_type_id,
      faixas: faixasPorRegra.get(r.id) ?? [],
    }))
    .filter((r) => r.faixas.length > 0); // motivo sem faixa não corta nada

  const kindsPorFaixa = kindsComRedutor(regrasRedutor);

  // Dias que NÃO contam na RV de cada dono: férias/afastamentos que descontam,
  // mais o que estiver fora do vínculo (antes da admissão, depois do
  // desligamento). Quem não tem nada aqui fica de fora do mapa e o fator é 1.
  //
  // O `kind` viaja junto porque `fatorRv` precisa dele para pular os tipos que já
  // são cobrados por faixa. E o filtro de `discounts_rv` saiu do banco para cá:
  // o proporcional continua olhando só quem desconta, e o redutor olha o tipo.
  const rvDias: RvDiasRow[] = ownerIds
    .map((ownerId) => {
      const m = (ownerMems ?? []).find((x) => x.user_id === ownerId);
      const minhas = (ausencias ?? []).filter((a) => a.user_id === ownerId);
      return {
        ownerId,
        ausencias: minhas
          // abonada não pesa nem na proporcionalidade nem na faixa: é isso que
          // "abonar" quer dizer
          .filter((a) => !a.waived)
          .filter((a) => a.discounts_rv || kindsPorFaixa.has(a.kind))
          .map((a) => ({ inicio: a.start_date, fim: a.end_date, kind: a.kind })),
        sancoes: (sancoes ?? [])
          .filter((x) => x.user_id === ownerId)
          .map((x) => ({ tipoId: x.sanction_type_id, data: x.occurred_on })),
        vinculo: { admissao: m?.admission_date ?? null, desligamento: m?.dismissed_at ?? null },
      };
    })
    .filter((r) => r.ausencias.length > 0 || r.sancoes.length > 0 || r.vinculo.admissao || r.vinculo.desligamento);

  // ---------------------------------------------------------- congelamento
  // Competência fechada não recalcula: o pote, o proporcional e o corte vêm do
  // retrato tirado no fechamento, e um lançamento retroativo de férias, atestado
  // ou punição deixa de mexer no que já foi pago.
  //
  // O atingimento continua vivo, porque ele tem o próprio fechamento por
  // lançamento. Aqui se trava o dinheiro; lá se trava o desempenho.
  const periodosFechados = (cadeados ?? []).map((c) => c.period);
  // nomes do vínculo carimbado no fechamento; retrato antigo (sem carimbo) fica sem
  const nomeSetor = new Map((deps ?? []).map((d) => [d.id, d.name]));
  const nomeCargo = new Map((cargos ?? []).map((c) => [c.id, c.name]));
  const nomeUnidade = new Map((unidadesTodas ?? []).map((u) => [u.id, u.name]));
  const nomeMembro = new Map<string, string>();
  for (const m of todosMembros) {
    if (m.profile?.id) nomeMembro.set(m.profile.id, m.profile.full_name ?? "");
  }
  const rvCongelados: RvCongeladoRow[] = (retratos ?? []).map((r) => ({
    period: r.period,
    ownerId: r.user_id,
    cheio: Number(r.rv_full),
    fator: Number(r.prop_factor),
    pctTotal: Number(r.reducer_pct),
    motivos: Array.isArray(r.detail)
      ? (r.detail as { motivo?: string; quantidade?: number; pct?: number }[]).map((d) => ({
          nome: String(d.motivo ?? ""), quantidade: Number(d.quantidade ?? 0), pct: Number(d.pct ?? 0),
        }))
      : [],
    vinculo: r.department_id || r.position_id || r.manager_id || (r.unit_ids ?? []).length
      ? {
          setor: r.department_id ? nomeSetor.get(r.department_id) ?? null : null,
          funcao: r.position_id ? nomeCargo.get(r.position_id) ?? null : null,
          gestor: r.manager_id ? nomeMembro.get(r.manager_id) || null : null,
          unidades: (r.unit_ids ?? []).map((u) => nomeUnidade.get(u)).filter((x): x is string => !!x),
        }
      : null,
  }));

  // mapa dono -> setor/subsetor + opcoes de filtro (so p/ quem ve multiplos colaboradores)
  const deptByUser = new Map<string, { dept: string | null; sub: string | null }>();
  for (const m of mems ?? []) deptByUser.set(m.user_id, { dept: m.department_id, sub: m.subdepartment_id });

  const todos = todosMembros
    .map((m) => ({ id: m.profile?.id ?? "", name: m.profile?.full_name ?? m.profile?.email ?? "-" }))
    .filter((m) => m.id)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  let departments: { id: string; name: string }[] = [];
  let subdepartments: { id: string; name: string; departmentId: string }[] = [];
  let members: { id: string; name: string }[] = [];
  if (canSeeMultiple) {
    // setor e subsetor deixam de ser recortados pelo time: com o escopo ampliável,
    // as metas em vista podem ser de qualquer setor. São catálogos pequenos e o
    // filtro é em memória.
    departments = (deps ?? []).map((d) => ({ id: d.id, name: d.name }));
    subdepartments = (subs ?? []).map((s) => ({ id: s.id, name: s.name, departmentId: s.department_id }));
    // Já a lista de quem pode RECEBER uma meta nova continua a CADEIA, porque é o
    // que canManageOwner (lib/actions/individual-goals.ts) vai aceitar. Oferecer
    // alguém que o servidor recusa é a definição de tela quebrada.
    const naCadeia = new Set([user.id, ...reportIds]);
    members = isAdmin ? todos : todos.filter((m) => naCadeia.has(m.id));
  }

  const goalRows: GoalRow[] = goalsNoEscopo.map((g) => {
    const ds = deptByUser.get(g.owner_id) ?? { dept: null, sub: null };
    return {
      id: g.id,
      name: g.name,
      description: g.description,
      unit: g.unit,
      direction: g.direction,
      partialPct: g.partial_pct,
      evidenceRequired: g.evidence_required,
      ownerId: g.owner_id,
      ownerName: (g.owner as unknown as { full_name: string | null } | null)?.full_name ?? "—",
      deptId: ds.dept,
      subdeptId: ds.sub,
      entries: entriesByGoal.get(g.id) ?? [],
    };
  });

  return (
    <div>
      <PageHeader title="Metas individuais" subtitle="Acompanhe o farol de metas de cada colaborador." />
      <IndividualGoalsFarol
        goals={goalRows}
        canManageOthers={canSeeMultiple}
        canCreateGoals={canCreateGoals}
        isAdmin={isAdmin}
        podeMetaPropria={role === "manager"}
        reportIds={reportIds}
        currentUserId={user.id}
        donoInicial={(await searchParams).colaborador}
        anoInicial={(await searchParams).ano}
        members={members}
        departments={departments}
        subdepartments={subdepartments}
        rvTimelines={rvTimelines}
        rvDias={rvDias}
        regrasRedutor={regrasRedutor}
        periodosFechados={periodosFechados}
        rvCongelados={rvCongelados}
        canLockPeriod={isAdmin}
      />
    </div>
  );
}
