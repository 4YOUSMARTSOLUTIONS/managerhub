import { requireContext, effectiveUnitFilter } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { moduleGate } from "@/lib/module-gate";
import { fetchAll, emLotes } from "@/lib/supabase/fetch-all";
import { fatorRv } from "@/lib/rv-proporcional";
import { kindsComRedutor, redutoresDoMes, type RegraRedutor } from "@/lib/rv-redutores";
import { poteDoMes, trechosDeFuncao, type HistoricoFuncaoRow } from "@/lib/rv-funcao";
import { mesDaPessoa, type MetaParaResultado, type MoedaDoMes } from "@/lib/resultados-equipe";
import { PageHeader } from "@/components/ui/PageHeader";
import { ResultadosEquipe, type PessoaResultado, type GestorOpcao } from "@/components/ResultadosEquipe";
import type { Enums } from "@/types/database";

/**
 * Resultados da equipe (LUIZ, 03/12/2026).
 *
 * O gestor vê como a equipe dele está nas metas individuais e na RV, mês a mês
 * e no ano, sem abrir uma pessoa de cada vez em Metas individuais.
 *
 * Decisões do LUIZ:
 *   - o gestor alcança a cadeia inteira, mas a tela abre só na equipe DIRETA,
 *     com a escolha de ver o resto da cadeia;
 *   - "equipe" é o cadastro ATUAL (o gestor de hoje), também nos meses passados;
 *   - entram gestores, Gerencial, DP, proprietário e administrador.
 *
 * Tudo é calculado aqui, no servidor, com os mesmos módulos puros da tela de
 * metas; a tela recebe só os números de cada pessoa por mês. As leituras usam o
 * service client DEPOIS de decidir o alcance: o DP enxerga a empresa nesta tela
 * mesmo sem a policy de metas abrir para ele.
 */
