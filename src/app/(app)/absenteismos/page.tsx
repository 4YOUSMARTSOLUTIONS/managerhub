import { requireContext, getMembers, effectiveUnitFilter } from "@/lib/tenant";
import { EntrevistasDeAbsenteismo } from "@/components/absenteismo/EntrevistasDeAbsenteismo";
import { listarEntrevistas } from "@/lib/actions/entrevistas";
import { limitesDoMes } from "@/lib/entrevistas";
import { createClient } from "@/lib/supabase/server";
import type { Cruzamento } from "@/lib/absenteismo-cruzamento";
import { minhaEquipe } from "@/lib/team";
import { moduleGate } from "@/lib/module-gate";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { AbsenteismosManager, type AbsenteismoRow, type EventoPonto, type LinhaAbono } from "@/components/AbsenteismosManager";
import { AusentesAgora } from "@/components/AusentesAgora";
import { fetchAll } from "@/lib/supabase/fetch-all";

/**
 * Absenteísmos.
 *
 * O gestor registra que alguém não veio (ou saiu por algumas horas), sem saber o motivo, e o comunicado
 * por e-mail sai na hora. Depois, com a situação esclarecida, ele
 * confirma o que foi (falta, atestado, licença), anexa o documento e envia ao
 * DP. Só a aprovação do DP cria a linha em `employee_absences`, que é a base
 * que a remuneração variável lê.
 *
 * O dado clínico (CID, médico, local) NÃO vem nesta consulta: ele mora em
 * `absenteismo_atestados` e é lido sob demanda, um por vez, pela RPC
 * `absenteismo_atestado`. Sem isso, o diagnóstico de dezenas de pessoas viajaria
 * no payload da listagem mesmo sem a tela mostrar.
 */
// a leitura do atestado com IA (foto, modelo maior) passa fácil dos 15 s padrão
export const maxDuration = 60;

