"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { MonthInput } from "@/components/ui/MonthInput";
import { YearSelect } from "@/components/ui/YearSelect";
import { EmptyState } from "@/components/ui/EmptyState";
import { SearchSelect } from "@/components/SearchSelect";
import { ImportAreaGoalsDialog } from "@/components/ImportAreaGoalsDialog";
import { Dropdown } from "@/components/ui/Dropdown";
import { BotaoFiltros, PainelDeFiltros } from "@/components/ui/Filtros";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { ImportAreaEntriesDialog } from "@/components/ImportAreaEntriesDialog";
import { ExportButton } from "@/components/ui/ExportButton";
import { IconImport } from "@/components/ui/ImpExpIcons";
import {
  createAreaGoal, updateAreaGoal, deleteAreaGoal, upsertAreaEntry,
} from "@/lib/actions/area-goals";
import { GOAL_DIRECTION, AREA_GOAL_KIND, CONSOLIDATION_LABEL, isMetaBinaria } from "@/lib/constants";
import { farolAttainment, type FarolStatus } from "@/lib/goals-farol";
import { shortName, formatValorComUnidade } from "@/lib/format";
import type { Enums } from "@/types/database";
import { confirmDialog } from "@/components/ui/confirm";

export type AreaEntryLite = { unitId: string | null; period: string; target: number | null; actual: number | null; numerator: number | null; denominator: number | null };
export type AreaGoalRow = {
  id: string;
  name: string;
  description: string | null;
  unit: string;
  kind: Enums<"area_goal_kind">;
  direction: Enums<"goal_direction">;
  consolidation: Enums<"area_consolidation">;
  departmentId: string | null;
  departmentName: string | null;
  subdepartmentId: string | null;
  subdepartmentName: string | null;
  unitId: string | null; // null = todas as unidades (Grupo)
  unitName: string | null;
  parentId: string | null; // IC pai (hierarquia)
  /** quem cadastrou: é quem pode editar e excluir, além da administração */
  createdById: string | null;
  ownerId: string | null;
  ownerName: string | null;
  entries: AreaEntryLite[];
};
export type Opt = { id: string; name: string };
export type SubOpt = { id: string; name: string; departmentId: string };
export type Member = { id: string; name: string };

/**
 * Mes de abertura do farol: o ANTERIOR, nao o corrente.
 *
 * Meta mensal se apura depois que o mes fecha. Abrir em agosto significava cair
 * num mes ainda em curso, sempre vazio, e obrigar o usuario a voltar um mes toda
 * vez que entra na tela.
 */
function mesAnterior() {
  const d = new Date();
  d.setDate(1); // evita o salto de 31/03 para 03/03 ao voltar um mes
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function nowYear() {
  return String(new Date().getFullYear());
}
const periodOf = (month: string) => `${month}-01`;
const monthLabel = (month: string) => { const [y, m] = month.split("-"); return `${m}/${y}`; };
const GROUP = "__grupo__";
const BAR_COLOR: Record<FarolStatus, string> = { atingida: "var(--mh-success)", parcial: "var(--mh-warning)", nao_atingida: "var(--mh-danger)", pendente: "transparent" };
const VAL_COLOR: Record<FarolStatus, string> = { atingida: "var(--mh-success)", parcial: "var(--mh-warning)", nao_atingida: "var(--mh-danger)", pendente: "var(--text-muted)" };

// a regra de formatar valor com unidade agora mora em lib/format, compartilhada
// com o farol das metas individuais: enquanto era privada daqui, aquela tela
// mostrava os números sem unidade nenhuma
const fmtValue = formatValorComUnidade;

type Resolved = { target: number | null; actual: number | null; computed: boolean };

// Acumulador unificado: agrega um conjunto de lançamentos (já filtrados por
// período/unidade) segundo o tipo de cálculo do indicador. Vale tanto para o
// consolidado entre unidades (Grupo) quanto para o acumulado anual.
function accumulate(consolidation: Enums<"area_consolidation">, unit: string, entries: AreaEntryLite[]): Resolved {
  if (entries.length === 0) return { target: null, actual: null, computed: false };
  const nn = (xs: (number | null)[]) => xs.filter((v): v is number => v != null);
  const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);

  if (consolidation === "razao") {
    // razão: Σnumerador ÷ Σdenominador (nunca média dos %); meta % é constante
    const nums = nn(entries.map((e) => e.numerator));
    const dens = nn(entries.map((e) => e.denominator));
    const den = sum(dens);
    const target = nn(entries.map((e) => e.target))[0] ?? null;
    if (dens.length === 0 || den === 0) return { target, actual: null, computed: true };
    const scale = unit.trim() === "%" ? 100 : 1;
    return { target, actual: (sum(nums) / den) * scale, computed: true };
  }

  const targets = nn(entries.map((e) => e.target));
  const actuals = nn(entries.map((e) => e.actual));
  if (consolidation === "media") {
    const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
    return { target: avg(targets), actual: avg(actuals), computed: true };
  }
  // soma (e manual, ao acumular os lançamentos mensais do Grupo no ano)
  return {
    target: targets.length ? sum(targets) : null,
    actual: actuals.length ? sum(actuals) : null,
    computed: true,
  };
}

// chave que agrupa indicadores do mesmo KPI (mesmo nome + cálculo + medida)
const kpiKey = (g: AreaGoalRow) => `${g.name.trim().toLowerCase()}|${g.consolidation}|${g.unit.trim().toLowerCase()}`;