export default async function ResultadosEquipePage({
  searchParams,
}: {
  searchParams: Promise<{ ano?: string }>;
}) {
  const gate = await moduleGate("resultados_equipe");
  if (gate) return gate;

  const { tenant, user, role, unitScope, isDp } = await requireContext();
  const supabase = await createClient();
  const admin = createServiceClient();

  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const anoPedido = (await searchParams).ano ?? "";
  const ano = /^\d{4}$/.test(anoPedido) ? anoPedido : hoje.slice(0, 4);

  // Proprietário, administrador, Gerencial e DP veem a empresa; o gestor, a
  // própria cadeia (a mesma regra de alcance das metas individuais)
  const vejoEmpresa = role === "owner" || role === "admin" || role === "manager" || isDp;

  type VinculoDb = {
    id: string; user_id: string; manager_id: string | null; is_active: boolean;
    employee_code: string | null; position_id: string | null;
    admission_date: string | null; dismissed_at: string | null;
    profiles: { full_name: string | null } | null;
  };
  const [{ data: vinculosDb }, { data: cadeia }, { data: cargos }] = await Promise.all([
    fetchAll(() => admin.from("memberships")
      .select("id, user_id, manager_id, is_active, employee_code, position_id, admission_date, dismissed_at, profiles!memberships_user_id_fkey(full_name)")
      .eq("tenant_id", tenant.id).order("id")),
    vejoEmpresa ? Promise.resolve({ data: null }) : supabase.rpc("my_managed_memberships").eq("tenant_id", tenant.id),
    admin.from("positions").select("id, name").eq("tenant_id", tenant.id),
  ]);
  const vinculos = (vinculosDb ?? []) as unknown as VinculoDb[];
  const vinculoDe = new Map(vinculos.map((v) => [v.user_id, v]));

  // quem esta pessoa pode ver nesta tela
  let alcance = new Set<string>(
    vejoEmpresa
      ? vinculos.map((v) => v.user_id)
      : ((cadeia ?? []) as { user_id: string }[]).map((c) => c.user_id).filter((id) => id !== user.id),
  );

  // O seletor de unidade do topo recorta pela unidade da PESSOA (meta individual
  // não tem unidade própria). Quem não tem unidade nenhuma continua aparecendo,
  // como em Metas individuais.
  const unidades = effectiveUnitFilter(unitScope);
  if (unidades) {
    const { data: vu } = await fetchAll(() => admin.from("membership_units")
      .select("membership_id, unit_id").order("membership_id").order("unit_id"));
    const unidadesDoVinculo = new Map<string, string[]>();
    for (const x of vu ?? []) {
      const arr = unidadesDoVinculo.get(x.membership_id) ?? [];
      arr.push(x.unit_id);
      unidadesDoVinculo.set(x.membership_id, arr);
    }
    alcance = new Set([...alcance].filter((id) => {
      const v = vinculoDe.get(id);
      const us = v ? unidadesDoVinculo.get(v.id) ?? [] : [];
      return us.length === 0 || us.some((u) => unidades.includes(u));
    }));
  }

  // metas de quem está no alcance, com os lançamentos do ano
  const { data: metasDb } = await fetchAll(() => admin.from("individual_goals")
    .select("id, name, direction, partial_pct, owner_id").eq("tenant_id", tenant.id).order("id"));
  const metas = (metasDb ?? []).filter((g) => alcance.has(g.owner_id));
  const metaIds = metas.map((g) => g.id);
  const [{ data: lancamentos }, { data: periodosDb }] = await Promise.all([
    emLotes(metaIds, (lote) => fetchAll(() => admin.from("individual_goal_entries")
      .select("goal_id, period, target_value, actual_value, partial_value, weight, approval_status")
      .in("goal_id", lote).gte("period", `${ano}-01-01`).lte("period", `${ano}-12-01`).order("id"))),
    // os anos com lançamento, para o seletor de ano
    emLotes(metaIds, (lote) => fetchAll(() => admin.from("individual_goal_entries")
      .select("period").in("goal_id", lote).order("id"))),
  ]);
  const anos = [...new Set([...(periodosDb ?? []).map((p) => p.period.slice(0, 4)), ano, hoje.slice(0, 4)])]
    .sort().reverse();

  const lancamentosDaMeta = new Map<string, MetaParaResultado["entries"]>();
  for (const e of lancamentos ?? []) {
    const arr = lancamentosDaMeta.get(e.goal_id) ?? [];
    arr.push({
      period: e.period.slice(0, 10), target: Number(e.target_value), actual: e.actual_value == null ? null : Number(e.actual_value),
      partial: e.partial_value == null ? null : Number(e.partial_value), weight: Number(e.weight ?? 0),
      status: e.approval_status as Enums<"goal_entry_status">,
    });
    lancamentosDaMeta.set(e.goal_id, arr);
  }
  const metasDoDono = new Map<string, MetaParaResultado[]>();
  for (const g of metas) {
    const entries = lancamentosDaMeta.get(g.id) ?? [];
    if (entries.length === 0) continue;
    const arr = metasDoDono.get(g.owner_id) ?? [];
    arr.push({ nome: g.name, direction: g.direction, partialPct: g.partial_pct, entries });
    metasDoDono.set(g.owner_id, arr);
  }
  const donos = [...metasDoDono.keys()];
  const vinculosDosDonos = donos.map((id) => vinculoDe.get(id)).filter((v): v is VinculoDb => !!v);

  // o dinheiro: a mesma resolução das metas individuais e do fechamento
  const [{ data: cfgs }, { data: historico }, { data: ausencias }, { data: sancoes },
         { data: regrasRaw }, { data: faixasRaw }, { data: cadeados }, { data: retratos }] = await Promise.all([
    admin.from("individual_rv_config").select("scope, position_id, user_id, effective_from, value").eq("tenant_id", tenant.id),
    emLotes(vinculosDosDonos.map((v) => v.id), (lote) => fetchAll(() => admin.from("membership_history")
      .select("membership_id, effective_from, effective_to, position_id").in("membership_id", lote).order("id"))),
    emLotes(donos, (lote) => fetchAll(() => admin.from("employee_absences")
      .select("user_id, kind, start_date, end_date, discounts_rv, waived").eq("tenant_id", tenant.id).in("user_id", lote).order("id"))),
    emLotes(donos, (lote) => fetchAll(() => admin.from("employee_sanctions")
      .select("user_id, sanction_type_id, occurred_on").eq("tenant_id", tenant.id).in("user_id", lote).order("id"))),
    admin.from("rv_reducer_rules").select("id, name, source, absence_kind, absence_kinds, sanction_type_id").eq("tenant_id", tenant.id).eq("active", true).order("sort"),
    admin.from("rv_reducer_bands").select("rule_id, min_qtd, max_qtd, reduction_pct").eq("tenant_id", tenant.id).order("min_qtd"),
    admin.from("rv_period_locks").select("period").eq("tenant_id", tenant.id),
    emLotes(donos, (lote) => fetchAll(() => admin.from("rv_period_snapshots")
      .select("period, user_id, rv_full, prop_factor, reducer_pct").eq("tenant_id", tenant.id).in("user_id", lote)
      .gte("period", `${ano}-01-01`).lte("period", `${ano}-12-01`).order("id"))),
  ]);

  const faixasPorRegra = new Map<string, { min: number; max: number | null; pct: number }[]>();
  for (const b of faixasRaw ?? []) {
    const arr = faixasPorRegra.get(b.rule_id) ?? [];
    arr.push({ min: b.min_qtd, max: b.max_qtd, pct: Number(b.reduction_pct) });
    faixasPorRegra.set(b.rule_id, arr);
  }
  const regras: RegraRedutor[] = (regrasRaw ?? [])
    .map((r) => ({
      id: r.id, nome: r.name, fonte: r.source as "absence" | "sanction",
      absenceKind: r.absence_kind, absenceKinds: r.absence_kinds ?? [], sanctionTypeId: r.sanction_type_id,
      faixas: faixasPorRegra.get(r.id) ?? [],
    }))
    .filter((r) => r.faixas.length > 0);
  const kindsPorFaixa = kindsComRedutor(regras);

  const historicoDe = new Map<string, HistoricoFuncaoRow[]>();
  for (const h of historico ?? []) {
    const arr = historicoDe.get(h.membership_id) ?? [];
    arr.push(h);
    historicoDe.set(h.membership_id, arr);
  }
  const fechados = new Set((cadeados ?? []).map((c) => c.period.slice(0, 10)));
  const retratoDe = new Map((retratos ?? []).map((r) => [`${r.period.slice(0, 10)}|${r.user_id}`, r]));

  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, "0")}-01`);
  const nomeCargo = new Map((cargos ?? []).map((c) => [c.id, c.name]));

  const pessoas: PessoaResultado[] = vinculosDosDonos.map((v) => {
    const minhasAus = (ausencias ?? []).filter((a) => a.user_id === v.user_id)
      // abonada não pesa; o proporcional olha quem desconta e o redutor, o tipo
      .filter((a) => !a.waived)
      .filter((a) => a.discounts_rv || kindsPorFaixa.has(a.kind))
      .map((a) => ({ inicio: a.start_date, fim: a.end_date, kind: a.kind as string }));
    const minhasSanc = (sancoes ?? []).filter((s) => s.user_id === v.user_id)
      .map((s) => ({ tipoId: s.sanction_type_id, data: s.occurred_on }));
    const trechos = trechosDeFuncao(historicoDe.get(v.id) ?? []);
    const vinculo = { admissao: v.admission_date, desligamento: v.dismissed_at };

    const moedaDo = (period: string): MoedaDoMes => {
      // competência fechada: o retrato ganha do cálculo ao vivo
      const retrato = fechados.has(period) ? retratoDe.get(`${period}|${v.user_id}`) : undefined;
      if (retrato) {
        return {
          cheio: Number(retrato.rv_full) > 0 ? Number(retrato.rv_full) : null,
          fator: Number(retrato.prop_factor),
          fatorRedutor: 1 - Number(retrato.reducer_pct) / 100,
        };
      }
      const cheio = poteDoMes(period, v.user_id, trechos, cfgs ?? [], vinculo, v.position_id);
      return {
        cheio: cheio > 0 ? cheio : null,
        fator: fatorRv(period, minhasAus, vinculo, kindsPorFaixa).fator,
        fatorRedutor: redutoresDoMes(period, minhasAus.map((a) => ({ kind: a.kind ?? "", inicio: a.inicio, fim: a.fim })), minhasSanc, regras).fator,
      };
    };

    const minhasMetas = metasDoDono.get(v.user_id) ?? [];
    const resultado = meses.map((p) => mesDaPessoa(minhasMetas, p, moedaDo(p)));
    return {
      id: v.user_id,
      nome: v.profiles?.full_name ?? "—",
      matricula: v.employee_code,
      funcao: v.position_id ? nomeCargo.get(v.position_id) ?? null : null,
      gestorId: v.manager_id,
      ativo: v.is_active,
      meses: resultado.map((r) => r?.somas ?? null),
      metas: resultado.map((r) => r?.metas ?? []),
    };
  });

  // o organograma de quem está no alcance, para a tela subir a cadeia de cada
  // gestor (inclusive gestores intermediários sem meta)
  const chefes: Record<string, string | null> = {};
  for (const v of vinculos) if (alcance.has(v.user_id) || v.user_id === user.id) chefes[v.user_id] = v.manager_id;

  // gestores escolhíveis: quem tem alguém com meta abaixo de si no alcance
  const comMeta = new Set(pessoas.map((p) => p.id));
  const temAbaixoComMeta = (gestorId: string) => {
    const fila = [gestorId];
    const visto = new Set<string>();
    while (fila.length) {
      const g = fila.shift()!;
      for (const [id, chefe] of Object.entries(chefes)) {
        if (chefe !== g || visto.has(id)) continue;
        if (comMeta.has(id)) return true;
        visto.add(id);
        fila.push(id);
      }
    }
    return false;
  };
  const candidatos = new Set<string>(Object.values(chefes).filter((x): x is string => !!x));
  if (!vejoEmpresa) candidatos.add(user.id);
  const gestores: GestorOpcao[] = [...candidatos]
    .filter((id) => (id === user.id || alcance.has(id) || vejoEmpresa) && temAbaixoComMeta(id))
    .map((id) => ({ id, nome: vinculoDe.get(id)?.profiles?.full_name ?? "—" }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  return (
    <div>
      <PageHeader
        title="Resultados da equipe"
        subtitle="Como a equipe está nas metas individuais e na remuneração variável, mês a mês e no ano."
      />
      <ResultadosEquipe
        ano={ano}
        anos={anos}
        hoje={hoje}
        meuId={user.id}
        vejoEmpresa={vejoEmpresa}
        pessoas={pessoas}
        chefes={chefes}
        gestores={gestores}
      />
    </div>
  );
}
