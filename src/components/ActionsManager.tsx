"use client";

import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowRightLeft, ArrowUp, Check, ChevronDown, ChevronsUpDown, ClipboardCheck, Filter, MessageSquare, Pencil, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { TopProgress } from "@/components/ui/TopProgress";
import { PRIORITY, PRIORITY_TONE, EFF_STATUS_LABEL, effStatus, assigneeEffStatus, type EffStatus } from "@/lib/constants";
import { EffStatusBadge } from "@/components/ui/EffStatusBadge";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { AdicionarFiltro, PeriodoPilula, Pilula } from "@/components/ui/FiltrosPilula";
import { MINHA_PAPEIS, MINHA_PADRAO, MINHA_TODAS, PAPEL_LABEL, PAPEL_HINT, type MinhaPapel } from "@/lib/acoes-minhas";
import { STATUS_TODOS } from "@/lib/acoes-status";
import { ORDEM_PARAM, SENTIDO_PARAM, ehOrdemPadrao, proximaOrdem, type OrdemAcoes, type OrdemPor } from "@/lib/acoes-ordem";
import { formatDate, isOverdue, shortName } from "@/lib/format";
import { deleteAction, getActionFilterOptions, getActionForEdit, getActionFormOptions, type ActionFormOptions } from "@/lib/actions/actions";
import type { CollectedAction } from "./ActionDialog";
import { confirmDialog } from "@/components/ui/confirm";
import { MenuDeLinha } from "@/components/ui/MenuDeLinha";
import { aoClicarNaLinha } from "@/lib/linha-clicavel";
import { ActionDialog, type Opt } from "./ActionDialog";
import { AcoesTransferirDialog } from "./AcoesTransferirDialog";
import { ImportActionsDialog } from "./ImportActionsDialog";
import { ExportActionsButton } from "./ExportActionsButton";
import { DemandaPanel, type DemandaInfo, type AssigneeState } from "./DemandaPanel";
import type { Enums } from "@/types/database";
import { ABRIR_DEMANDA, ABRIR_TRANSFERENCIA } from "@/lib/notificacao-destino";
import { tirarDaUrl } from "@/lib/abrir-pela-url";

export type DemandaCard = {
  id: string;
  description: string;
  status: string;
  dueDate: string | null;
  assigneeNames: string[];
  assigneeIds: string[];
  assigneeStates: AssigneeState[];
  pendingCount: number;
  /** comentários já lançados: indica se a ação está recebendo acompanhamento */
  commentCount: number;
  attachments: { id: string; filename: string; path: string }[];
};

/** Filtros aplicados no banco (vêm da URL). */
/** Campos que aceitam vários valores ao mesmo tempo. */
export type ActionFilters = {
  q: string; sdpo: string; from: string; to: string;
  // sem `priority`: o filtro saiu da tela e o campo sai junto, senão um link
  // antigo com ?prio=alta continuaria recortando a lista sem nada marcado à vista
  status: string[]; programa: string[];
  pilar: string[]; bloco: string[]; item: string[]; kpi: string[]; tool: string[];
  meeting: string[]; requester: string[]; assignee: string[];
  /**
   * Setor e subsetor da ação, por ID.
   *
   * Os demais casam por NOME porque têm coluna legada em `actions`, resto de
   * importação antiga. Setor e subsetor entraram depois e só existem como
   * referência ao cadastro, então o id é exato e não confunde homônimos.
   */
  dept: string[]; sub: string[];
  /**
   * "Minhas ações", por PAPEL. Vazio = todas da empresa.
   *
   * Não é um filtro do painel, é o modo de exibição da tela, e por isso fica de
   * fora da contagem do botão Filtros e sobrevive ao "Limpar filtros".
   */
  mine: MinhaPapel[];
};

/** Estado "sem filtro nenhum", usado ao limpar. */
const VAZIO: ActionFilters = {
  q: "", sdpo: "", from: "", to: "",
  status: [], programa: [], pilar: [], bloco: [], item: [], kpi: [], tool: [],
  meeting: [], requester: [], assignee: [], dept: [], sub: [],
  mine: [],
};


/** Opções dos selects, extraídas da base inteira (não só da página). */
/**
 * `legacy` marca o que ainda está nas ações mas saiu do cadastro (pilar), do quadro
 * (pessoa) ou da agenda (reunião que não existe mais como série).
 */
export type FilterOption = { nome: string; legacy: boolean };
export type FilterOptions = {
  programas: string[];
  pilares: FilterOption[];
  blocos: FilterOption[];
  itens: FilterOption[];
  kpis: FilterOption[];
  tools: FilterOption[];
  meetings: FilterOption[];
  requesters: FilterOption[];
  assignees: FilterOption[];
  /** catálogo da empresa, não os valores em uso: setor é campo novo e quase nenhuma ação o tem ainda */
  departments: { id: string; nome: string }[];
  subdepartments: { id: string; nome: string; deptId: string | null }[];
};

const OPCOES_VAZIAS: FilterOptions = {
  programas: [], pilares: [], blocos: [], itens: [], kpis: [], tools: [],
  meetings: [], requesters: [], assignees: [], departments: [], subdepartments: [],
};

const PESSOA_LEGADA = "Não está mais ativa na empresa. Continua nas ações antigas.";

/**
 * Os filtros que entram e saem da tela, na ordem em que o menu os oferece.
 *
 * `q` fica de fora porque a busca é permanente, e `mine` também, porque tem
 * controle próprio no cabeçalho.
 */
const CAMPOS = [
  { key: "status", label: "Status" },
  { key: "sdpo", label: "SDPO" },
  { key: "programa", label: "Programa" },
  { key: "pilar", label: "Pilar" },
  { key: "bloco", label: "Bloco" },
  { key: "item", label: "Item" },
  { key: "dept", label: "Setor" },
  { key: "sub", label: "Subsetor" },
  { key: "kpi", label: "KPI" },
  { key: "tool", label: "Ferramenta de gestão" },
  { key: "meeting", label: "Reunião" },
  { key: "requester", label: "Solicitante" },
  { key: "assignee", label: "Responsável" },
  // um campo só, e não "de" e "até" separados: período é UMA informação, e em
  // pílulas separadas dava para remover uma metade e sair com o recorte pela
  // metade sem perceber
  { key: "periodo", label: "Data de criação" },
] as const;
type CampoKey = (typeof CAMPOS)[number]["key"];