export function AreaGoalsFarol({
  goals, departments, subdepartments, units, members, isAdmin, podeCriarIndicador = false, currentUserId, scopedUnitId = null,
  unidadesExtras = [], deptPadrao = "", subPadrao = "",
}: {
  goals: AreaGoalRow[];
  departments: Opt[];
  subdepartments: SubOpt[];
  units: Opt[];
  members: Member[];
  /** administração da empresa (owner/admin): mexe em qualquer indicador */
  isAdmin: boolean;
  /** cadastra indicador novo: a administração e quem lidera (Gerencial, Gestor) */
  podeCriarIndicador?: boolean;
  currentUserId: string;
  scopedUnitId?: string | null; // unidade do filtro global (trava o seletor)
  /** unidades fora do vínculo que a pessoa alcança por responder por meta lá */
  unidadesExtras?: Opt[];
  /** setor do próprio usuário: a tela abre recortada por ele */
  deptPadrao?: string;
  /** subsetor do próprio usuário; quando existe, é ele que manda */
  subPadrao?: string;
}) {
  // SETOR É ESCOLHA ÚNICA E OBRIGATÓRIA: farol de área é sempre o farol DE UM
  // setor, e somar dois no mesmo quadro produz um número que não é de ninguém.
  // Não existe "Todos" aqui. Como o painel fica fechado por padrão, o nome do
  // setor vai escrito no próprio botão Filtros.
  //
  // Subsetor e responsável seguem múltiplos: dentro do mesmo setor, comparar dois
  // subsetores ou dois responsáveis é leitura legítima.
  const [deptId, setDeptId] = useState(deptPadrao);
  const [subIds, setSubIds] = useState<string[]>(subPadrao ? [subPadrao] : []);
  const [ownerIds, setOwnerIds] = useState<string[]>([]);
  const [mode, setMode] = useState<"mes" | "ano">("mes");
  const [month, setMonth] = useState(mesAnterior());
  const [year, setYear] = useState(nowYear());
  // anos que têm lançamento: entram na lista do seletor de ano
  const periodosCarregados = useMemo(() => goals.flatMap((g) => g.entries.map((e) => e.period)), [goals]);
  // A unidade vem do filtro global do cabeçalho; "Todas" = Grupo consolidado.
  //
  // A EXCEÇÃO: quem responde por meta de uma unidade fora do seu vínculo ganha um
  // seletor aqui, e só aqui. O do topo não serve para isso porque vale para o
  // sistema inteiro — mexer nele daria Filial em chamados, ações e reuniões
  // também. Este fica ao lado do Período, some para quem não tem unidade extra
  // (que é quase todo mundo), e não escreve o cookie global.
  const [unidadeEscolhida, setUnidadeEscolhida] = useState<string>(scopedUnitId ?? GROUP);
  const temExtras = unidadesExtras.length > 0;
  const unitSel = temExtras ? unidadeEscolhida : scopedUnitId ?? GROUP;
  // as duas listas juntas resolvem o nome da unidade em qualquer lugar da tela
  const unidadesVisiveis = useMemo(() => [...units, ...unidadesExtras], [units, unidadesExtras]);
  const [editGoal, setEditGoal] = useState<AreaGoalRow | null>(null);
  // edição do KPI inteiro, a partir da linha consolidada: ali a linha não é uma
  // meta, é o conjunto das unidades, então o que se edita é o conjunto
  const [editKpi, setEditKpi] = useState<AreaGoalRow[] | null>(null);
  const [entryGoal, setEntryGoal] = useState<AreaGoalRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggleCollapse = (name: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n; });

  /**
   * Setor efetivo. Como o campo é obrigatório, precisa de um valor sempre:
   *  1. o setor da pessoa, quando ela tem;
   *  2. senão, o primeiro setor que de fato TEM meta cadastrada — abrir num setor
   *     vazio faria a tela parecer quebrada logo de cara;
   *  3. senão, o primeiro do catálogo.
   * Derivado, não efeito: se o setor escolhido sumir do catálogo, cai sozinho.
   */
  const deptComMeta = useMemo(() => {
    const s = new Set<string>();
    for (const g of goals) if (g.departmentId) s.add(g.departmentId);
    return s;
  }, [goals]);
  const deptEfetivo = useMemo(() => {
    if (deptId && departments.some((d) => d.id === deptId)) return deptId;
    return departments.find((d) => deptComMeta.has(d.id))?.id ?? departments[0]?.id ?? "";
  }, [deptId, departments, deptComMeta]);

  // subsetor cascateia pelo setor escolhido, então não precisa mais do nome do
  // setor por cima: dentro de um setor só, "Financeiro" não é ambíguo
  const subOpts = useMemo(
    () => subdepartments
      .filter((s) => s.departmentId === deptEfetivo)
      .map((s) => ({ value: s.id, label: s.name }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    [subdepartments, deptEfetivo],
  );
  /**
   * Subsetores efetivos: derivado, não zerado na troca de setor.
   *
   * Limpar a escolha ao trocar de setor perdia o subsetor PADRÃO para sempre —
   * bastava passar por outro setor e voltar. Descartando na leitura, o padrão da
   * pessoa reaparece assim que ela volta ao setor dela.
   */
  const subIdsEfetivos = useMemo(() => {
    const validos = new Set(subOpts.map((o) => o.value));
    return subIds.filter((id) => validos.has(id));
  }, [subIds, subOpts]);

  const ownerOpts = useMemo(() => {
    const seen = new Map<string, string>();
    for (const g of goals) if (g.ownerId && !seen.has(g.ownerId)) seen.set(g.ownerId, g.ownerName ?? "—");
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [goals]);

  // filtra por setor/subsetor/responsável e por unidade: indicador de unidade específica só
  // aparece na sua unidade (e no Grupo); indicador "todas" (unitId nulo) aparece sempre.
  //
  // Na unidade extra a pessoa vê o farol INTEIRO daquela unidade, não só as metas
  // dela: quem responde por um indicador da Filial precisa do contexto ao redor
  // para saber se o número dele ajuda ou atrapalha o conjunto.
  //
  // Ver não é mexer. Lançar continua preso ao `canEnter` (admin ou responsável) e,
  // no banco, à policy `area_goal_entries_write`.
  //
  // ESTE RECORTE É DE CONVENIÊNCIA, NÃO DE SEGURANÇA. A tela hoje ABRE no setor
  // (ou subsetor) da pessoa para ela não ter de caçar a própria área no meio da
  // empresa, mas a regra do banco continua "todo mundo lê tudo": `area_goals_select`
  // e `area_goal_entries_select` são `is_tenant_member`, e a chave pública está no
  // bundle do navegador. Limpar o filtro devolve a empresa inteira, e é para ser
  // assim. Se um dia isso tiver de virar restrição de verdade, é policy, não tela.
  //
  // Meta sem setor é meta da EMPRESA e passa em qualquer recorte, exatamente como
  // `unitId` nulo já passa em qualquer recorte de unidade. Escolher "Comercial"
  // nunca quis dizer "esconda a meta da empresa".
  const filtered = useMemo(
    () => goals.filter((g) =>
      (g.departmentId === null || g.departmentId === deptEfetivo) &&
      (subIdsEfetivos.length === 0 || g.subdepartmentId === null || subIdsEfetivos.includes(g.subdepartmentId)) &&
      (ownerIds.length === 0 || (!!g.ownerId && ownerIds.includes(g.ownerId))) &&
      (unitSel === GROUP || g.unitId === null || g.unitId === unitSel)),
    [goals, deptEfetivo, subIdsEfetivos, ownerIds, unitSel],
  );

  const goalById = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);
  const parentNameOf = (g: AreaGoalRow) => (g.parentId ? goalById.get(g.parentId)?.name ?? null : null);

  const rows = useMemo(() => {
    const inPeriod = (p: string) => (mode === "ano" ? p.startsWith(`${year}-`) : p === periodOf(month));
    if (unitSel === GROUP) {
      // agrupa por KPI e consolida os resultados entre as unidades pelo cálculo do KPI
      const groups = new Map<string, AreaGoalRow[]>();
      for (const g of filtered) {
        const arr = groups.get(kpiKey(g)) ?? [];
        arr.push(g);
        groups.set(kpiKey(g), arr);
      }
      return [...groups.values()].map((members) => {
        const rep = members[0];
        const entries = members.flatMap((g) => g.entries).filter((x) => inPeriod(x.period));
        const { target, actual } = accumulate(rep.consolidation, rep.unit, entries);
        const { pct, status } = farolAttainment(rep.direction, target ?? 0, actual);
        // no consolidado a linha representa um GRUPO de metas, então pai e filho
        // só podem se achar pelo nome: o `parentId` do representante aponta para
        // uma meta específica, que pode não ser a representante do grupo pai
        return { goal: rep, members, isGroup: members.length > 1, chave: rep.name, chavePai: parentNameOf(rep), target, actual, pct, status, computed: true };
      });
    }
    // unidade específica: cada indicador com o seu próprio valor
    return filtered.map((g) => {
      const entries = g.entries.filter((x) => inPeriod(x.period));
      const { target, actual, computed } = accumulate(g.consolidation, g.unit, entries);
      const { pct, status } = farolAttainment(g.direction, target ?? 0, actual);
      // unidade específica: liga pai e filho pelo ID, que é exato.
      //
      // Ligar por nome aqui daria árvore errada: as 21 metas existem com o MESMO
      // NOME nas duas unidades ("OBZ Total" da Matriz e da Filial), e desde que a
      // lista passou a poder conter as duas, o nome deixou de identificar a linha.
      return { goal: g, members: [g], isGroup: false, chave: g.id, chavePai: g.parentId, target, actual, pct, status, computed };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, mode, month, year, unitSel, goalById]);

  type DisplayRow = (typeof rows)[number];
  // monta a árvore de IC pai/filho pela `chave` da linha e achata respeitando os recolhidos
  const tree = useMemo(() => {
    const porChave = new Map<string, DisplayRow>();
    for (const r of rows) if (!porChave.has(r.chave)) porChave.set(r.chave, r);
    const childrenOf = new Map<string, DisplayRow[]>();
    const roots: DisplayRow[] = [];
    for (const r of rows) {
      const pai = r.chavePai;
      if (pai && porChave.has(pai) && pai !== r.chave) {
        const arr = childrenOf.get(pai) ?? [];
        arr.push(r);
        childrenOf.set(pai, arr);
      } else {
        roots.push(r);
      }
    }
    const out: { row: DisplayRow; depth: number; hasChildren: boolean }[] = [];
    const walk = (r: DisplayRow, depth: number) => {
      const kids = childrenOf.get(r.chave) ?? [];
      out.push({ row: r, depth, hasChildren: kids.length > 0 });
      if (kids.length && !collapsed.has(r.chave)) for (const k of kids) walk(k, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    return out;
  }, [rows, collapsed]);

  const stats = useMemo(() => {
    const counts: Record<FarolStatus, number> = { atingida: 0, parcial: 0, nao_atingida: 0, pendente: 0 };
    for (const r of rows) counts[r.status] += 1;
    const accum = rows.length ? Math.round((counts.atingida / rows.length) * 100) : null;
    return { counts, accum };
  }, [rows]);

  // resolve na lista combinada: em unidade extra, `units` (o vínculo) não a contém
  const unitName = unitSel === GROUP ? "Grupo (consolidado)" : unidadesVisiveis.find((u) => u.id === unitSel)?.name ?? "—";
  // lançar resultado: administração ou o DONO do indicador, espelhando a RLS
  const canEnter = (g: AreaGoalRow) => isAdmin || g.ownerId === currentUserId;
  // editar/excluir: administração em qualquer um, quem lidera só no que criou
  const podeGerir = (g: AreaGoalRow) =>
    isAdmin || (podeCriarIndicador && g.createdById === currentUserId);
  // no consolidado a edição vale para todas as unidades do KPI de uma vez, então
  // só é oferecida a quem pode mexer em todas elas
  const podeGerirKpi = (ms: AreaGoalRow[]) => ms.length > 0 && ms.every(podeGerir);
  const grouped = unitSel === GROUP;

  /**
   * O recorte inteiro escrito no botão Filtros, sem selo numérico.
   *
   * Aqui NÃO se usa o contador. Com o nome do setor ao lado, um "1" é lido como
   * sendo o setor, e aí o subsetor selecionado parece não ter sido contado. Dois
   * mecanismos para dizer a mesma coisa, e um deles pela metade, confunde mais do
   * que informa: melhor uma frase que se lê inteira.
   *
   * Setor sempre aparece porque é obrigatório; subsetor e responsável só quando
   * recortam de fato.
   */
  const nomeDoSetor = departments.find((d) => d.id === deptEfetivo)?.name;
  // quantos filtros dá para LIMPAR. O setor não entra: é obrigatório, não se
  // limpa. Serve só para o PainelDeFiltros decidir se mostra "Limpar filtros";
  // não vira selo, porque quem informa o recorte é o `resumoFiltros`.
  const filtrosLimpaveis = (subIdsEfetivos.length ? 1 : 0) + (ownerIds.length ? 1 : 0);
  const resumoFiltros = useMemo(() => {
    const nomeSub = (id: string) => subdepartments.find((s) => s.id === id)?.name ?? "";
    let txt = nomeDoSetor ?? "Sem setor";
    if (subIdsEfetivos.length === 1) txt += ` › ${nomeSub(subIdsEfetivos[0])}`;
    else if (subIdsEfetivos.length > 1) txt += ` › ${subIdsEfetivos.length} subsetores`;
    if (ownerIds.length === 1) txt += " · 1 responsável";
    else if (ownerIds.length > 1) txt += ` · ${ownerIds.length} responsáveis`;
    return txt;
  }, [nomeDoSetor, subIdsEfetivos, subdepartments, ownerIds]);
  // os dois diálogos de planilha viram itens de menu, entao o menu precisa
  // comandar a abertura deles
  const [importGoalsOpen, setImportGoalsOpen] = useState(false);
  const [importEntriesOpen, setImportEntriesOpen] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);

  return (
    <div>
      {/* UMA barra só, tudo à esquerda: Período (o contexto), o que recorta e o
          que faz, nessa ordem. Filtro e ação em pontas opostas da tela obrigava
          o olho a atravessar de um lado ao outro. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "flex-end", marginBottom: "1.1rem" }}>
        <div>
          <label className="label">Período</label>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <select className="select" value={mode} onChange={(e) => setMode(e.target.value as "mes" | "ano")} style={{ width: "auto" }}>
              <option value="mes">Mês</option>
              <option value="ano">Ano</option>
            </select>
            {mode === "mes" ? (
              <MonthInput value={month} onChange={(v) => setMonth(v || mesAnterior())} />
            ) : (
              <YearSelect value={year} onChange={setYear} periodos={periodosCarregados} />
            )}
          </div>
        </div>
        {/* só aparece para quem responde por meta de outra unidade; para o resto
            a unidade continua sendo assunto do seletor do topo, e nada muda */}
        {temExtras && (
          <div>
            <label className="label">Unidade</label>
            <select
              className="select"
              value={unidadeEscolhida}
              onChange={(e) => setUnidadeEscolhida(e.target.value)}
              style={{ width: "auto" }}
              title="Você responde por indicadores em mais de uma unidade"
            >
              {unidadesVisiveis.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
        )}
        <BotaoFiltros aberto={filtrosAbertos} onToggle={() => setFiltrosAbertos((v) => !v)} resumo={resumoFiltros} />
        {podeCriarIndicador && (
          // O que a pessoa OLHA fica à esquerda; o que ela FAZ, à direita. O
          // painel do menu alinha pela direita para não vazar da tela.
          <div style={{ marginLeft: "auto", display: "flex", gap: "0.5rem" }}>
            {/* Quatro botões de planilha viraram um menu. Os diálogos em si são
                renderizados FORA daqui: dentro do painel, fechar o menu
                desmontaria o diálogo que ele acabou de abrir.

                Importar e Exportar são o MESMO botão com o ícone virado: as duas
                importações eram item de menu (texto puro) e as exportações vinham
                do `ExportButton`, que traz o próprio estilo. Quatro linhas
                fazendo a mesma classe de coisa, duas de cada jeito. */}
            <Dropdown rotulo="Planilhas" alinharDireita largura={280}>
              {(fechar) => (
                <>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setImportGoalsOpen(true); fechar(); }}>
                    <IconImport /> Importar indicadores
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setImportEntriesOpen(true); fechar(); }}>
                    <IconImport /> Importar resultados
                  </button>
                  <div style={{ borderTop: "1px solid var(--border)", margin: "0.15rem 0" }} />
                  <ExportButton
                    label="Exportar indicadores"
                    filename="metas_area_indicadores.xlsx"
                    sheetName="Indicadores"
                    headers={["Indicador", "Unidade", "Setor", "Subsetor", "Un. medida", "Conceito", "Tipo", "IC pai", "Direção", "Cálculo", "Responsável"]}
                    rows={goals.map((g) => [g.name, g.unitName ?? "Todas as unidades", g.departmentName ?? "", g.subdepartmentName ?? "", g.unit, g.description ?? "", AREA_GOAL_KIND[g.kind], g.parentId ? (goalById.get(g.parentId)?.name ?? "") : "", GOAL_DIRECTION[g.direction], CONSOLIDATION_LABEL[g.consolidation], g.ownerName ?? ""])}
                  />
                  <ExportButton
                    label="Exportar resultados"
                    filename="metas_area_lancamentos.xlsx"
                    sheetName="Lançamentos"
                    headers={["Indicador", "Unidade", "Setor", "Competência", "Meta", "Realizado", "Numerador", "Denominador"]}
                    rows={goals.flatMap((g) => g.entries.map((e) => { const [y, m] = e.period.split("-"); return [g.name, (e.unitId ? unidadesVisiveis.find((u) => u.id === e.unitId)?.name : null) ?? g.unitName ?? "Todas as unidades", g.departmentName ?? "", `${m}/${y}`, e.target ?? "", e.actual ?? "", e.numerator ?? "", e.denominator ?? ""]; }))}
                  />
                </>
              )}
            </Dropdown>
            <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}>+ Novo indicador</button>
          </div>
        )}
      </div>

      {filtrosAbertos && (
        <PainelDeFiltros contador={filtrosLimpaveis} onLimpar={() => { setSubIds([]); setOwnerIds([]); }}>
          {/* Setor é escolha única e obrigatória: o farol de área é sempre o de UM
              setor, e não existe "Todos". Fica junto dos demais para a barra de
              cima ficar limpa, e o nome aparece no próprio botão Filtros. */}
          <div>
            <label className="label">Setor</label>
            <select
              className="select"
              value={deptEfetivo}
              onChange={(e) => setDeptId(e.target.value)}
              title="O farol da área é sempre de um setor por vez"
            >
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <MultiSelect
              label="Subsetor"
              options={subOpts}
              selected={subIdsEfetivos}
              onChange={setSubIds}
              searchable
              allLabel="Todos"
              placeholder="Digite o subsetor…"
            />
          </div>
          <div>
            <MultiSelect
              label="Responsável"
              options={ownerOpts.map((o) => ({ value: o.id, label: o.name }))}
              selected={ownerIds}
              onChange={setOwnerIds}
              searchable
              allLabel="Todos"
              placeholder="Digite o nome…"
            />
          </div>
        </PainelDeFiltros>
      )}

      {/* Controlados por estado e fora do menu, para sobreviverem ao fechamento dele */}
      {podeCriarIndicador && (
        <>
          <ImportAreaGoalsDialog
            hideTrigger
            open={importGoalsOpen}
            onClose={() => setImportGoalsOpen(false)}
            departments={departments}
            subdepartments={subdepartments}
            units={units}
            members={members}
            existing={goals.map((g) => ({ name: g.name, departmentId: g.departmentId, unitId: g.unitId }))}
          />
          <ImportAreaEntriesDialog
            hideTrigger
            open={importEntriesOpen}
            onClose={() => setImportEntriesOpen(false)}
            departments={departments}
            // com as unidades extras: quem responde por meta de outra unidade
            // também sobe a planilha dela, como já lança uma a uma
            units={unidadesVisiveis}
            goals={goals.map((g) => ({ name: g.name, departmentId: g.departmentId, unitId: g.unitId, consolidation: g.consolidation, podeLancar: canEnter(g) }))}
          />
        </>
      )}

      {rows.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "1rem", marginBottom: "1.2rem" }}>
          <SummaryCard label={`Acumulado · ${mode === "ano" ? `Ano ${year}` : monthLabel(month)}`} value={stats.accum == null ? "—" : `${stats.accum}%`} tone={stats.accum === 100 ? "green" : "neutral"} sub={`${stats.counts.atingida}/${rows.length} indicadores · ${unitName}`} />
          <SummaryCard label="Atingidos" value={String(stats.counts.atingida)} tone="green" />
          <SummaryCard label="Não atingidos" value={String(stats.counts.nao_atingida)} tone="red" />
          <SummaryCard label="Pendentes" value={String(stats.counts.pendente)} tone="gray" />
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState title="Nenhum indicador" description={podeCriarIndicador ? "Use “+ Novo indicador” para cadastrar os indicadores da área." : "Nenhum indicador cadastrado para o filtro atual."} />
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table area-goals-table metas-table">
            <thead>
              <tr>
                <th>KPI</th>
                <th>Un. medida</th>
                <th>Conceito</th>
                <th>Responsável</th>
                <th style={{ textAlign: "center" }}>IC/IV</th>
                <th className="col-meta" style={{ textAlign: "right" }}>Meta</th>
                <th className="col-real" style={{ textAlign: "right" }}>Realizado</th>
                <th>Atingimento</th>
                {grouped && <th>Tipo de cálculo</th>}
                {/* a coluna de Ações existe SEMPRE. No consolidado ela vem com o
                    botão desabilitado e o motivo no title: some-la fazia o usuário
                    concluir que não tinha permissão, quando na verdade faltava
                    escolher a unidade */}
                <th style={{ textAlign: "right" }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {tree.map(({ row: { goal: g, members: doKpi, chave, target, actual, pct, status }, depth, hasChildren }) => {
                const isCollapsed = collapsed.has(chave);
                return (
                <tr key={g.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, paddingLeft: depth * 16 }}>
                      {hasChildren ? (
                        <button type="button" onClick={() => toggleCollapse(chave)} title={isCollapsed ? "Expandir" : "Recolher"} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", width: 16, padding: 0, fontSize: "0.7rem", lineHeight: 1 }}>{isCollapsed ? "▸" : "▾"}</button>
                      ) : <span style={{ display: "inline-block", width: 16 }} />}
                      {grouped ? (
                        podeGerirKpi(doKpi) ? (
                          <button type="button" onClick={() => setEditKpi(doKpi)} title={`Editar o KPI nas ${doKpi.length} unidade(s)`} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, color: "var(--text)", cursor: "pointer", textAlign: "left" }}>{g.name}</button>
                        ) : <span style={{ fontWeight: 600 }}>{g.name}</span>
                      ) : podeGerir(g) ? (
                        <button type="button" onClick={() => setEditGoal(g)} title="Editar indicador" style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, color: "var(--text)", cursor: "pointer", textAlign: "left" }}>{g.name}</button>
                      ) : <span style={{ fontWeight: 600 }}>{g.name}</span>}
                      {hasChildren && isCollapsed && <span className="soft" style={{ fontSize: "0.68rem", marginLeft: 4 }}>+{(rows.filter((r) => r.chavePai === chave).length)}</span>}
                      {!grouped && g.unitId === null && <span className="soft" style={{ fontSize: "0.7rem", marginLeft: 6 }}>Todas</span>}
                    </div>
                  </td>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{g.unit || <span className="soft">—</span>}</td>
                  <td className="muted" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={g.description ?? ""}>
                    {g.description || <span className="soft">—</span>}
                  </td>
                  <td className="muted" style={{ whiteSpace: "nowrap" }} title={g.ownerName ?? ""}>
                    {g.ownerName ? shortName(g.ownerName) : <span className="soft">—</span>}
                  </td>
                  <td style={{ textAlign: "center" }}><Badge tone={g.kind === "ic" ? "blue" : "purple"}>{AREA_GOAL_KIND[g.kind]}</Badge></td>
                  <td className="col-meta" style={{ textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{fmtValue(target, g.unit)}</td>
                  <td className="col-real" style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: VAL_COLOR[status] }}>{fmtValue(actual, g.unit)}</td>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", width: 130 }}>
                      <div className="progress-track" style={{ flex: 1 }}><div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%`, background: BAR_COLOR[status] }} /></div>
                      <span style={{ fontSize: "0.74rem", fontWeight: 600, minWidth: 38, textAlign: "right", color: status === "pendente" ? "var(--text-muted)" : BAR_COLOR[status] }}>{pct == null ? "—" : `${pct}%`}</span>
                    </div>
                  </td>
                  {grouped && <td className="muted" style={{ whiteSpace: "nowrap", fontSize: "0.72rem" }} title="Consolidado entre as unidades pelo cálculo do KPI">{CONSOLIDATION_LABEL[g.consolidation]}</td>}
                  {grouped ? (
                    // Consolidado: a linha é a soma/média de várias unidades, então
                    // não existe UM registro para gravar. O botão fica visível e
                    // desabilitado, dizendo o que fazer, em vez de sumir.
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center", justifyContent: "flex-end" }}>
                      {/* Editar o CADASTRO não depende de escolher unidade: nome,
                          conceito e responsável são atributos do KPI, e no
                          consolidado a alteração vale para todas as unidades da
                          linha. Só o LANÇAMENTO precisa de uma unidade, e é esse
                          que segue desabilitado ao lado. */}
                      {podeGerirKpi(doKpi) && (
                        <button
                          type="button"
                          className="icon-btn"
                          title={`Editar o KPI (nome, conceito, responsável…) nas ${doKpi.length} unidade(s)`}
                          onClick={() => setEditKpi(doKpi)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z" /></svg>
                        </button>
                      )}
                      {canEnter(g) && (
                        <button
                          type="button"
                          className="icon-btn"
                          disabled
                          title="Escolha uma unidade no seletor do topo para lançar o resultado. Aqui a linha é o consolidado de várias unidades."
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                        </button>
                      )}
                      </div>
                    </td>
                  ) : (
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center", justifyContent: "flex-end" }}>
                        {podeGerir(g) && (
                          <button type="button" className="icon-btn" title="Editar indicador (nome, setor, unidade, cálculo…)" onClick={() => setEditGoal(g)}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z" /></svg>
                          </button>
                        )}
                        {canEnter(g) && (
                          <button type="button" className="icon-btn" title="Registrar resultado" onClick={() => setEntryGoal(g)}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                          </button>
                        )}
                        {podeGerir(g) && <DeleteGoalButton id={g.id} />}
                      </div>
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {addOpen && <GoalDialog mode="new" goals={goals} departments={departments} subdepartments={subdepartments} units={units} members={members} onClose={() => setAddOpen(false)} />}
      {editGoal && <GoalDialog mode="edit" goal={editGoal} goals={goals} departments={departments} subdepartments={subdepartments} units={units} members={members} onClose={() => setEditGoal(null)} />}
      {editKpi && <GoalDialog mode="edit" goal={editKpi[0]} bulkGoals={editKpi} goals={goals} departments={departments} subdepartments={subdepartments} units={units} members={members} onClose={() => setEditKpi(null)} />}
      {/* lista combinada: numa unidade extra, `units` (o vínculo) não a contém, e
          uma meta de Grupo abriria sem a unidade que a pessoa está olhando.
          O GoalDialog acima segue com `units`: cadastrar indicador é de admin, que
          nunca tem unidade extra. */}
      {entryGoal && <EntryDialog goal={entryGoal} units={unidadesVisiveis} month={month} unitSel={unitSel} onClose={() => setEntryGoal(null)} />}
    </div>
  );
}

const TONE_FG: Record<string, string> = { green: "var(--mh-success)", red: "var(--mh-danger)", gray: "var(--text)", neutral: "var(--text)" };
function SummaryCard({ label, value, tone, sub }: { label: string; value: string; tone: string; sub?: string }) {
  return (
    <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: "0.25rem", justifyContent: "center", minHeight: 100 }}>
      <div className="soft" style={{ fontSize: "0.72rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em" }}>{label}</div>
      <div style={{ fontSize: "2rem", fontWeight: 800, lineHeight: 1.05, color: TONE_FG[tone] ?? "var(--text)" }}>{value}</div>
      {sub && <div className="soft" style={{ fontSize: "0.74rem" }}>{sub}</div>}
    </div>
  );
}

function DeleteGoalButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const onClick = async () => {
    if (!(await confirmDialog({ tone: "danger", confirmLabel: "Excluir", message: "Excluir este indicador e todos os seus registros?" }))) return;
    start(async () => { await deleteAreaGoal(id); router.refresh(); });
  };
  return (
    <button type="button" className="icon-btn icon-btn-danger" disabled={pending} title="Excluir indicador" onClick={onClick}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
    </button>
  );
}

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "6vh 1rem", zIndex: 60, overflowY: "auto" }}>
      <div className="card" style={{ width: "100%", maxWidth: 500, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)" }}>×</button>
        </div>
        <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>{children}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--border)" }}>{footer}</div>
      </div>
    </div>
  );
}

const KIND_OPTS = Object.entries(AREA_GOAL_KIND) as [Enums<"area_goal_kind">, string][];
const DIR_OPTS = Object.entries(GOAL_DIRECTION) as [Enums<"goal_direction">, string][];
const CONS_OPTS = Object.entries(CONSOLIDATION_LABEL) as [Enums<"area_consolidation">, string][];

function GoalDialog({ mode, goal, bulkGoals, goals, departments, subdepartments, units, members, onClose }: { mode: "new" | "edit"; goal?: AreaGoalRow; bulkGoals?: AreaGoalRow[]; goals: AreaGoalRow[]; departments: Opt[]; subdepartments: SubOpt[]; units: Opt[]; members: Member[]; onClose: () => void }) {
  const isBulk = !!bulkGoals && bulkGoals.length > 0;
  const [name, setName] = useState(goal?.name ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [unit, setUnit] = useState(goal?.unit ?? "");
  const [departmentId, setDepartmentId] = useState(goal?.departmentId ?? "");
  const [subdepartmentId, setSubdepartmentId] = useState(goal?.subdepartmentId ?? "");
  // unidade organizacional: "" = ainda não escolhida; "all" = todas as unidades
  const [orgUnitId, setOrgUnitId] = useState(mode === "edit" ? (goal?.unitId ?? "all") : "");
  const [kind, setKind] = useState<Enums<"area_goal_kind">>(goal?.kind ?? "ic");
  const [direction, setDirection] = useState<Enums<"goal_direction">>(goal?.direction ?? "maior_melhor");
  const [consolidation, setConsolidation] = useState<Enums<"area_consolidation">>(goal?.consolidation ?? "soma");
  const binaria = isMetaBinaria(direction);
  const [ownerId, setOwnerId] = useState(goal?.ownerId ?? "");
  // IC pai — não-lote: id do IC (mesma unidade); lote: nome do IC (resolvido por unidade ao salvar)
  const parentInit = isBulk
    ? (goals.find((x) => x.id === bulkGoals![0]?.parentId)?.name ?? "")
    : (goal?.parentId ?? "");
  const [parentSel, setParentSel] = useState(parentInit);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const subOpts = useMemo(
    () => (departmentId ? subdepartments.filter((s) => s.departmentId === departmentId) : []),
    [subdepartments, departmentId],
  );

  // opções de IC pai: não-lote → ICs da mesma unidade (por id); lote → nomes de ICs
  const orgUnit = isBulk ? undefined : (orgUnitId === "all" ? null : orgUnitId);
  const parentByIdOpts = useMemo(
    () => goals.filter((x) => x.kind === "ic" && x.id !== goal?.id && x.unitId === orgUnit),
    [goals, goal?.id, orgUnit],
  );
  const parentByNameOpts = useMemo(
    () => [...new Set(goals.filter((x) => x.kind === "ic").map((x) => x.name))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [goals],
  );

  const submit = () => {
    setError("");
    // todos os campos são obrigatórios (IC pai é opcional)
    if (!name.trim()) { setError("Informe o indicador."); return; }
    if (!isBulk && !orgUnitId) { setError("Informe a unidade do indicador."); return; }
    if (!departmentId) { setError("Informe o setor."); return; }
    if (!subdepartmentId) { setError("Informe o subsetor."); return; }
    // sim/não não tem unidade de medida: OK/NOK é o próprio resultado
    if (!binaria && !unit.trim()) { setError("Informe a unidade de medida."); return; }
    if (!ownerId) { setError("Informe o responsável."); return; }
    const shared = {
      department_id: departmentId || null, subdepartment_id: subdepartmentId || null,
      name, description: description || null,
      unit: binaria ? "OK/NOK" : unit,
      kind, direction,
      // Entre unidades, somar 100+0+100 daria 200, que não quer dizer nada. A
      // MÉDIA dá 67%, que é a leitura certa: duas de três unidades fizeram.
      consolidation: binaria ? "media" : consolidation,
      owner_id: ownerId || null,
    };
    const nrm = (s: string) => s.trim().toLowerCase();
    start(async () => {
      if (isBulk) {
        // aplica os mesmos atributos a todas as unidades do KPI; o IC pai é resolvido por unidade (pelo nome)
        for (const g of bulkGoals!) {
          const parent_id = parentSel ? goals.find((x) => x.kind === "ic" && x.unitId === g.unitId && nrm(x.name) === nrm(parentSel))?.id ?? null : null;
          const res = await updateAreaGoal({ id: g.id, ...shared, unit_id: g.unitId, parent_id });
          if (res.error) { setError(res.error); return; }
        }
      } else {
        const payload = { ...shared, unit_id: orgUnitId === "all" ? null : orgUnitId, parent_id: parentSel || null };
        const res = mode === "edit" && goal ? await updateAreaGoal({ id: goal.id, ...payload }) : await createAreaGoal(payload);
        if (res.error) { setError(res.error); return; }
      }
      onClose();
      router.refresh();
    });
  };

  return (
    <Modal title={isBulk ? `Editar KPI · ${bulkGoals!.length} unidade(s)` : mode === "edit" ? "Editar indicador" : "Novo indicador"} onClose={onClose} footer={<>
      <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
      <button type="button" className="btn btn-primary" disabled={pending} onClick={submit}>{pending ? "Salvando…" : "Salvar"}</button>
    </>}>
      {isBulk ? (
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
          Os campos vêm de <strong>{bulkGoals![0].unitName ?? "Todas as unidades"}</strong> e o que você salvar aqui vale para <strong>todas as unidades</strong> deste KPI ({bulkGoals!.map((g) => g.unitName ?? "Todas").join(", ")}). Para mexer em uma unidade só, escolha-a no seletor do topo.
        </p>
      ) : (
        <div>
          <label className="label">Unidade</label>
          <select className="select" value={orgUnitId} onChange={(e) => setOrgUnitId(e.target.value)}>
            <option value="">Selecione…</option>
            <option value="all">Todas as unidades</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.8rem" }}>
        <div>
          <label className="label">Indicador</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Faturamento, INAD…" />
        </div>
        <div style={{ width: 130 }}>
          <label className="label">Un. medida</label>
          <input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="R$, %…" />
        </div>
      </div>
      <div>
        <label className="label">Conceito <span className="soft">(métrica)</span></label>
        <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Como o indicador é medido / o que ele significa" />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
        <div>
          <label className="label">Área</label>
          <select className="select" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setSubdepartmentId(""); }}>
            <option value="">—</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Subsetor</label>
          <select className="select" value={subdepartmentId} onChange={(e) => setSubdepartmentId(e.target.value)} disabled={!departmentId}>
            <option value="">{departmentId ? "—" : "Escolha a área"}</option>
            {subOpts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.8rem" }}>
        <div>
          <label className="label">IC/IV</label>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as Enums<"area_goal_kind">)}>
            {KIND_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Direção</label>
          <select className="select" value={direction} onChange={(e) => setDirection(e.target.value as Enums<"goal_direction">)}>
            {DIR_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Tipo de cálculo</label>
          <select className="select" value={consolidation} onChange={(e) => setConsolidation(e.target.value as Enums<"area_consolidation">)}>
            {CONS_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>
      <p className="soft" style={{ fontSize: "0.75rem", margin: 0 }}>
        Define como o indicador consolida entre unidades e acumula no ano: <strong>Soma</strong> (ex.: faturamento),
        <strong> Média</strong> (média simples), <strong>Razão</strong> (Σnº ÷ Σtotal — ex.: SLA = chamados no prazo ÷ total)
        ou <strong>Manual</strong> (você lança o consolidado do Grupo).
      </p>
      <div>
        <label className="label">IC pai <span className="soft">(opcional — a qual IC este indicador pertence)</span></label>
        <select className="select" value={parentSel} onChange={(e) => setParentSel(e.target.value)}>
          <option value="">— Nenhum (indicador de topo)</option>
          {isBulk
            ? parentByNameOpts.filter((nm) => nm !== name).map((nm) => <option key={nm} value={nm}>{nm}</option>)
            : parentByIdOpts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {!isBulk && !orgUnitId && <p className="soft" style={{ fontSize: "0.72rem", margin: "0.3rem 0 0" }}>Escolha a unidade para listar os ICs disponíveis.</p>}
      </div>
      <div>
        <label className="label">Responsável <span className="soft">(busque pelo nome)</span></label>
        <SearchSelect options={members} value={ownerId} onChange={setOwnerId} placeholder="Buscar responsável…" emptyHint="Nenhum colaborador" />
      </div>
      {error && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{error}</p>}
    </Modal>
  );
}

function EntryDialog({ goal, units, month, unitSel, onClose }: { goal: AreaGoalRow; units: Opt[]; month: string; unitSel: string; onClose: () => void }) {
  const groupAllowed = goal.consolidation === "manual";
  const isRatio = goal.consolidation === "razao";
  // Indicador de unidade específica: lançamentos travados naquela unidade, e a
  // opção sai da PRÓPRIA META, não da lista de unidades de quem está olhando.
  //
  // Sem isso, o responsável por uma meta de outra unidade abria o diálogo com o
  // select vazio: `units` é o escopo dele, que não contém a unidade da meta. O
  // select já vem `disabled` neste caso, então aqui é só o rótulo do que vai ser
  // gravado.
  const unitOpts = goal.unitId ? [{ id: goal.unitId, name: goal.unitName ?? "Unidade" }] : units;
  const initialUnit = goal.unitId
    ? goal.unitId
    : unitSel === GROUP ? (groupAllowed ? GROUP : units[0]?.id ?? "") : unitSel;
  const [u, setU] = useState(initialUnit);
  const [m, setM] = useState(month);
  const [target, setTarget] = useState("");
  const [actual, setActual] = useState("");
  const [numr, setNumr] = useState("");
  const [den, setDen] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    const unitId = u === GROUP ? null : u;
    const e = goal.entries.find((x) => x.unitId === unitId && x.period === periodOf(m)) ?? null;
    setTarget(e?.target != null ? String(e.target) : "");
    setActual(e?.actual != null ? String(e.actual) : "");
    setNumr(e?.numerator != null ? String(e.numerator) : "");
    setDen(e?.denominator != null ? String(e.denominator) : "");
  }, [u, m, goal]);

  const submit = () => {
    setError("");
    if (!u) { setError("Selecione a unidade."); return; }
    if (isRatio) {
      if (target.trim() === "" && numr.trim() === "" && den.trim() === "") { setError("Informe a meta e/ou o numerador e o total."); return; }
    } else if (target.trim() === "" && actual.trim() === "") {
      setError("Informe a meta e/ou o realizado.");
      return;
    }
    start(async () => {
      // razão: guarda numerador/denominador e calcula o realizado (nº ÷ total)
      const numV = numr.trim() === "" ? null : Number(numr);
      const denV = den.trim() === "" ? null : Number(den);
      const scale = goal.unit.trim() === "%" ? 100 : 1;
      const computedActual = isRatio
        ? (denV != null && denV !== 0 && numV != null ? (numV / denV) * scale : null)
        : (actual.trim() === "" ? null : Number(actual));
      const res = await upsertAreaEntry({
        area_goal_id: goal.id,
        unit_id: u === GROUP ? null : u,
        period: periodOf(m),
        target_value: target.trim() === "" ? null : Number(target),
        actual_value: computedActual,
        numerator_value: isRatio ? numV : null,
        denominator_value: isRatio ? denV : null,
      });
      if (res.error) { setError(res.error); return; }
      onClose();
    });
  };

  return (
    <Modal title={`Registrar · ${goal.name}`} onClose={onClose} footer={<>
      <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
      <button type="button" className="btn btn-primary" disabled={pending} onClick={submit}>{pending ? "Salvando…" : "Salvar"}</button>
    </>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
        <div>
          <label className="label">Unidade</label>
          <select className="select" value={u} onChange={(e) => setU(e.target.value)} disabled={!!goal.unitId}>
            {unitOpts.map((un) => <option key={un.id} value={un.id}>{un.name}</option>)}
            {groupAllowed && !goal.unitId && <option value={GROUP}>Grupo (consolidado)</option>}
          </select>
        </div>
        <div>
          <label className="label">Competência</label>
          <MonthInput value={m} onChange={setM} />
        </div>
      </div>
      {isRatio ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.8rem" }}>
            <div>
              <label className="label">Meta {goal.unit && <span className="soft">({goal.unit})</span>}</label>
              <input type="number" step="any" className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="—" />
            </div>
            <div>
              <label className="label">Numerador <span className="soft">(nº)</span></label>
              <input type="number" step="any" className="input" value={numr} onChange={(e) => setNumr(e.target.value)} placeholder="Ex.: no prazo" />
            </div>
            <div>
              <label className="label">Denominador <span className="soft">(total)</span></label>
              <input type="number" step="any" className="input" value={den} onChange={(e) => setDen(e.target.value)} placeholder="Ex.: total" />
            </div>
          </div>
          <p className="soft" style={{ fontSize: "0.78rem", margin: 0 }}>
            Realizado = numerador ÷ total{goal.unit.trim() === "%" ? " (em %)" : ""}
            {numr.trim() !== "" && den.trim() !== "" && Number(den) !== 0 && (
              <> — <strong>{fmtValue((Number(numr) / Number(den)) * (goal.unit.trim() === "%" ? 100 : 1), goal.unit)}</strong></>
            )}. O acumulado (ano/Grupo) soma numeradores e totais antes de dividir.
          </p>
        </>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
            <div>
              <label className="label">Meta {goal.unit && <span className="soft">({goal.unit})</span>}</label>
              <input type="number" step="any" className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="—" />
            </div>
            <div>
              <label className="label">Realizado <span className="soft">(opc.)</span></label>
              <input type="number" step="any" className="input" value={actual} onChange={(e) => setActual(e.target.value)} placeholder="—" />
            </div>
          </div>
          <p className="soft" style={{ fontSize: "0.78rem", margin: 0 }}>{GOAL_DIRECTION[goal.direction]} — o farol compara o realizado com a meta.</p>
        </>
      )}
      {error && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{error}</p>}
    </Modal>
  );
}