export default async function AbsenteismosPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string; lancamento?: string }>;
}) {
  const gate = await moduleGate("absenteismos");
  if (gate) return gate;

  const { tenant, user, role, unitScope, isDp, isGente, veAusentes } = await requireContext();
  // Ausentes agora (LUIZ, 07/12/2026): a data de hoje no fuso da empresa, e a
  // aba que mostra quem está fora (a empresa toda, pelo seletor do topo)
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const abaAusentes = <AusentesAgora hoje={hoje} unidades={effectiveUnitFilter(unitScope)} />;
  const ehDp = isDp;
  // A Área de Gente (LUIZ, 19/11/2026) vê a empresa inteira como o DP, sem
  // agir: a RLS dá a leitura e as RPCs de escrita a recusam
  const veEmpresa = ehDp || isGente;
  // Menu não é autorização: quem digitar a URL na mão para aqui.
  const podeAbrir = veEmpresa || role === "manager" || role === "team_lead";
  const supabase = await createClient();

  // só a marca "Vê os ausentes do momento": a aba Ausentes agora, e nada mais
  if (!podeAbrir && veAusentes) {
    return (
      <div>
        <PageHeader title="Absenteísmos" subtitle="Ausentes agora: quem está fora numa data" />
        {abaAusentes}
      </div>
    );
  }

  if (!podeAbrir) {
    return (
      <div>
        <PageHeader title="Absenteísmos" />
        <EmptyState
          title="Acesso restrito"
          description="A ausência é lançada pelo gestor da pessoa e aprovada pelo DP. Quem não faz nem uma coisa nem outra não acompanha lançamentos por aqui."
        />
      </div>
    );
  }

  const equipe = ehDp ? [] : await minhaEquipe(supabase, tenant.id);

  if (!veEmpresa && equipe.length === 0) {
    return (
      <div>
        <PageHeader title="Absenteísmos" subtitle={tenant.name} />
        <EmptyState
          title="Nada para lançar por aqui"
          description="A ausência é lançada pelo gestor da pessoa. Assim que houver alguém sob sua gestão, o formulário aparece nesta tela."
        />
        {/* o gestor sem equipe ainda acompanha quem está fora */}
        <div style={{ marginTop: "1.2rem" }}>{abaAusentes}</div>
      </div>
    );
  }

  const unidades = effectiveUnitFilter(unitScope);

  // Entrevista de absenteísmo (LUIZ, 09/12/2026): o mês corrente pelo dia do
  // retorno, mais todas as pendentes; o número da aba é o que a pessoa tem a fazer
  const mesAtual = hoje.slice(0, 7);
  const { de: deMes, ate: ateMes } = limitesDoMes(mesAtual);
  const entrevistasP = listarEntrevistas(deMes, ateMes);

  let lista = supabase
    .from("absenteismo_lancamentos")
    .select("*")
    .eq("tenant_id", tenant.id)
    .order("occurred_on", { ascending: false })
    .limit(500);
  if (unidades) lista = lista.or(`snap_unit_id.in.(${unidades.join(",")}),snap_unit_id.is.null`);

  /**
   * Abonos e compensações (LUIZ, 24 e 27/11/2026): `waived` cobre os dois, numa consulta própria e
   * sem o teto de 500 da lista, senão o abono antigo ainda por lançar sumiria da
   * aba. Só para quem vê a fila do DP (a aba é dele e da Área de Gente). Vem
   * qualquer situação: o aprovado é o trabalho, e o cancelado DEPOIS de lançado
   * precisa voltar para ser retirado do ponto. A tela faz o recorte.
   */
  const abonosP = veEmpresa
    ? Promise.all([
        fetchAll(() => {
          let q = supabase.from("absenteismo_lancamentos").select("*")
            .eq("tenant_id", tenant.id).eq("waived", true)
            .order("occurred_on", { ascending: false }).order("id");
          if (unidades) q = q.or(`snap_unit_id.in.(${unidades.join(",")}),snap_unit_id.is.null`);
          return q;
        }),
        fetchAll(() => supabase.from("absenteismo_ponto").select("lancamento_id, lancado_por, lancado_em")
          .eq("tenant_id", tenant.id).order("lancamento_id")),
        // cada marca no ponto, para a ficha (LUIZ, 27/11/2026)
        fetchAll(() => supabase.from("absenteismo_ponto_historico").select("id, lancamento_id, acao, por, em")
          .eq("tenant_id", tenant.id).order("em").order("id")),
      ])
    : null;

  const [
    { data: lancamentos }, membros, { data: tipos },
    { data: vinculos }, { data: deps }, { data: subs }, { data: cargos },
    { data: vinculoUnidades }, { data: unidadesTodas },
    { data: regrasRedutor }, { data: faixasRedutor }, cruzamentosP,
  ] = await Promise.all([
    lista,
    getMembers(tenant.id),
    supabase
      .from("absence_types")
      .select("id, name, description, kind, requires_document, requires_medical, requires_companion, requires_kinship, discounts_rv_default, active, abono, compensacao")
      .eq("tenant_id", tenant.id)
      .order("sort").order("name"),
    // fetchAll: a empresa passa de 1000 vínculos (ativos e desligados) e o
    // PostgREST cortava o resto calado, deixando o cadastro de quem ficou de
    // fora em branco no lançamento
    fetchAll(() => supabase
      .from("memberships")
      .select("id, user_id, employee_code, department_id, subdepartment_id, position_id, manager_id, fora_da_folha")
      .eq("tenant_id", tenant.id)
      .order("id")),
    supabase.from("departments").select("id, name").eq("tenant_id", tenant.id),
    supabase.from("subdepartments").select("id, name").eq("tenant_id", tenant.id),
    supabase.from("positions").select("id, name").eq("tenant_id", tenant.id),
    fetchAll(() => supabase.from("membership_units").select("membership_id, unit_id").order("membership_id").order("unit_id")),
    supabase.from("units").select("id, name").eq("tenant_id", tenant.id),
    // para a tela dizer o efeito REAL do tipo escolhido na remuneração
    // variável: um comportamento com faixa de redutor ativa corta por faixa e
    // não desconta os dias de novo na proporcionalidade
    supabase.from("rv_reducer_rules").select("id, absence_kind, absence_kinds").eq("tenant_id", tenant.id).eq("source", "absence").eq("active", true),
    supabase.from("rv_reducer_bands").select("rule_id").eq("tenant_id", tenant.id),
    // na fila do DP, os que cruzam com outro registro (LUIZ, 01/12/2026)
    veEmpresa ? supabase.rpc("absenteismo_cruzamentos_na_fila", { p_tenant: tenant.id }) : null,
  ]);
  if (cruzamentosP?.error) console.error("[absenteismo] cruzamentos na fila", cruzamentosP.error.message);

  const nomePorId = new Map<string, string>();
  for (const m of membros) {
    if (m.profile?.id) nomePorId.set(m.profile.id, m.profile.full_name ?? "");
  }

  const alcance = ehDp ? [...nomePorId.keys()] : equipe;

  const nomeDep = new Map((deps ?? []).map((d) => [d.id, d.name]));
  const nomeSub = new Map((subs ?? []).map((s) => [s.id, s.name]));
  const nomeCargo = new Map((cargos ?? []).map((c) => [c.id, c.name]));
  const nomeUnidade = new Map((unidadesTodas ?? []).map((u) => [u.id, u.name]));
  const unidadePorVinculo = new Map((vinculoUnidades ?? []).map((vu) => [vu.membership_id, vu.unit_id]));
  const vinculoPorUsuario = new Map((vinculos ?? []).map((v) => [v.user_id, v]));

  // quem está fora da folha (sócios) não tem absenteísmo (LUIZ, 27/11/2026)
  const pessoas = alcance
    .filter((id) => id !== user.id && !vinculoPorUsuario.get(id)?.fora_da_folha)
    .map((id) => {
      const v = vinculoPorUsuario.get(id);
      const unitId = v ? unidadePorVinculo.get(v.id) ?? null : null;
      return {
        id,
        name: nomePorId.get(id) ?? "",
        matricula: v?.employee_code ?? null,
        setor: v?.department_id ? nomeDep.get(v.department_id) ?? null : null,
        subsetor: v?.subdepartment_id ? nomeSub.get(v.subdepartment_id) ?? null : null,
        funcao: v?.position_id ? nomeCargo.get(v.position_id) ?? null : null,
        gestor: v?.manager_id ? nomePorId.get(v.manager_id) ?? null : null,
        unidade: unitId ? nomeUnidade.get(unitId) ?? null : null,
      };
    })
    .filter((p) => p.name)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  type Lancamento = NonNullable<typeof lancamentos>[number];
  const paraLinha = (l: Lancamento): AbsenteismoRow => ({
    id: l.id,
    status: l.status,
    userId: l.user_id,
    occurredOn: l.occurred_on,
    reasonNote: l.reason_note,
    absenceTypeId: l.absence_type_id,
    typeName: l.snap_type_name,
    kind: l.snap_kind,
    requiresDocument: l.snap_requires_document,
    requiresMedical: l.snap_requires_medical,
    startDate: l.start_date,
    endDate: l.end_date,
    discountsRv: l.discounts_rv,
    note: l.note,
    kinship: l.kinship_of_deceased,
    workAccident: l.work_accident,
    certificateKind: l.certificate_kind,
    waived: l.waived,
    tratamento: l.tratamento ?? (l.waived ? "abono" : null),
    hoursStart: l.hours_start,
    hoursEnd: l.hours_end,
    partialDay: l.partial_day,
    primeiroDia: l.primeiro_dia,
    ausenciaInicio: l.ausencia_inicio,
    ausenteAte: l.ausente_ate,
    fullName: l.snap_full_name,
    employeeCode: l.snap_employee_code,
    departmentName: l.snap_department_name,
    subdepartmentName: l.snap_subdepartment_name,
    positionName: l.snap_position_name,
    managerName: l.snap_manager_name,
    unitName: l.snap_unit_name,
    docPath: l.doc_path,
    docFilename: l.doc_filename,
    createdBy: l.created_by,
    createdByName: nomePorId.get(l.created_by) ?? null,
    submittedAt: l.submitted_at,
    decidedAt: l.decided_at,
    decidedByName: l.decided_by ? nomePorId.get(l.decided_by) ?? null : null,
    decisionNote: l.decision_note,
    cancelledAt: l.cancelled_at,
    cancelNote: l.cancel_note,
    emailStatus: l.email_status,
    emailAt: l.email_at,
    importado: l.importado,
    comunicadoImportado: l.comunicado_importado_por != null,
    importadoPorName: l.comunicado_importado_por ? nomePorId.get(l.comunicado_importado_por) ?? null : null,
    faltaContinua: l.falta_continua,
    reverEm: l.rever_em,
    faltaEncerradaNoDesligamento: l.falta_encerrada_no_desligamento,
  });
  const rows: AbsenteismoRow[] = (lancamentos ?? []).map(paraLinha);

  let abonos: LinhaAbono[] | null = null;
  const historicoPonto: Record<string, EventoPonto[]> = {};
  if (abonosP) {
    const [{ data: lancAbonos, error: erroAbonos }, { data: marcas, error: erroMarcas }, { data: passos }] = await abonosP;
    for (const h of passos ?? []) {
      (historicoPonto[h.lancamento_id] ??= []).push({
        acao: h.acao, porName: h.por ? nomePorId.get(h.por) ?? null : null, em: h.em,
      });
    }
    if (erroAbonos || erroMarcas) console.error("[absenteismo] abonos no ponto", erroAbonos?.message ?? erroMarcas?.message);
    const marcaPorLancamento = new Map((marcas ?? []).map((m) => [m.lancamento_id, m]));
    abonos = ((lancAbonos ?? []) as Lancamento[])
      .map((l) => {
        const m = marcaPorLancamento.get(l.id);
        return {
          ...paraLinha(l),
          pontoEm: m?.lancado_em ?? null,
          pontoPorName: m?.lancado_por ? nomePorId.get(m.lancado_por) ?? null : null,
        };
      })
      // o aprovado é o trabalho; o que não é mais aprovado só volta se já foi ao ponto
      .filter((a) => a.status === "aprovado" || a.pontoEm);
  }

  // Regra sem faixa não corta nada, então só conta quem tem as duas coisas. É o
  // mesmo recorte que /metas faz antes de calcular.
  const regrasComFaixa = new Set((faixasRedutor ?? []).map((f) => f.rule_id));
  // todos os tipos que a regra soma, não só o principal (LUIZ, 16/11/2026)
  const kindsComRedutor = [...new Set(
    (regrasRedutor ?? [])
      .filter((r) => regrasComFaixa.has(r.id))
      .flatMap((r) => (r.absence_kinds?.length ? r.absence_kinds : r.absence_kind ? [r.absence_kind] : [])),
  )];

  return (
    <div>
      <PageHeader
        title="Absenteísmos"
        subtitle="A ausência só vale de verdade depois que o DP aprova"
      />
      <AbsenteismosManager
        rows={rows}
        pessoas={pessoas}
        equipe={equipe}
        tipos={(tipos ?? []).map((t) => ({
          id: t.id, name: t.name, description: t.description, kind: t.kind,
          requiresDocument: t.requires_document, requiresMedical: t.requires_medical,
          requiresCompanion: t.requires_companion, requiresKinship: t.requires_kinship,
          discountsRvDefault: t.discounts_rv_default, active: t.active, abono: t.abono, compensacao: t.compensacao,
        }))}
        unidades={(unidadesTodas ?? [])
          .filter((u) => !unidades || unidades.includes(u.id))
          .map((u) => ({ id: u.id, name: u.name }))}
        kindsComRedutor={kindsComRedutor}
        meuId={user.id}
        podeDecidir={ehDp}
        veEmpresa={veEmpresa}
        podeCancelarAprovado={role === "owner" || role === "admin"}
        // só o proprietário (LUIZ, 16/11/2026); a action e a RPC conferem de novo
        podeImportarHistorico={role === "owner"}
        cruzamentos={(cruzamentosP?.data ?? {}) as unknown as Record<string, Cruzamento>}
        abonos={abonos}
        // o histórico do ponto só para quem vê a aba (DP e Área de Gente)
        historicoPonto={abonos ? historicoPonto : null}
        abaAusentes={abaAusentes}
        abaEntrevistas={await (async () => {
          const r = await entrevistasP;
          const dados = "error" in r ? { link: null, ligado: false, itens: [] } : r;
          const aFazer = dados.itens.filter((e) => e.status === "pendente" && e.podeMarcar
            && (!unidades || !e.unidadeId || unidades.includes(e.unidadeId))).length;
          return {
            label: `Entrevistas (${aFazer})`,
            content: <EntrevistasDeAbsenteismo inicial={dados} mesInicial={mesAtual} hoje={hoje} unidades={unidades} />,
          };
        })()}
        abaInicial={(await searchParams).aba === "abonos" && abonos ? "abonos"
          : (await searchParams).aba === "ausentes" ? "ausentes"
          : (await searchParams).aba === "entrevistas" ? "entrevistas" : undefined}
        // "Abrir o lançamento" do e-mail (LUIZ, 08/12/2026); quem não alcança o
        // lançamento (RLS) simplesmente não o encontra na lista e fica nela
        lancamentoInicial={/^[0-9a-f-]{36}$/i.test((await searchParams).lancamento ?? "") ? (await searchParams).lancamento : undefined}
      />
    </div>
  );
}