/**
 * Botão do seletor de modo, no cabeçalho.
 *
 * Usa `.btn` do sistema, e só troca o TAMANHO (`btn-xs`). A primeira versão
 * desenhou o estilo à mão e custou caro: o selecionado apontava para
 * `var(--mh-primary)`, token que não existe (o certo é `--mh-primary-500`), e
 * ficou sem fundo nenhum. Herdando a classe, cor e canto vêm de um lugar só e
 * não têm como divergir do resto da tela.
 */
function Seg({ on, onClick, title, children }: {
  on: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={`btn btn-xs ${on ? "btn-primary" : "btn-ghost"}`}
    >
      {children}
    </button>
  );
}

/**
 * Os papéis, recolhidos: só o escolhido aparece, o resto abre ao clicar.
 *
 * Não usa o `MultiSelect` do painel de filtros, apesar de ser a mesma ideia:
 * aquele é um campo de formulário com rótulo em cima e altura de `.select`, e
 * traria de volta o peso que este cabeçalho acabou de perder.
 *
 * O painel NÃO fecha ao marcar, porque a escolha é múltipla e fechar a cada
 * clique obrigaria a reabrir para somar o segundo papel.
 */
function PapeisDropdown({ selected, onToggle }: { selected: MinhaPapel[]; onToggle: (p: MinhaPapel) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const fora = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [open]);

  // com dois ou três marcados o nome não cabe, e listar todos anularia o ganho
  const resumo = selected.length === 1 ? PAPEL_LABEL[selected[0]] : `${selected.length} papéis`;

  return (
    <div ref={box} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        className="btn btn-xs btn-primary"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={selected.map((p) => PAPEL_LABEL[p]).join(", ")}
      >
        {resumo}
        <ChevronDown size={11} />
      </button>
      {open && (
        <div
          className="card"
          style={{ position: "absolute", top: "100%", left: 0, marginTop: 4, zIndex: 40, padding: "0.25rem", minWidth: 168, boxShadow: "var(--mh-shadow-e3)" }}
        >
          {MINHA_PAPEIS.map((p) => {
            const on = selected.includes(p);
            return (
              <button
                key={p}
                type="button"
                onClick={() => onToggle(p)}
                title={PAPEL_HINT[p]}
                style={{ width: "100%", display: "flex", alignItems: "center", gap: "0.45rem", padding: "0.32rem 0.4rem", background: on ? "var(--surface-2)" : "none", border: "none", borderRadius: 6, cursor: "pointer", textAlign: "left", fontSize: "0.78rem", color: "var(--text)" }}
              >
                <span style={{ width: 13, height: 13, flexShrink: 0, borderRadius: 4, border: "1px solid var(--border-strong)", display: "inline-flex", alignItems: "center", justifyContent: "center", background: on ? "var(--mh-primary-500)" : "transparent" }}>
                  {on && <Check size={10} color="#fff" />}
                </span>
                {PAPEL_LABEL[p]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Cabeçalho de coluna que classifica a lista. O primeiro clique entra no sentido
 * natural da coluna (a mais nova, o mais urgente, o prazo mais perto) e o segundo
 * inverte. A seta aparece só na coluna em uso; nas outras fica o ícone neutro,
 * apagado, para dizer que dá para clicar sem disputar atenção com os dados.
 */
const DICA_ORDEM: Record<OrdemPor, string> = {
  criada: "Classificar pela data de criação",
  status: "Classificar por status: Atrasada, Aguardando aprovação, Em andamento, Concluída, Cancelada",
  prazo: "Classificar pelo prazo (sem prazo fica no fim)",
};

function ThOrdenavel({ por, ordem, onOrdenar, children }: {
  por: OrdemPor;
  ordem: OrdemAcoes;
  onOrdenar: (por: OrdemPor) => void;
  children: React.ReactNode;
}) {
  const ativo = ordem.por === por;
  const Icone = !ativo ? ChevronsUpDown : ordem.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th aria-sort={ativo ? (ordem.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        className="th-ordenar"
        data-ativo={ativo ? "" : undefined}
        onClick={() => onOrdenar(por)}
        title={ativo ? `${DICA_ORDEM[por]}. Clique para inverter.` : DICA_ORDEM[por]}
      >
        {children}
        <Icone size={11} aria-hidden />
      </button>
    </th>
  );
}

/** chave do filtro -> nome do parâmetro na URL */
const PARAM: Record<keyof ActionFilters, string> = {
  q: "q", sdpo: "sdpo", status: "st",
  programa: "prog", pilar: "pilar", bloco: "bloco", item: "item",
  kpi: "kpi", tool: "ferr", meeting: "reuniao",
  requester: "sol", assignee: "resp", from: "de", to: "ate",
  dept: "setor", sub: "sub",
  mine: "minhas",
};

export type ActionRow = {
  id: string;
  code: number;
  isSdpo: boolean;
  programaName: string | null;
  pilarName: string | null;
  secaoName: string | null;
  blocoName: string | null;
  itemName: string | null;
  seriesName: string | null;
  occurredOn: string | null;
  kpiName: string | null;
  toolName: string | null;
  unitName: string | null;
  requesterId: string | null;
  /** quem CADASTROU a ação: é quem pode editá-la e reatribuí-la */
  createdById: string | null;
  requesterName: string | null;
  problem: string | null;
  createdAt: string;
  priority: Enums<"priority_level">;
  dueDate: string | null;
  demandas: DemandaCard[];
  ccNames: string[];
  attachments: { id: string; filename: string; path: string }[];
};

/** O que o painel da demanda precisa: a demanda e quem manda nela. */
type Painel = { demanda: DemandaInfo; requesterId: string | null; createdById: string | null };

/**
 * O status da PARTE de quem vê numa demanda (LUIZ, 04/12/2026): é o que conta em
 * "Minhas como Responsável". Parte aprovada é Concluída mesmo com a demanda ainda
 * aberta à espera dos outros; parte enviada é Aguardando aprovação; parte em
 * aberto segue o prazo. Mesma regra de `minhas_partes` em `search_action_ids`.
 */
function statusDaParte(p: AssigneeState, d: DemandaCard): EffStatus {
  if (d.status === "done") return "concluida";
  return assigneeEffStatus(p, d.dueDate, d.status === "cancelled");
}

function painelDe(d: DemandaCard, a: ActionRow, di: number): Painel {
  return {
    demanda: {
      id: d.id,
      label: a.demandas.length > 1 ? `#${a.code}.${di + 1}` : `#${a.code}`,
      description: d.description,
      status: d.status as Enums<"action_status">,
      dueDate: d.dueDate,
      priority: a.priority,
      assigneeIds: d.assigneeIds,
      assigneeNames: d.assigneeNames,
      assigneeStates: d.assigneeStates,
      attachments: d.attachments,
      requesterName: a.requesterName,
      problem: a.problem,
      ccNames: a.ccNames,
      isSdpo: a.isSdpo,
      pilarName: a.pilarName,
      secaoName: a.secaoName,
      blocoName: a.blocoName,
      itemName: a.itemName,
      kpiName: a.kpiName,
      toolName: a.toolName,
      seriesName: a.seriesName,
      occurredOn: a.occurredOn,
    },
    requesterId: a.requesterId,
    createdById: a.createdById,
  };
}

export function ActionsManager({
  actions, currentUserId, isAdmin, isOwner, units, aiEnabled,
  filters, ordem, total, abrir = null,
}: {
  actions: ActionRow[];
  filters: ActionFilters;
  /** classificação em vigor, já resolvida da URL pela página */
  ordem: OrdemAcoes;
  total: number;
  currentUserId: string;
  isAdmin: boolean;
  isOwner: boolean;
  units?: Opt[];
  aiEnabled?: boolean;
  /**
   * A ação da demanda pedida pela URL (aviso do sino), lida com a visibilidade
   * de quem clicou; null se não achou. Pode estar fora da página e dos filtros.
   */
  abrir?: ActionRow | null;
}) {
  const [open, setOpen] = useState(false);
  // `?demanda=<id>` (aviso do sino) abre o painel daquela demanda. Outro aviso
  // com a tela já aberta troca a demanda: o pedido muda e o painel acompanha.
  const naUrl = useSearchParams();
  const pedido = naUrl.get(ABRIR_DEMANDA);
  // aberta pelo botão ou pelo aviso de quem saiu sem gestor (`?transferir=1`)
  const pedidoDeTransferir = isAdmin && naUrl.get(ABRIR_TRANSFERENCIA) === "1";
  const [transferindo, setTransferindo] = useState(false);
  const painelDoPedido = (): Painel | null => {
    if (!pedido || !abrir) return null;
    const di = abrir.demandas.findIndex((d) => d.id === pedido);
    return di < 0 ? null : painelDe(abrir.demandas[di], abrir, di);
  };
  const [selected, setSelected] = useState<Painel | null>(painelDoPedido);
  const [pedidoVisto, setPedidoVisto] = useState(pedido);
  if (pedido !== pedidoVisto) {
    setPedidoVisto(pedido);
    const p = painelDoPedido();
    if (p) setSelected(p);
  }
  const fecharPainel = () => {
    setSelected(null);
    tirarDaUrl(ABRIR_DEMANDA);
  };
  const [editAction, setEditAction] = useState<{ id: string; seed: CollectedAction } | null>(null);
  const [editErro, setEditErro] = useState("");

  /**
   * Catálogos do formulário: pessoas, pilares, seções, blocos, itens, KPIs,
   * ferramentas, reuniões e ocorrências.
   *
   * Antes vinham junto com a página, em toda carga e a cada clique de filtro:
   * ~83 KB de JSON para uma janela que na maioria das vezes nem é aberta. Agora
   * são buscados uma única vez, assim que a tela fica ociosa — então quando o
   * usuário clica em "Nova ação" quase sempre já chegaram.
   */
  const [opcoes, setOpcoes] = useState<ActionFormOptions | null>(null);
  const buscando = useRef(false);
  const garantirOpcoes = useCallback(async () => {
    if (buscando.current) return;
    buscando.current = true;
    try {
      setOpcoes(await getActionFormOptions());
    } catch {
      buscando.current = false; // deixa tentar de novo no próximo clique
    }
  }, []);

  // excluída, ou fora do que a pessoa alcança: avisa em vez de abrir a lista calada
  const pedidoAchado = !!pedido && !!abrir?.demandas.some((d) => d.id === pedido);
  useEffect(() => {
    if (!pedido || pedidoAchado) return;
    toast.info("Esta ação não está mais disponível para você.");
    tirarDaUrl(ABRIR_DEMANDA);
  }, [pedido, pedidoAchado]);

  useEffect(() => {
    // veio pelo aviso: o painel já está esperando os catálogos
    if (pedidoAchado) {
      const t = setTimeout(() => void garantirOpcoes(), 0);
      return () => clearTimeout(t);
    }
    // requestIdleCallback não existe no Safari; o timer é a rede de segurança
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => void garantirOpcoes());
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(() => void garantirOpcoes(), 1500);
    return () => clearTimeout(t);
  }, [garantirOpcoes, pedidoAchado]);

  const abrirNovaAcao = () => { setEditAction(null); setOpen(true); void garantirOpcoes(); };

  /**
   * Quem GERE a ação: quem a cadastrou, admin e owner. É quem edita e
   * reatribui. O banco aplica a mesma regra (pode_gerir_acao).
   */
  const podeGerir = (a: ActionRow) => a.createdById === currentUserId || isAdmin || isOwner;
  /** ação toda finalizada não é mais editável (a RPC recusa igual) */
  const finalizadaToda = (a: ActionRow) => a.demandas.every((d) => d.status === "done" || d.status === "cancelled");

  const abrirEdicao = async (a: ActionRow) => {
    setEditErro("");
    void garantirOpcoes();
    const r = await getActionForEdit(a.id);
    if (!("ok" in r) || !r.ok) { setEditErro(r.error); return; }
    setEditAction({
      id: a.id,
      seed: {
        payload: r.payload as CollectedAction["payload"],
        headerFiles: [], demandaFiles: [], summary: "",
      },
    });
    setOpen(true);
  };

  const openPanel = (d: DemandaCard, a: ActionRow, di: number) => {
    void garantirOpcoes();
    setSelected(painelDe(d, a, di));
  };

  // ---------- Filtros (aplicados no banco, sincronizados pela URL) ----------
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const router = useRouter();

  const excluirAcao = async (a: ActionRow) => {
    const ok = await confirmDialog({
      title: `Excluir a ação #${a.code}?`,
      message: "Excluir esta ação e todas as suas demandas?",
      confirmLabel: "Excluir",
      tone: "danger",
    });
    if (!ok) return;
    const fd = new FormData();
    fd.append("id", a.id);
    try {
      const r = await deleteAction(fd);
      if (r?.error) { toast.error(r.error); return; }
      router.refresh();
    } catch {
      toast.error("Não foi possível excluir a ação. Tente de novo.");
    }
  };

  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  /**
   * O que o usuário VÊ marcado, que não é o mesmo que o servidor já respondeu.
   *
   * Sem isto o filtro parecia travado: a caixinha reflete a URL, e o
   * `startTransition` mantém a tela antiga de propósito enquanto a nova carrega.
   * Ou seja, a marcação só aparecia DEPOIS da ida ao banco. Aqui ela é imediata,
   * e a barra de progresso no topo conta que o resultado está vindo.
   */
  const [filtrosVistos, marcarOtimista] = useOptimistic(filters);
  // mesma ideia para a classificação: a seta vira no clique, não na volta do banco
  const [ordemVista, marcarOrdem] = useOptimistic(ordem);

  const countOf = (v: string | string[]) => (Array.isArray(v) ? (v.length > 0 ? 1 : 0) : v ? 1 : 0);
  // contagem e botão "Limpar" seguem o que o usuário ACABOU de marcar, não o que o
  // servidor já confirmou: é o que faz o clique responder na hora.
  // `mine` fica DE FORA: é o modo da tela, tem controle próprio à vista, e contá-lo
  // faria o painel de filtros abrir sozinho toda vez que alguém entra em Ações.
  const activeCount = Object.entries(filtrosVistos)
    .filter(([k]) => k !== "mine")
    .reduce((n, [, v]) => n + countOf(v), 0);
  const hasFilters = activeCount > 0;

  const minhas = filtrosVistos.mine;
  const minhasLigado = minhas.length > 0;

  const [filtersOpen, setFiltersOpen] = useState(hasFilters);
  const [qDraft, setQDraft] = useState(filters.q);

  /**
   * Opções dos filtros: só quando o painel abre, e uma vez por visita. Vinham em
   * toda carga e a cada clique em filtro, para quem nem abria o painel.
   */
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(null);
  const carregandoFiltros = filterOptions === null;
  const buscandoFiltros = useRef(false);
  useEffect(() => {
    if (!filtersOpen || buscandoFiltros.current) return;
    buscandoFiltros.current = true;
    getActionFilterOptions()
      .then(setFilterOptions)
      .catch(() => { buscandoFiltros.current = false; }); // tenta de novo ao reabrir o painel
  }, [filtersOpen]);

  const applyFilters = useCallback((patch: Partial<ActionFilters>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      const param = PARAM[key as keyof ActionFilters];
      next.delete(param);
      // multivalor vai como parâmetro repetido (?sol=A&sol=B): aceita qualquer
      // caractere no valor, inclusive vírgula, que é comum em nomes
      if (Array.isArray(value)) value.forEach((v) => { if (v) next.append(param, v); });
      else if (value) next.set(param, value);
      // status vazio precisa de sentinela: sem o parâmetro a tela volta ao padrão
      if (key === "status" && Array.isArray(value) && value.length === 0) next.set(param, STATUS_TODOS);
    }
    next.delete("p"); // qualquer mudança de filtro volta para a primeira página
    const qs = next.toString();
    startTransition(() => {
      // precisa ser DENTRO da transição: é o que o React exige para casar o
      // estado otimista com a navegação e desfazê-lo sozinho quando ela termina
      marcarOtimista((atual) => ({ ...atual, ...patch }));
      router.push(qs ? `/acoes?${qs}` : "/acoes", { scroll: false });
    });
  }, [router, searchParams, marcarOtimista]);

  /**
   * Troca o modo de exibição. Não passa pelo `applyFilters` porque a URL e o
   * estado divergem aqui: "Todas" é lista vazia no estado, mas precisa de uma
   * sentinela na URL, já que o parâmetro AUSENTE significa o padrão.
   */
  const aplicarMinhas = (papeis: MinhaPapel[]) => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete(PARAM.mine);
    if (papeis.length === 0) next.set(PARAM.mine, MINHA_TODAS);
    else papeis.forEach((p) => next.append(PARAM.mine, p));
    next.delete("p");
    startTransition(() => {
      marcarOtimista((atual) => ({ ...atual, mine: papeis }));
      router.push(`/acoes?${next.toString()}`, { scroll: false });
    });
  };

  /** desmarcar o último papel equivale a pedir "Todas", que é o que a pessoa quis dizer */
  const alternarPapel = (p: MinhaPapel) =>
    aplicarMinhas(minhas.includes(p) ? minhas.filter((x) => x !== p) : [...minhas, p]);

  /**
   * Classifica pela coluna. Volta para a primeira página, como um filtro: a página
   * 7 de outra ordem é outro pedaço da lista, e ficar nela confundiria.
   */
  const ordenar = (por: OrdemPor) => {
    const nova = proximaOrdem(ordemVista, por);
    const next = new URLSearchParams(searchParams.toString());
    next.delete(ORDEM_PARAM);
    next.delete(SENTIDO_PARAM);
    if (!ehOrdemPadrao(nova)) {
      next.set(ORDEM_PARAM, nova.por);
      next.set(SENTIDO_PARAM, nova.dir);
    }
    next.delete("p");
    const qs = next.toString();
    startTransition(() => {
      marcarOrdem(nova);
      router.push(qs ? `/acoes?${qs}` : "/acoes", { scroll: false });
    });
  };

  const clearFilters = () => {
    setQDraft("");
    // as pílulas abertas e ainda vazias somem junto: senão "Limpar filtros"
    // deixaria a fileira de campos em branco na tela, que é o oposto do pedido
    setAdicionados(new Set());
    // "Minhas" não é filtro de painel: limpar os filtros não muda o modo da tela
    const next = new URLSearchParams();
    searchParams.getAll(PARAM.mine).forEach((v) => next.append(PARAM.mine, v));
    // a classificação também não é filtro: limpar não desfaz a ordem escolhida
    for (const k of [ORDEM_PARAM, SENTIDO_PARAM]) {
      const v = searchParams.get(k);
      if (v) next.set(k, v);
    }
    // limpar tira também o recorte padrão de status: é o caminho para ver tudo
    next.set(PARAM.status, STATUS_TODOS);
    const qs = next.toString();
    startTransition(() => {
      marcarOtimista((atual) => ({ ...VAZIO, mine: atual.mine }));
      router.push(qs ? `/acoes?${qs}` : "/acoes", { scroll: false });
    });
  };

  // busca livre: espera o usuário parar de digitar antes de consultar o banco
  useEffect(() => {
    if (qDraft === filters.q) return;
    const t = setTimeout(() => applyFilters({ q: qDraft }), 400);
    return () => clearTimeout(t);
  }, [qDraft, filters.q, applyFilters]);
  useEffect(() => { setQDraft(filters.q); }, [filters.q]);

  const {
    programas: programaOpts, pilares: pilarOpts, blocos: blocoOpts, itens: itemOpts,
    kpis: kpiOpts, tools: toolOpts, meetings: meetingOpts,
    requesters: requesterOpts, assignees: assigneeOpts,
    departments: deptOpts, subdepartments: subOpts,
  } = filterOptions ?? OPCOES_VAZIAS;

  /**
   * Subsetor segue o setor escolhido, como no formulário da ação. Sem setor
   * marcado a lista é inteira; com setor marcado, mostrar subsetor de outra
   * área só ofereceria combinação que devolve zero.
   */
  const subVisiveis = filtrosVistos.dept.length
    ? subOpts.filter((x) => x.deptId && filtrosVistos.dept.includes(x.deptId))
    : subOpts;

  /**
   * Filtros que a pessoa abriu mas ainda não preencheu.
   *
   * Quem tem valor aparece sozinho, porque vem da URL; este estado existe só para
   * o intervalo entre escolher o filtro no menu e escolher o valor dele. Sem ele,
   * o filtro escolhido sumia no mesmo instante em que era escolhido.
   */
  const [adicionados, setAdicionados] = useState<Set<CampoKey>>(new Set());
  const temValor = (k: CampoKey) => {
    // o período é uma pílula só sobre DUAS chaves de filtro; qualquer ponta
    // preenchida já conta como em uso
    if (k === "periodo") return !!filtrosVistos.from || !!filtrosVistos.to;
    const v = filtrosVistos[k];
    return Array.isArray(v) ? v.length > 0 : !!v;
  };
  const visiveis = CAMPOS.map((c) => c.key).filter((k) => temValor(k) || adicionados.has(k));

  const removerFiltro = (k: CampoKey) => {
    setAdicionados((s) => { const n = new Set(s); n.delete(k); return n; });
    // as duas pontas do período saem juntas, senão sobraria metade do recorte
    if (k === "periodo") { applyFilters({ from: "", to: "" }); return; }
    applyFilters({ [k]: Array.isArray(VAZIO[k]) ? [] : "" } as Partial<ActionFilters>);
  };

  const campoDoFiltro = (k: CampoKey) => {
    switch (k) {
      case "status":
        return <MultiSelect inline label="Status" options={(Object.keys(EFF_STATUS_LABEL) as EffStatus[]).map((s) => ({ value: s, label: EFF_STATUS_LABEL[s] }))} selected={filtrosVistos.status} onChange={(v) => applyFilters({ status: v })} />;
      case "sdpo":
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", padding: "0.16rem 0.5rem", fontSize: "0.76rem", border: "1px solid var(--mh-border)", borderRadius: "6px 0 0 6px", background: "var(--mh-surface-1)" }}>
            <span style={{ color: "var(--text-muted)" }}>SDPO:</span>
            <select value={filtrosVistos.sdpo} onChange={(e) => applyFilters({ sdpo: e.target.value })} style={{ border: "none", background: "none", color: "var(--text)", font: "inherit", padding: 0, cursor: "pointer" }}>
              <option value="">Todos</option>
              <option value="sim">Sim</option>
              <option value="nao">Não</option>
            </select>
          </span>
        );
      case "programa":
        return <MultiSelect inline carregando={carregandoFiltros} label="Programa"options={programaOpts.map((p) => ({ value: p, label: p }))} selected={filtrosVistos.programa} onChange={(v) => applyFilters({ programa: v })} />;
      case "pilar":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Pilar" legacyHint="Pilar que não está mais no cadastro ou foi desativado. Continua nas ações antigas." options={pilarOpts.map((p) => ({ value: p.nome, label: p.nome, legacy: p.legacy }))} selected={filtrosVistos.pilar} onChange={(v) => applyFilters({ pilar: v })} />;
      case "bloco":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Bloco" legacyHint="Bloco que não está mais no cadastro ou foi desativado. Continua nas ações antigas." options={blocoOpts.map((b) => ({ value: b.nome, label: b.nome, legacy: b.legacy }))} selected={filtrosVistos.bloco} onChange={(v) => applyFilters({ bloco: v })} />;
      case "item":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Item" legacyHint="Item que não está mais no cadastro ou foi desativado. Continua nas ações antigas." options={itemOpts.map((i) => ({ value: i.nome, label: i.nome, legacy: i.legacy }))} selected={filtrosVistos.item} onChange={(v) => applyFilters({ item: v })} />;
      case "dept":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Setor" options={(deptOpts ?? []).map((d) => ({ value: d.id, label: d.nome }))} selected={filtrosVistos.dept} onChange={(v) => applyFilters({ dept: v })} />;
      case "sub":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Subsetor" options={subVisiveis.map((x) => ({ value: x.id, label: x.nome }))} selected={filtrosVistos.sub} onChange={(v) => applyFilters({ sub: v })} />;
      case "kpi":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="KPI" legacyHint="KPI que não está mais no cadastro ou foi desativado. Continua nas ações antigas." options={kpiOpts.map((x) => ({ value: x.nome, label: x.nome, legacy: x.legacy }))} selected={filtrosVistos.kpi} onChange={(v) => applyFilters({ kpi: v })} />;
      case "tool":
        return <MultiSelect inline searchable carregando={carregandoFiltros}allLabel="Todas" label="Ferramenta" legacyLabel="Legadas" legacyHint="Ferramenta que não está mais no cadastro ou foi desativada. Continua nas ações antigas." options={toolOpts.map((t) => ({ value: t.nome, label: t.nome, legacy: t.legacy }))} selected={filtrosVistos.tool} onChange={(v) => applyFilters({ tool: v })} />;
      case "meeting":
        return <MultiSelect inline searchable carregando={carregandoFiltros}allLabel="Todas" label="Reunião" legacyLabel="Legadas" legacyHint="Reunião que não existe mais como série ativa na agenda. Continua nas ações antigas." options={meetingOpts.map((m) => ({ value: m.nome, label: m.nome, legacy: m.legacy }))} selected={filtrosVistos.meeting} onChange={(v) => applyFilters({ meeting: v })} />;
      case "requester":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Solicitante" legacyHint={PESSOA_LEGADA} options={requesterOpts.map((p) => ({ value: p.nome, label: p.nome, legacy: p.legacy }))} selected={filtrosVistos.requester} onChange={(v) => applyFilters({ requester: v })} />;
      case "assignee":
        return <MultiSelect inline searchable carregando={carregandoFiltros}label="Responsável" legacyHint={PESSOA_LEGADA} options={assigneeOpts.map((p) => ({ value: p.nome, label: p.nome, legacy: p.legacy }))} selected={filtrosVistos.assignee} onChange={(v) => applyFilters({ assignee: v })} />;
      case "periodo":
        return <PeriodoPilula from={filtrosVistos.from} to={filtrosVistos.to} onChange={(p) => applyFilters(p)} />;
    }
  };

  // O banco já devolveu só as ações que casam. Aqui resta recortar as DEMANDAS
  // exibidas dentro de cada ação, para refletir os filtros de status/responsável/busca.
  //
  // A regra é a de `search_action_ids` (LUIZ, 04/12/2026): em "Todas" e na ação
  // que é de quem vê como Solicitante ou Criador, vale a demanda inteira; como
  // Responsável, vale a PARTE de quem vê, e só as demandas em que ela tem parte.
  // Com mais de um papel, a demanda aparece se passar por qualquer um.
  const term = norm(filters.q.trim());
  const filtered = useMemo(() => {
    const mine = filters.mine;
    const passa = (st: EffStatus) => filters.status.length === 0 || filters.status.includes(st);
    return actions
      .map((a) => {
        const inteira = mine.length === 0
          || (mine.includes("sol") && a.requesterId === currentUserId)
          || (mine.includes("cri") && a.createdById === currentUserId);
        const items = a.demandas.flatMap((d, di) => {
          const finalizada = d.status === "done" || d.status === "cancelled";
          const overdue = !!d.dueDate && !finalizada && isOverdue(d.dueDate);
          const daDemanda = effStatus(d.status as Enums<"action_status">, overdue, d.pendingCount > 0);
          // a demanda inteira tem a preferência: é o que a linha mostra para quem acompanha a ação toda
          if (inteira && passa(daDemanda)) return [{ d, di, eff: daDemanda, daDemanda }];
          const parte = mine.includes("resp") ? d.assigneeStates.find((s) => s.id === currentUserId) : undefined;
          if (parte) {
            const daParte = statusDaParte(parte, d);
            if (passa(daParte)) return [{ d, di, eff: daParte, daDemanda }];
          }
          return [];
        });
        return { a, items };
      })
      .map(({ a, items }) => {
        let its = items;
        if (filters.assignee.length) {
          its = its.filter((x) => x.d.assigneeNames.some((n) => filters.assignee.includes(n)));
        }
        return { a, items: its };
      })
      .filter(({ items }) => items.length > 0)
      // Busca só por ID e descrição. Antes varria pilar, seção, bloco, item,
      // solicitante, KPI, ferramenta e nome de responsável, e o resultado vinha
      // cheio de ação que não tinha o termo em lugar nenhum visível na linha:
      // quem procurava por um nome caía em tudo que aquela pessoa pedia. Cada um
      // desses campos tem filtro próprio ao lado, que faz o recorte sem ambiguidade.
      .map(({ a, items }) => {
        if (!term) return { a, items };
        if (norm(`#${a.code}`).includes(term)) return { a, items };
        return { a, items: items.filter((x) => norm(x.d.description).includes(term)) };
      })
      .filter(({ items }) => items.length > 0);
  }, [actions, term, filters.status, filters.assignee, filters.mine, currentUserId]);

  return (
    <div>
      <TopProgress active={isPending} />
      <PageHeader
        title="Ações"
        subtitle="Abertura e acompanhamento de ações."
        action={
          <div style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
            {isOwner && <ImportActionsDialog />}
            {/* o modo "Minhas" entra no recorte exportado, então tem de entrar
                também no aviso do botão: senão ele prometeria a base inteira e
                entregaria só as do usuário */}
            {isOwner && <ExportActionsButton filters={filters} ordem={ordem} hasFilters={hasFilters || minhasLigado} />}
            {isAdmin && (
              <button
                type="button" className="btn btn-ghost" onClick={() => setTransferindo(true)}
                title="Passar ações de uma pessoa para outra, em lote"
              >
                <ArrowRightLeft size={15} aria-hidden /> Transferir
              </button>
            )}
            <button className="btn btn-primary" onClick={abrirNovaAcao}>+ Nova ação</button>
          </div>
        }
      />

      <Section
        title={`${total} ${total === 1 ? "ação" : "ações"}${hasFilters ? " no filtro" : ""}${isPending ? " · atualizando…" : ""}`}
        padded={false}
        /* a lista esmaece enquanto o novo resultado vem, mas segue legível e
           clicável: o usuário pode marcar o próximo filtro sem esperar este */
        bodyStyle={{
          // a tabela tem rolagem lateral própria; aqui ela cortaria a caixa dos filtros
          overflowX: "visible",
          ...(isPending ? { opacity: 0.55, transition: "opacity 120ms" } : {}),
        }}
        /* MODO DA TELA, colado no contador e não no funil.
           Fica fora do painel de filtros de propósito: é o recorte principal e
           precisa estar à vista. E fica à ESQUERDA porque se lê junto do número:
           "85 ações · Minhas como Responsável" é uma frase só; do outro lado da
           linha, o número e o recorte que o explica ficavam distantes.
           Os dois grupos ficam separados para não lerem como uma escolha única de
           cinco opções, e "Todas" vem antes de "Minhas" para a leitura ir do
           amplo para o estreito. */
        titleExtra={
          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap" }}>
            <div style={{ display: "inline-flex", gap: "0.2rem" }}>
              <Seg on={!minhasLigado} onClick={() => { if (minhasLigado) aplicarMinhas([]); }} title="Todas as ações que você alcança">
                Todas
              </Seg>
              <Seg on={minhasLigado} onClick={() => { if (!minhasLigado) aplicarMinhas(MINHA_PADRAO); }} title="Só as ações ligadas a você">
                <User size={11} /> Minhas
              </Seg>
            </div>
            {minhasLigado && (
              <>
                <span className="muted" style={{ fontSize: "0.68rem" }}>como</span>
                <PapeisDropdown selected={minhas} onToggle={alternarPapel} />
              </>
            )}
          </div>
        }
        action={
          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            {hasFilters && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>Limpar filtros</button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${filtersOpen || hasFilters ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setFiltersOpen((v) => !v)}
              style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
            >
              <Filter size={15} />
              Filtros
              {activeCount > 0 && <Badge tone="blue">{activeCount}</Badge>}
            </button>
          </div>
        }
      >
        {filtersOpen && (
          <div style={{ padding: "0.85rem 1.25rem", borderBottom: "1px solid var(--mh-border)", background: "var(--mh-surface-2)" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.45rem" }}>
              {/* A busca fica SEMPRE, porque é a porta de entrada. O resto só
                  aparece quando está em uso: com treze filtros fixos, a tela
                  mostrava treze caixas para expressar, no uso real, uma ou duas. */}
              <input
                className="input"
                value={qDraft}
                onChange={(e) => setQDraft(e.target.value)}
                placeholder="#ID ou descrição…"
                style={{ width: 240, padding: "0.3rem 0.6rem", fontSize: "0.8rem" }}
              />
              {visiveis.map((k) => (
                <Pilula key={k} onRemove={() => removerFiltro(k)}>{campoDoFiltro(k)}</Pilula>
              ))}
              <AdicionarFiltro
                disponiveis={CAMPOS.filter((c) => !visiveis.includes(c.key)).map((c) => ({ key: c.key, label: c.label }))}
                onAdd={(k) => setAdicionados((s) => new Set(s).add(k))}
              />
            </div>
          </div>
        )}
        {filtered.length === 0 ? (
          hasFilters
            ? <EmptyState title="Nenhuma ação encontrada" description="Ajuste ou limpe os filtros para ver as ações." />
            : <EmptyState title="Nenhuma ação" description="Crie ações para acompanhar pendências e o Programa de Excelência." />
        ) : (
          <div style={{ overflowX: "auto" }}>
            {/* largura fixa por coluna: a tabela cabe na tela e o texto longo vira
                reticências, com o dado inteiro na dica. A Descrição fica com o resto */}
            <table className="table" style={{ tableLayout: "fixed", minWidth: 1030 }}>
              <colgroup>
                <col style={{ width: 66 }} />
                <col style={{ width: 70 }} />
                <col style={{ width: 67 }} />
                <col style={{ width: "6%" }} />
                <col style={{ width: "5.5%" }} />
                <col />
                <col style={{ width: "11%" }} />
                <col style={{ width: "8%" }} />
                {/* "Criada em" ganhou espaço para a seta de classificação */}
                <col style={{ width: 88 }} />
                <col style={{ width: 152 }} />
                <col style={{ width: 84 }} />
                <col style={{ width: 73 }} />
                <col style={{ width: 46 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Ação</th>
                  <th>Prioridade</th>
                  <th>Programa</th>
                  <th>Pilar</th>
                  <th>Seção</th>
                  <th>Descrição</th>
                  <th>Responsáveis</th>
                  <th>Solicitante</th>
                  <ThOrdenavel por="criada" ordem={ordemVista} onOrdenar={ordenar}>Criada em</ThOrdenavel>
                  <ThOrdenavel por="status" ordem={ordemVista} onOrdenar={ordenar}>Status</ThOrdenavel>
                  <th style={{ textAlign: "center" }}>Comentários</th>
                  <ThOrdenavel por="prazo" ordem={ordemVista} onOrdenar={ordenar}>Prazo</ThOrdenavel>
                  <th style={{ textAlign: "right" }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.flatMap(({ a, items }, ri) =>
                  items.map(({ d, di, eff, daDemanda }, idx) => {
                    const first = idx === 0;
                    const finalizada = d.status === "done" || d.status === "cancelled";
                    // pelo status mostrado: a parte já concluída não pinta o prazo de vermelho
                    const overdue = !!d.dueDate && !finalizada && isOverdue(d.dueDate)
                      && (eff === "atrasada" || eff === "aguardando");
                    return (
                      <tr
                        key={d.id}
                        onClick={(e) => aoClicarNaLinha(e, () => openPanel(d, a, di))}
                        style={{ cursor: "pointer", borderTop: first && ri > 0 ? "2px solid var(--border-strong)" : undefined, opacity: d.status === "cancelled" ? 0.55 : 1 }}
                      >
                        <td style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                          <button type="button" className="cell-link cell-link-id" onClick={() => openPanel(d, a, di)} title="Abrir o tratamento da ação">
                            #{a.code}{a.demandas.length > 1 ? `.${di + 1}` : ""}
                          </button>
                        </td>
                        {/* um acento por linha (DESIGN.md): o status mantém a cor;
                            prioridade e vínculo com o Programa são taxonomia */}
                        <td>{first && <Badge variant="quiet" tone={PRIORITY_TONE[a.priority]}>{PRIORITY[a.priority]}</Badge>}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{first && (a.programaName ? <Badge variant="quiet" tone="blue">{a.programaName}</Badge> : <span className="soft">—</span>)}</td>
                        <td className="muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.pilarName ?? ""}>{first ? (a.pilarName ?? "—") : ""}</td>
                        <td className="muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.secaoName ?? ""}>{first ? (a.secaoName ?? "—") : ""}</td>
                        <td style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: "help" }} title={d.description}>{d.description}</td>
                        <td style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={d.assigneeNames.map(shortName).join(", ")}>
                          {d.assigneeNames.length > 0 ? (
                            <>
                              {shortName(d.assigneeNames[0])}
                              {d.assigneeNames.length > 1 && <span className="soft" style={{ marginLeft: 4 }}>+{d.assigneeNames.length - 1}</span>}
                            </>
                          ) : <span className="soft">—</span>}
                          {d.assigneeStates.length > 1 && (
                            <span className="soft" style={{ marginLeft: 6 }} title="Responsáveis que já concluíram a parte">
                              · {d.assigneeStates.filter((s) => s.completedAt).length}/{d.assigneeStates.length} ✓
                            </span>
                          )}
                          {d.attachments.length > 0 && <span className="soft" style={{ marginLeft: 6 }} title={`${d.attachments.length} anexo(s)`}>📎{d.attachments.length}</span>}
                        </td>
                        <td className="muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.requesterName ?? ""}>
                          {first ? (a.requesterName ? shortName(a.requesterName) : "—") : ""}
                        </td>
                        <td className="muted" style={{ whiteSpace: "nowrap" }}>{first ? formatDate(a.createdAt) : ""}</td>
                        {/* em "Minhas como Responsável" o status é o da parte de quem vê;
                            quando ele difere do da demanda, a dica diz os dois */}
                        <td
                          style={{ whiteSpace: "nowrap" }}
                          title={eff !== daDemanda ? `Status da sua parte. A demanda está ${EFF_STATUS_LABEL[daDemanda].toLowerCase()}.` : undefined}
                        >
                          <EffStatusBadge eff={eff} overdue={overdue} compacto />
                        </td>
                        {/* sem comentário fica apagado: destaca de longe quem não recebeu follow */}
                        <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            className={d.commentCount > 0 ? "cell-link" : "cell-link soft"}
                            onClick={() => openPanel(d, a, di)}
                            title={d.commentCount > 0 ? `Abrir e ver os ${d.commentCount} comentário(s)` : "Abrir o tratamento da ação"}
                            style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontSize: "0.82rem" }}
                          >
                            <MessageSquare size={13} />
                            {d.commentCount}
                          </button>
                        </td>
                        <td style={{ whiteSpace: "nowrap", color: overdue ? "var(--mh-danger)" : "var(--text-muted)" }}>{d.dueDate ? formatDate(d.dueDate) : "—"}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {/* editar e excluir valem para a ação inteira, por isso só na 1ª linha dela */}
                          <MenuDeLinha
                            rotulo={`Opções da ação #${a.code}`}
                            itens={[
                              { rotulo: "Tratar", icone: <ClipboardCheck size={14} />, onClick: () => openPanel(d, a, di) },
                              ...(first && podeGerir(a) && !finalizadaToda(a)
                                ? [{ rotulo: "Editar", icone: <Pencil size={14} />, onClick: () => void abrirEdicao(a) }]
                                : []),
                              ...(first && isOwner
                                ? [{ rotulo: "Excluir", icone: <Trash2 size={14} />, perigo: true, onClick: () => void excluirAcao(a) }]
                                : []),
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Os catálogos chegam sob demanda. Na prática a busca antecipada já terminou
          quando o usuário clica; o aviso abaixo é para a primeira interação muito
          rápida, ou uma conexão ruim, e some sozinho. */}
      {opcoes ? (
        <ActionDialog
          open={open}
          onClose={() => { setOpen(false); setEditAction(null); }}
          people={opcoes.people}
          pilares={opcoes.pilares}
          secoes={opcoes.secoes}
          blocos={opcoes.blocos}
          itens={opcoes.itens}
          kpis={opcoes.kpis}
          tools={opcoes.tools}
          series={opcoes.series}
          occurrences={opcoes.occurrences}
          units={units}
          departments={opcoes.departments}
          subdepartments={opcoes.subdepartments}
          editing={editAction?.seed ?? null}
          editingActionId={editAction?.id ?? null}
          aiEnabled={aiEnabled}
        />
      ) : (
        open && <CarregandoFormulario onClose={() => setOpen(false)} />
      )}
      {(transferindo || pedidoDeTransferir) && (
        <AcoesTransferirDialog onClose={() => { setTransferindo(false); tirarDaUrl(ABRIR_TRANSFERENCIA); }} />
      )}
      {editErro && (
        <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: "0.5rem 0" }}>{editErro}</p>
      )}

      <DemandaPanel
        open={!!selected && !!opcoes}
        onClose={fecharPainel}
        demanda={selected?.demanda ?? null}
        requesterId={selected?.requesterId ?? null}
        createdById={selected?.createdById ?? null}
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        people={opcoes?.people ?? []}
      />
      {selected && !opcoes && <CarregandoFormulario onClose={fecharPainel} />}
    </div>
  );
}

/**
 * Janela de espera, só para o caso raro de o usuário clicar antes de os catálogos
 * do formulário chegarem. Fecha por X ou clique fora não: mesmo padrão dos
 * formulários do sistema, que só fecham por ação explícita.
 */
function CarregandoFormulario({ onClose }: { onClose: () => void }) {
  return (
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)",
        backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60,
      }}
    >
      <div className="card" style={{ padding: "1.5rem 1.75rem", display: "flex", alignItems: "center", gap: "0.85rem" }}>
        <span
          aria-hidden
          style={{
            width: 18, height: 18, borderRadius: "50%",
            border: "2px solid var(--mh-border)", borderTopColor: "var(--mh-accent-500)",
            animation: "mh-spin 0.7s linear infinite", display: "inline-block",
          }}
        />
        <span className="muted" style={{ fontSize: "0.9rem" }}>Carregando o formulário...</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancelar</button>
      </div>
    </div>
  );
}
