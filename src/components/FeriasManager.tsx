"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban, CalendarPlus, CalendarRange, Check, ChevronRight, FileSpreadsheet, FileText, Pencil, Plane, Send, Settings, Trash2, Undo2, Upload,
} from "lucide-react";
import dynamic from "next/dynamic";
import { Badge } from "@/components/ui/Badge";
import { Dropdown, ItemDeMenu } from "@/components/ui/Dropdown";
import { PageHeader } from "@/components/ui/PageHeader";
import { DetailModal } from "@/components/ui/DetailModal";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { DetailSection, Field, FieldGrid } from "@/components/ui/Field";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExportButton } from "@/components/ui/ExportButton";
import { confirmDialog } from "@/components/ui/confirm";
import type { Person } from "@/components/PeoplePicker";
import { FeriasCalendario } from "@/components/FeriasCalendario";
import { FeriasProgramacao } from "@/components/FeriasProgramacao";
import { FeriasAProgramar, periodoCompleto, pessoasEm, type LinhaAProgramar } from "@/components/FeriasAProgramar";
import { FeriasTimeline, type TimelineLinha } from "@/components/FeriasTimeline";
import {
  AlertaCoincidencia, AlertaDeCoincidencias, LinhaDoTempoDaEquipe, coincidenciasDoPedido, descreverCoincidencia,
  janelaDaEquipe, paresCoincidentes,
} from "@/components/FeriasCoincidencias";
import { useAgendaFerias } from "@/lib/ferias-agenda";
import { SituacaoBadge, rotuloSituacao, type SituacaoColaborador } from "@/components/SituacaoColaborador";
import { formatDate, formatDateTime, normalizar, shortName, somarDias } from "@/lib/format";
import {
  FERIAS_AQUISITIVO_SITUACAO, FERIAS_AQUISITIVO_TONE, FERIAS_STATUS, FERIAS_STATUS_TONE, aquisitivoSemSaldo,
} from "@/lib/constants";
import {
  anosDaEscolhaDecimo, dataDoPrazoDecimo, rotuloAquisitivo, periodoAquisitivo,
  type AquisitivoInfo, type EscolhaDecimo, type EscolhaDecimoDaEquipe, type FeriadoCustom, type ModoPrazo,
  type PrazosLegais, type QuemLanca,
} from "@/lib/ferias";
import {
  cancelarFerias, decidirFerias, efetivarFerias, escolherDecimo, excluirFerias, getContextoEfetivacao, reabrirDecimo,
  urlDoDocumentoDaExcecao,
  type ContextoEfetivacao,
} from "@/lib/actions/ferias";
import type { Enums } from "@/types/database";

// Janelas que só existem quando alguém as abre: o código delas sai do pacote da
// tela e vem sob demanda, no primeiro clique (desempenho, LUIZ 18/11/2026).
const FeriasSolicitarDialog = dynamic(() => import("@/components/FeriasSolicitarDialog").then((m) => m.FeriasSolicitarDialog));
const FeriasImportarFolhaDialog = dynamic(() => import("@/components/FeriasImportarFolhaDialog").then((m) => m.FeriasImportarFolhaDialog));
const FeriasLancarPlanilhaDialog = dynamic(() => import("@/components/FeriasLancarPlanilhaDialog").then((m) => m.FeriasLancarPlanilhaDialog));

/** o retorno de `ferias_painel` (o escopo já vem recortado pela alçada) */
export type FeriasPainel = {
  agora: { userId: string; nome: string | null; setor: string | null; inicio: string; fim: string }[];
  proximas: { userId: string; nome: string | null; inicio: string; fim: string; origem: "efetivada" | "prevista" }[];
  timeline: TimelineLinha[];
  saldos: {
    userId: string; nome: string | null; setor: string | null; saldo: number;
    situacao: string | null; aquisitivoInicio: string | null; aquisitivoFim: string | null;
    gozarAte: string | null;
    /** a empresa importa da folha e a pessoa não veio no relatório */
    semFolha?: boolean;
    /** afastamento/licença em vigor na data; nulo = ativo */
    statusColaborador?: SituacaoColaborador | null;
  }[];
  usaFolha?: boolean;
  janelaInicio: string;
  janelaFim: string;
};

/** a última importação do relatório da folha (só o DP recebe) */
export type UltimaImportacaoFolha = {
  referencia: string;
  dataBase: string | null;
  importadoEm: string;
  importadoPor: string | null;
  pessoas: number;
  periodos: number;
};

export type FeriasRow = {
  id: string;
  status: Enums<"ferias_status">;
  userId: string;
  startDate: string;
  endDate: string;
  dias: number;
  abonoDias: number;
  decimo: boolean;
  aquisitivoInicio: string;
  aquisitivoFim: string;
  reagendadaDe: string | null;
  fullName: string | null;
  employeeCode: string | null;
  departmentName: string | null;
  subdepartmentName: string | null;
  positionName: string | null;
  managerName: string | null;
  unitName: string | null;
  hierarchyName: string | null;
  createdBy: string;
  createdByName: string | null;
  lancadaPeloGestor: boolean;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  efetivadaAt: string | null;
  efetivadaByName: string | null;
  efetivacaoNote: string | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  /** gozo depois do prazo de concessão, lançado pelo DP (art. 137) */
  emDobro: boolean;
  justificativaDobro: string | null;
  /**
   * Exceção à regra lançada pelo DP (LUIZ, 04/12/2026): férias antes de o
   * período aquisitivo completar, por acordo formalizado. Fica para sempre.
   */
  excecao: boolean;
  excecaoMotivo: string | null;
  excecaoPorName: string | null;
  excecaoEm: string | null;
  excecaoDocNome: string | null;
  /** abono pedido depois de 15 dias antes do fim do aquisitivo (art. 143 §1º) */
  abonoForaPrazo: boolean;
  /** adiantamento do 13º pedido depois do prazo da empresa (a lei garante até 31/01) */
  decimoForaPrazo: boolean;
  createdAt: string;
};

/** "Abono fora do prazo", "13º fora do prazo", os dois, ou null. */
function rotuloForaPrazo(r: FeriasRow): string | null {
  if (r.abonoForaPrazo && r.decimoForaPrazo) return "Abono e 13º fora do prazo";
  if (r.abonoForaPrazo) return "Abono fora do prazo";
  if (r.decimoForaPrazo) return "13º fora do prazo";
  return null;
}

/** A explicação da marca, para a ficha e a efetivação. */
function NotaForaPrazo({ row }: { row: FeriasRow }) {
  if (!row.abonoForaPrazo && !row.decimoForaPrazo) return null;
  const partes = [
    row.abonoForaPrazo ? "o abono foi pedido depois de 15 dias antes do fim do período aquisitivo (art. 143 §1º)" : null,
    row.decimoForaPrazo ? "o adiantamento do 13º foi pedido depois do prazo da empresa para o 13º" : null,
  ].filter(Boolean).join(", e ");
  return (
    <p style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--mh-warning)" }}>
      <strong>Fora do prazo legal:</strong> {partes}. A empresa podia recusar; seguir com a previsão é aceitar.
    </p>
  );
}

/**
 * O alerta da exceção à regra, na ficha e na efetivação: o que foi liberado, o
 * motivo, quem autorizou e quando. O documento (a carta) só o DP, o
 * proprietário e o administrador abrem.
 */
function NotaExcecao({ row, podeVerDoc }: { row: FeriasRow; podeVerDoc: boolean }) {
  const [abrindo, setAbrindo] = useState(false);
  if (!row.excecao) return null;
  const abrir = async () => {
    setAbrindo(true);
    const r = await urlDoDocumentoDaExcecao(row.id);
    setAbrindo(false);
    if (r.url) window.open(r.url, "_blank", "noopener");
    else toast.error(r.error ?? "Não foi possível abrir o documento.");
  };
  return (
    <div style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", padding: "0.55rem 0.75rem", borderRadius: 8, background: "var(--mh-warning-soft)", borderLeft: "3px solid var(--mh-warning)" }}>
      <strong>Exceção à regra:</strong> férias antecipadas, antes de o período aquisitivo completar
      ({formatDate(row.aquisitivoFim)}). Lançadas pelo departamento pessoal com acordo formalizado.
      {row.excecaoMotivo && <div style={{ marginTop: 4 }}>Motivo: {row.excecaoMotivo}</div>}
      <div className="soft" style={{ marginTop: 4, fontSize: "0.78rem" }}>
        Autorizada por {row.excecaoPorName ? shortName(row.excecaoPorName) : "departamento pessoal"}
        {row.excecaoEm ? ` em ${formatDateTime(row.excecaoEm)}` : ""}.
      </div>
      {podeVerDoc && (
        <button type="button" className="btn btn-ghost btn-xs" style={{ marginTop: 6 }} disabled={abrindo} onClick={abrir}>
          <FileText size={13} aria-hidden /> {abrindo ? "Abrindo…" : `Abrir o documento${row.excecaoDocNome ? ` (${row.excecaoDocNome})` : ""}`}
        </button>
      )}
    </div>
  );
}

/** A data (no fuso do Brasil) em que um pedido foi aberto. */
const dataDoPedido = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/**
 * A tela de férias, com as caras que o papel pede:
 *  - todo mundo vê "Minhas férias" (saldo por aquisitivo + as próprias previsões);
 *  - gestor ganha a fila de aprovação e o lançamento para a equipe (o caminho
 *    obrigatório do operacional);
 *  - o DP ganha a fila de efetivação, que é onde a previsão vira ausência real.
 *
 * O recorte de LINHAS já vem pronto da RLS (`pode_ver_ferias`); aqui só se
 * decide quais abas e botões existem.
 */
export function FeriasManager({
  rows, meuId, ehDp, veComoDp = false, ehOwner, ehGestor, equipe, vejoEmpresa, podeSolicitar, avisoSolicitar,
  pessoasLancar, meusAquisitivos, feriados, unidadesPorPessoa, convencao, hoje, painel, usaFolha, ultimaImportacao, setores, unidades,
  antecedencia, prazos, escolhasDecimo, painelDecimo, aguardandoDecimo, aProgramar,
}: {
  rows: FeriasRow[];
  meuId: string;
  ehDp: boolean;
  /**
   * Área de Gente (LUIZ, 19/11/2026): vê as abas e as filas do DP, sem os
   * botões. Decidir e efetivar continuam de `ehDp` (e do gestor, na equipe dele)
   */
  veComoDp?: boolean;
  ehOwner: boolean;
  /** lidera equipe de fato (papel + subordinados) */
  ehGestor: boolean;
  /** quem está abaixo de mim no organograma, a cadeia inteira (`my_managed_memberships`) */
  equipe: string[];
  /** a RLS me mostra a empresa toda (DP e Gerencial), não só a minha cadeia */
  vejoEmpresa: boolean;
  podeSolicitar: boolean;
  /** por que o botão Solicitar não aparece (nível bloqueado, sem admissão) */
  avisoSolicitar: string | null;
  pessoasLancar: Person[];
  meusAquisitivos: AquisitivoInfo[];
  feriados: FeriadoCustom[];
  /** as unidades de cada pessoa: o feriado de uma unidade só vale para quem é dela */
  unidadesPorPessoa: Record<string, string[]>;
  /** quem é de sindicato com a regra de início da convenção (LUIZ, 09/12/2026) */
  convencao: string[];
  hoje: string;
  painel: FeriasPainel | null;
  /** a empresa importa os aquisitivos da folha */
  usaFolha: boolean;
  ultimaImportacao: UltimaImportacaoFolha | null;
  /** cadastro de setores: a cor de cada um no calendário sai da ordem dele aqui */
  setores: { id: string; name: string }[];
  /** unidades do seletor do topo (null = todas) */
  unidades: string[] | null;
  /** antecedência mínima, em dias, por quem lança (0 = sem); Configurações > Férias */
  antecedencia: Record<QuemLanca, number>;
  /** abono e 13º pedidos fora do prazo legal: alerta ou bloqueio do colaborador */
  prazos: PrazosLegais;
  /**
   * Quem não solicita as próprias férias (o gestor lança) escolhe, por ano, o
   * adiantamento do 13º. As escolhas dele; null = não é o caso (pede no pedido).
   */
  escolhasDecimo: EscolhaDecimo[] | null;
  /** quem acompanha equipe: os operacionais e a escolha do 13º de cada um no ano */
  painelDecimo: { ano: number; pessoas: EscolhaDecimoDaEquipe[] } | null;
  /**
   * DP: previsões cuja efetivação o banco recusa enquanto o operacional não
   * escolhe o 13º do ano (id → prazo da escolha, aaaa-mm-dd).
   */
  aguardandoDecimo: Record<string, string>;
  /**
   * Quem tem saldo num período aquisitivo e ainda não programou (LUIZ,
   * 03/12/2026); null = não acompanha equipe.
   */
  aProgramar: LinhaAProgramar[] | null;
}) {
  // aba aberta: os cartões do Painel levam aos detalhes
  const [aba, setAba] = useState<string | undefined>(undefined);
  // a lista inteira de um cartão do Painel (de férias agora, próximas saídas)
  const [lista, setLista] = useState<"agora" | "proximas" | null>(null);
  /**
   * Leva à aba do detalhe de um cartão e, quando há, rola até o bloco certo
   * (LUIZ, 12/11/2026). O bloco só existe depois que a aba monta, por isso a
   * rolagem espera o próximo quadro.
   */
  const irPara = (destino: string, ancora?: string) => {
    setAba(destino);
    if (ancora) {
      setTimeout(() => document.getElementById(ancora)?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    }
  };
  const [dialogo, setDialogo] = useState<"solicitar" | "lancar" | null>(null);
  const [importando, setImportando] = useState(false);
  const [loteAberto, setLoteAberto] = useState(false);
  const [reenvio, setReenvio] = useState<FeriasRow | null>(null);
  const [reagendando, setReagendando] = useState<FeriasRow | null>(null);
  const [detalhe, setDetalhe] = useState<FeriasRow | null>(null);
  const [efetivando, setEfetivando] = useState<FeriasRow | null>(null);
  const [nota, setNota] = useState<{ row: FeriasRow; acao: "devolver" | "cancelar" } | null>(null);
  const router = useRouter();

  const minhas = useMemo(() => rows.filter((r) => r.userId === meuId), [rows, meuId]);

  /**
   * De quem é a antecedência mínima no lançamento e no reagendamento, como o
   * banco decide: o DP é sempre DP (mesmo quando é o gestor da pessoa ou
   * reagenda as próprias férias); fora isso, o próprio dono é colaborador e
   * quem mexe na equipe é gestor. O "Solicitar" e a correção do pedido próprio
   * não passam por aqui: são sempre do colaborador.
   */
  const quemNo = (caso: "colaborador" | "lancamento"): QuemLanca =>
    ehDp ? "dp" : caso === "colaborador" ? "colaborador" : "gestor";

  /**
   * Os 13º que a pessoa já pediu (uma vez por ano), sem a linha em edição: o
   * formulário trava a opção nesses anos. O banco confere de novo.
   */
  const decimosDe = (userId: string, excluir?: string) =>
    rows
      .filter((r) => r.userId === userId && r.id !== excluir && r.decimo
        && (r.status === "solicitada" || r.status === "aprovada" || r.status === "efetivada"))
      .map((r) => ({ inicio: r.startDate, fim: r.endDate }));
  /**
   * Minha equipe ou a empresa toda: um recorte da TELA inteira (cartões, filas,
   * todas as previsões e as subabas do painel). Só pergunta a quem enxerga além
   * da própria cadeia E lidera alguém (o dono, o DP que também é gestor, o
   * Gerencial): para os demais as duas respostas seriam a mesma lista.
   * "Minhas férias" e o menu de ações ficam de fora: um é a própria pessoa, o
   * outro é o que ela pode fazer, não o que ela está olhando.
   *
   * É filtro de visão, não de acesso: a RLS continua decidindo o que chega.
   */
  const equipeSet = useMemo(() => new Set(equipe), [equipe]);
  const escolheEscopo = vejoEmpresa && equipe.length > 0;
  // abre na própria equipe (decisão do LUIZ, 05/11/2026): a empresa toda é um clique
  const [escopo, setEscopo] = useState<Escopo>("equipe");
  const soEquipe = escolheEscopo && escopo === "equipe";
  const pessoasNoEscopo = soEquipe ? equipeSet : null;

  const rowsNoEscopo = useMemo(
    () => (soEquipe ? rows.filter((r) => equipeSet.has(r.userId)) : rows),
    [rows, soEquipe, equipeSet]);
  const painelNoEscopo = useMemo<FeriasPainel | null>(() => {
    if (!painel || !soEquipe) return painel;
    const daEquipe = (x: { userId: string }) => equipeSet.has(x.userId);
    return {
      ...painel,
      agora: painel.agora.filter(daEquipe),
      proximas: painel.proximas.filter(daEquipe),
      timeline: painel.timeline.filter(daEquipe),
      saldos: painel.saldos.filter(daEquipe),
    };
  }, [painel, soEquipe, equipeSet]);

  // O reagendamento é uma previsão nova que aponta a original (`reagendadaDe`).
  // A original continua efetivada até o DP efetivar a nova, e é ela que mostra
  // ao gestor e ao DP o que está sendo trocado.
  const porId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const anteriorDe = useCallback(
    (r: FeriasRow) => (r.reagendadaDe ? porId.get(r.reagendadaDe) ?? null : null), [porId]);

  // Quem decide a previsão é o gestor da pessoa ou o DP (`ferias_decidir`). O
  // Gerencial enxerga a empresa toda, mas só decide a própria cadeia: os
  // pedidos dos outros na fila dele virariam botão que só devolve erro.
  const fila = useMemo(
    () => rowsNoEscopo.filter((r) => r.status === "solicitada" && r.userId !== meuId && (ehDp || veComoDp || equipeSet.has(r.userId))),
    [rowsNoEscopo, meuId, ehDp, veComoDp, equipeSet]);
  const filaDp = useMemo(
    () => rowsNoEscopo.filter((r) => r.status === "aprovada").sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [rowsNoEscopo]);

  // o painel traz o FATO (employee_absences, inclusive o histórico pré-módulo);
  // sem ele, cai para as linhas do processo
  const emGozoQtd = painelNoEscopo
    ? painelNoEscopo.agora.length
    : rowsNoEscopo.filter((r) => r.status === "efetivada" && r.startDate <= hoje && r.endDate >= hoje).length;
  const proximasQtd = painelNoEscopo
    ? painelNoEscopo.proximas.length
    : rowsNoEscopo.filter((r) =>
        (r.status === "efetivada" || r.status === "aprovada") && r.startDate > hoje && r.startDate <= somarDias(hoje, 60)).length;
  // Quem está afastado (aposentadoria por invalidez, INSS, licença em vigor) não
  // entra em "A vencer" nem em "Vencidas": o prazo dele não é atraso de ninguém,
  // e contá-lo fazia o painel parecer um problema que não existe (LUIZ,
  // 06/11/2026). Ele continua visível como observação na Visão geral.
  const saldosNoEscopo = painelNoEscopo?.saldos ?? [];
  const aVencerQtd = saldosNoEscopo.filter((s) => s.situacao === "a_vencer" && !s.statusColaborador).length;
  const vencidasQtd = saldosNoEscopo.filter((s) => s.situacao === "vencida" && !s.statusColaborador).length;
  const aVencerAfastados = saldosNoEscopo.filter((s) => s.situacao === "a_vencer" && s.statusColaborador).length;
  const vencidasAfastados = saldosNoEscopo.filter((s) => s.situacao === "vencida" && s.statusColaborador).length;
  const foraDaConta = (n: number) => `${n} afastado${n > 1 ? "s" : ""} fora da conta`;

  const podeGerir = ehGestor || ehDp || veComoDp;
  // quem decide o pedido: o DP, ou o gestor na própria cadeia (`ferias_decidir`)
  const decideOPedido = (r: FeriasRow) => ehDp || equipeSet.has(r.userId);
  // a escolha do 13º dos operacionais, no mesmo recorte do resto da tela
  const decimoNoEscopo = useMemo(
    () => (painelDecimo?.pessoas ?? []).filter((p) => !pessoasNoEscopo || pessoasNoEscopo.has(p.userId)),
    [painelDecimo, pessoasNoEscopo],
  );
  const decimoPendentes = decimoNoEscopo.filter((p) => p.quer === null).length;
  // férias a programar, no mesmo recorte; o cartão e a aba contam pessoas com
  // período completo, as que já podem tirar férias
  const aProgramarNoEscopo = useMemo(
    () => (aProgramar ?? []).filter((l) => !pessoasNoEscopo || pessoasNoEscopo.has(l.userId)),
    [aProgramar, pessoasNoEscopo],
  );
  const aProgramarCompletos = useMemo(() => aProgramarNoEscopo.filter(periodoCompleto), [aProgramarNoEscopo]);
  const aProgramarPessoas = pessoasEm(aProgramarCompletos);
  const aProgramarPeloGestor = pessoasEm(aProgramarCompletos.filter((l) => l.peloGestor));

  // Cinco cartões (LUIZ, 12/11/2026): aprovação e efetivação num só, os dois
  // prazos de concessão num só, e cada número leva ao detalhe. Ficam só no
  // Painel: nas filas e em "Minhas férias" empurravam o conteúdo para baixo.
  // "De férias agora" e "Próximas saídas" abrem a lista inteira numa janela
  // (os blocos com a mesma lista saíram do Painel).
  const cartoes = podeGerir ? (() => {
    const aguardandoGestor = rowsNoEscopo.filter((r) => r.status === "solicitada").length;
    const afastados = aVencerAfastados + vencidasAfastados;
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.8rem" }}>
        <CartaoResumo
          titulo="De férias agora"
          principal={{
            valor: emGozoQtd,
            hint: resumoDeNomes((painelNoEscopo?.agora ?? []).map((r) => r.nome)) || "ninguém em gozo hoje",
            acao: "Ver a lista de quem está de férias", onClick: () => setLista("agora"),
          }}
        />
        <CartaoResumo
          titulo="Próximas saídas"
          principal={{
            valor: proximasQtd,
            hint: resumoDeNomes((painelNoEscopo?.proximas ?? []).map((r) => r.nome)) || "ninguém nos próximos 60 dias",
            acao: "Ver a lista das próximas saídas", onClick: () => setLista("proximas"),
          }}
        />
        <CartaoResumo
          titulo="Aguardando"
          linhas={[
            { valor: aguardandoGestor, rotulo: "aprovação do gestor", pendencia: true,
              acao: "Ver na aba Aprovações", onClick: () => irPara("fila") },
            { valor: filaDp.length, rotulo: "efetivação do DP", pendencia: true,
              // o gestor não tem a aba Efetivação: vê as aprovadas em Todas as previsões
              acao: ehDp || veComoDp ? "Ver na aba Efetivação" : "Ver em Todas as previsões",
              onClick: () => irPara(ehDp || veComoDp ? "efetivacao" : "todas") },
          ]}
        />
        {painelDecimo && decimoNoEscopo.length > 0 && (
          <CartaoResumo
            titulo={`Escolha do 13º de ${painelDecimo.ano}`}
            principal={{
              valor: `${decimoNoEscopo.length - decimoPendentes}/${decimoNoEscopo.length}`,
              cor: decimoPendentes > 0 ? "var(--mh-warning)" : undefined,
              hint: decimoPendentes > 0 ? `${decimoPendentes} sem escolher` : "todos já escolheram",
              acao: "Ver na aba Escolha do 13º", onClick: () => irPara("decimo"),
            }}
          />
        )}
        {aProgramar && (
          <CartaoResumo
            titulo="A programar"
            principal={{
              valor: aProgramarPessoas,
              cor: aProgramarPessoas > 0 ? "var(--mh-warning)" : undefined,
              hint: aProgramarPessoas === 0
                ? "ninguém com período completo"
                : aProgramarPeloGestor === aProgramarPessoas
                  ? "todas pelo gestor"
                  : aProgramarPeloGestor === 0
                    ? "todas pelo colaborador"
                    : `${aProgramarPeloGestor} pelo gestor, ${aProgramarPessoas - aProgramarPeloGestor} pelo colaborador`,
              acao: "Ver na aba A programar", onClick: () => irPara("programar"),
            }}
          />
        )}
        {painel && (
          <CartaoResumo
            titulo="Prazo de concessão"
            linhas={[
              { valor: aVencerQtd, rotulo: "vencendo em 90 dias", pendencia: true,
                acao: "Ver os saldos e prazos, no Painel", onClick: () => irPara("painel", "ferias-saldos") },
              { valor: vencidasQtd, rotulo: "vencidas (em dobro)", cor: vencidasQtd > 0 ? "var(--mh-danger)" : undefined,
                acao: "Ver os saldos e prazos, no Painel", onClick: () => irPara("painel", "ferias-saldos") },
            ]}
            nota={afastados > 0 ? foraDaConta(afastados) : undefined}
          />
        )}
      </div>
    );
  })() : null;

  // Abas num nível só (LUIZ, 12/11/2026): Minhas férias primeiro, para todos
  // (é a que abre), depois o Painel sem subabas, a Programação (que juntou o
  // Acompanhamento), as filas e Todas as previsões. Quem não gere vê só
  // Minhas férias.
  const porSetor = vejoEmpresa && !soEquipe;
  const abas: Tab[] = [];
  abas.push({ id: "minhas", label: "Minhas férias", content: (
    <MinhasFerias
      minhas={minhas} aquisitivos={meusAquisitivos} avisoSolicitar={avisoSolicitar}
      podeSolicitar={podeSolicitar} onSolicitar={() => setDialogo("solicitar")}
      onReenviar={setReenvio} onDetalhe={setDetalhe} onCancelar={(r) => setNota({ row: r, acao: "cancelar" })}
      onReagendar={setReagendando}
      hoje={hoje}
      escolhasDecimo={escolhasDecimo} modoDecimo={prazos.decimo} prazoDecimo={prazos.decimoAte}
    />
  ) });
  if (podeGerir) {
    abas.push(
      { id: "painel", label: "Painel", content: (
        <>
          <div style={{ paddingTop: "0.9rem" }}>{cartoes}</div>
          {painelNoEscopo ? (
            // importar períodos mora só no menu Ações (LUIZ, 06/11/2026): aqui
            // fica a leitura, com a data da última importação
            <VisaoGeral painel={painelNoEscopo} hoje={hoje} ultimaImportacao={ehDp || veComoDp ? ultimaImportacao : null}
              porSetor={porSetor} setores={setores} unidades={unidades} soUsuarios={pessoasNoEscopo} />
          ) : (
            <FeriasCalendario setores={setores} unidades={unidades} hoje={hoje} soUsuarios={pessoasNoEscopo} />
          )}
        </>
      ) },
      { id: "programacao", label: "Programação", content: (
        <FeriasProgramacao setores={setores} unidades={unidades} hoje={hoje} soUsuarios={pessoasNoEscopo} />
      ) },
      ...(aProgramar ? [{
        id: "programar", label: `A programar${aProgramarPessoas ? ` (${aProgramarPessoas})` : ""}`, content: (
          <FeriasAProgramar linhas={aProgramarNoEscopo} />
        ) }] : []),
      { id: "fila", label: `Aprovações${fila.length ? ` (${fila.length})` : ""}`, content: (
        // o aviso de "as outras estão em Toda a empresa" só vale para o DP: o
        // Gerencial não decide as outras equipes, então elas nunca entram na fila dele
        <FilaGestor fila={fila} soEquipe={soEquipe && (ehDp || veComoDp)} anteriorDe={anteriorDe} decide={decideOPedido}
          onDetalhe={setDetalhe} onDevolver={(r) => setNota({ row: r, acao: "devolver" })}
          hoje={hoje} unidades={unidades} soUsuarios={pessoasNoEscopo} porSetor={porSetor} />
      ) },
    );
  }
  if (ehDp || veComoDp) {
    abas.push({ id: "efetivacao", label: `Efetivação${filaDp.length ? ` (${filaDp.length})` : ""}`, content: (
      <FilaDp fila={filaDp} soEquipe={soEquipe} anteriorDe={anteriorDe} aguardandoDecimo={aguardandoDecimo} soLeitura={!ehDp}
        onDetalhe={setDetalhe} onEfetivar={setEfetivando}
        onDevolver={(r) => setNota({ row: r, acao: "devolver" })} />
    ) });
  }
  if (podeGerir && painelDecimo && decimoNoEscopo.length > 0) {
    abas.push({ id: "decimo", label: `Escolha do 13º${decimoPendentes ? ` (${decimoPendentes})` : ""}`, content: (
      <EscolhasDoDecimo
        ano={painelDecimo.ano} prazo={dataDoPrazoDecimo(painelDecimo.ano, prazos.decimoAte)}
        pessoas={decimoNoEscopo} ehDp={ehDp}
      />
    ) });
  }
  if (podeGerir) {
    abas.push({ id: "todas", label: "Todas as previsões", content: (
      <TabelaGeral rows={rowsNoEscopo} onDetalhe={setDetalhe} />
    ) });
  }

  // As ações da tela num menu só, no espaço de ação do cabeçalho: quatro botões
  // soltos disputavam a linha com o subtítulo e passavam por cima dele. Quem
  // tem uma ação só (o colaborador, que só solicita) vê um botão direto.
  const podeLancar = podeGerir && pessoasLancar.length > 0;
  const acoes: { id: string; grupo: "ferias" | "dp"; rotulo: string; icone: React.ReactNode; titulo?: string; fazer: () => void }[] = [];
  if (podeSolicitar) {
    acoes.push({ id: "solicitar", grupo: "ferias", rotulo: "Solicitar férias", icone: <Plane size={14} />, fazer: () => setDialogo("solicitar") });
  }
  if (podeLancar) {
    acoes.push(
      { id: "lancar", grupo: "ferias", rotulo: "Lançar férias", icone: <CalendarPlus size={14} />,
        titulo: "Programar as férias de alguém da equipe", fazer: () => setDialogo("lancar") },
      { id: "lote", grupo: "ferias", rotulo: "Importar programação", icone: <FileSpreadsheet size={14} />,
        titulo: "Lançar as férias da equipe de uma vez, por planilha", fazer: () => setLoteAberto(true) },
    );
  }
  if (ehDp) {
    acoes.push(
      { id: "periodos", grupo: "dp", rotulo: "Importar períodos aquisitivos", icone: <Upload size={14} />,
        titulo: "Modelo do MANAGERHUB ou relatório da folha", fazer: () => setImportando(true) },
      // as regras (antecedência, quem solicita) moram em Configurações; o atalho
      // existe porque lá elas ficavam fora da vista de quem opera o módulo
      { id: "config", grupo: "dp", rotulo: "Configurações de férias", icone: <Settings size={14} />,
        titulo: "Antecedência mínima e quem solicita as próprias férias",
        fazer: () => router.push("/configuracoes?aba=ferias") },
    );
  }
  const tituloGrupo = (texto: string) => (
    <div className="soft" style={{ fontSize: "0.68rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", padding: "0 0.6rem" }}>
      {texto}
    </div>
  );
  const menuDeAcoes = acoes.length === 0 ? null : acoes.length === 1 ? (
    <button type="button" className="btn btn-primary" onClick={acoes[0].fazer} title={acoes[0].titulo}>
      {acoes[0].icone} {acoes[0].rotulo}
    </button>
  ) : (
    <Dropdown rotulo="Ações" variante="primary" alinharDireita largura={270}>
      {(fechar) => (
        <>
          {acoes.some((a) => a.grupo === "ferias") && tituloGrupo("Férias")}
          {acoes.filter((a) => a.grupo === "ferias").map((a) => (
            <ItemDeMenu key={a.id} titulo={a.titulo} onClick={() => { fechar(); a.fazer(); }}>
              <span style={{ display: "inline-flex", marginRight: 8 }}>{a.icone}</span>{a.rotulo}
            </ItemDeMenu>
          ))}
          {acoes.some((a) => a.grupo === "dp") && (
            <div style={{ borderTop: "1px solid var(--mh-border)", paddingTop: "0.6rem" }}>
              {tituloGrupo("Departamento pessoal")}
            </div>
          )}
          {acoes.filter((a) => a.grupo === "dp").map((a) => (
            <ItemDeMenu key={a.id} titulo={a.titulo} onClick={() => { fechar(); a.fazer(); }}>
              <span style={{ display: "inline-flex", marginRight: 8 }}>{a.icone}</span>{a.rotulo}
            </ItemDeMenu>
          ))}
        </>
      )}
    </Dropdown>
  );

  return (
    <>
    <PageHeader
      title="Férias"
      subtitle="A previsão vira planejamento de verdade só depois que o departamento pessoal efetiva"
      action={escolheEscopo ? (
        // ao lado das ações, e não dentro de uma aba: vale para a tela toda
        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
          <AlternadorDeEscopo escopo={escopo} onMudar={setEscopo} />
          {menuDeAcoes}
        </div>
      ) : menuDeAcoes}
    />
    <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>

      <Tabs tabs={abas} active={aba} onActiveChange={setAba} />

      {lista && painelNoEscopo && (
        <ListaDoPainel tipo={lista} painel={painelNoEscopo} onClose={() => setLista(null)} />
      )}

      {importando && (
        <FeriasImportarFolhaDialog ultima={ultimaImportacao} onFechar={() => setImportando(false)} />
      )}
      {loteAberto && (
        <FeriasLancarPlanilhaDialog hoje={hoje} soUsuarios={pessoasNoEscopo} onFechar={() => setLoteAberto(false)} />
      )}
      {dialogo && (
        <FeriasSolicitarDialog
          modo={dialogo}
          pessoas={pessoasLancar}
          aquisitivos={dialogo === "solicitar" ? meusAquisitivos : null}
          feriados={feriados}
          unidadesPorPessoa={unidadesPorPessoa}
          convencao={convencao}
          meuId={meuId}
          hoje={hoje}
          ehDp={ehDp}
          usaFolha={usaFolha}
          // cada um com a sua antecedência (o banco decide igual, pelo papel); no
          // lançamento, os 13º da pessoa escolhida vêm junto com o saldo dela
          // ("Solicitar" é sempre o pedido próprio: a do colaborador, até para o DP)
          antecedencia={antecedencia[dialogo === "solicitar" ? "colaborador" : quemNo("lancamento")]}
          antecedenciaQuem={dialogo === "solicitar" ? "colaborador" : quemNo("lancamento")}
          prazos={prazos}
          decimos={dialogo === "solicitar" ? decimosDe(meuId) : undefined}
          onFechar={() => setDialogo(null)}
        />
      )}
      {reenvio && (
        <FeriasSolicitarDialog
          modo="reenviar"
          aquisitivos={reenvio.userId === meuId ? meusAquisitivos : null}
          feriados={feriados}
          unidadesPorPessoa={unidadesPorPessoa}
          convencao={convencao}
          meuId={meuId}
          hoje={hoje}
          usaFolha={usaFolha}
          // o pedido do colaborador segue a dele; o lançado pelo gestor/DP, a de
          // quem corrige (o banco aplica a mesma regra)
          antecedencia={antecedencia[reenvio.lancadaPeloGestor ? quemNo("lancamento") : "colaborador"]}
          antecedenciaQuem={reenvio.lancadaPeloGestor ? quemNo("lancamento") : "colaborador"}
          prazos={prazos}
          // o que já vinha pedido conta pela data do pedido original (o banco faz igual)
          pedidoEm={{
            abono: reenvio.abonoDias > 0 ? dataDoPedido(reenvio.createdAt) : null,
            decimo: reenvio.decimo ? dataDoPedido(reenvio.createdAt) : null,
          }}
          decimos={decimosDe(reenvio.userId, reenvio.id)}
          alvoId={reenvio.userId}
          inicial={{
            id: reenvio.id, inicio: reenvio.startDate, fim: reenvio.endDate,
            abono: reenvio.abonoDias, decimo: reenvio.decimo,
          }}
          onFechar={() => setReenvio(null)}
        />
      )}
      {reagendando && (
        <FeriasSolicitarDialog
          modo="reagendar"
          aquisitivos={null}
          feriados={feriados}
          unidadesPorPessoa={unidadesPorPessoa}
          convencao={convencao}
          meuId={meuId}
          hoje={hoje}
          // o DP com a dele; o próprio dono com a do colaborador; o gestor da equipe com a do gestor
          antecedencia={antecedencia[quemNo(reagendando.userId === meuId ? "colaborador" : "lancamento")]}
          antecedenciaQuem={quemNo(reagendando.userId === meuId ? "colaborador" : "lancamento")}
          prazos={prazos}
          pedidoEm={{
            abono: reagendando.abonoDias > 0 ? dataDoPedido(reagendando.createdAt) : null,
            decimo: reagendando.decimo ? dataDoPedido(reagendando.createdAt) : null,
          }}
          decimos={decimosDe(reagendando.userId, reagendando.id)}
          alvoId={reagendando.userId}
          inicial={{
            id: reagendando.id, inicio: reagendando.startDate, fim: reagendando.endDate,
            abono: reagendando.abonoDias, decimo: reagendando.decimo,
          }}
          onFechar={() => setReagendando(null)}
        />
      )}
      {detalhe && (
        <DetalheFerias
          row={detalhe} anterior={anteriorDe(detalhe)} meuId={meuId} ehDp={ehDp} ehOwner={ehOwner}
          decide={decideOPedido(detalhe)}
          onFechar={() => setDetalhe(null)}
          onReenviar={(r) => { setDetalhe(null); setReenvio(r); }}
          onReagendar={(r) => { setDetalhe(null); setReagendando(r); }}
          onEfetivar={(r) => { setDetalhe(null); setEfetivando(r); }}
          onDevolver={(r) => { setDetalhe(null); setNota({ row: r, acao: "devolver" }); }}
          onCancelar={(r) => { setDetalhe(null); setNota({ row: r, acao: "cancelar" }); }}
        />
      )}
      {efetivando && (
        <EfetivarDialog row={efetivando} anterior={anteriorDe(efetivando)}
          prazoDecimo={aguardandoDecimo[efetivando.id] ?? null} onFechar={() => setEfetivando(null)}
          onDevolver={(r) => { setEfetivando(null); setNota({ row: r, acao: "devolver" }); }} />
      )}
      {nota && (
        <NotaDialog
          titulo={nota.acao === "devolver" ? "Devolver a previsão" : "Cancelar a previsão"}
          descricao={nota.acao === "devolver"
            ? nota.row.status === "aprovada"
              ? `A previsão de ${shortName(nota.row.fullName)} sai da fila de efetivação do DP e volta para correção de quem abriu. Corrigida, passa de novo pela aprovação do gestor.`
              : `A previsão de ${shortName(nota.row.fullName)} volta para correção de quem abriu.`
            : `As férias de ${shortName(nota.row.fullName)} de ${formatDate(nota.row.startDate)} a ${formatDate(nota.row.endDate)} serão canceladas.`}
          rotuloConfirmar={nota.acao === "devolver" ? "Devolver" : "Cancelar previsão"}
          onConfirmar={async (texto) => {
            const r = nota.acao === "devolver"
              ? await decidirFerias({ id: nota.row.id, aprovar: false, nota: texto })
              : await cancelarFerias({ id: nota.row.id, nota: texto });
            if (r.error) return r.error;
            toast.success(r.message ?? "Feito.");
            setNota(null);
            router.refresh();
            return null;
          }}
          onFechar={() => setNota(null)}
        />
      )}
    </div>
    </>
  );
}

// ============================================================================
// Minhas férias
// ============================================================================

/**
 * De onde sai o saldo: o direito do aquisitivo menos o que a folha já registrou
 * como gozado e o que está previsto aqui. Escrito por extenso porque "18 dias
 * de saldo" sozinho não explica por que não são 30.
 */
function composicaoDoSaldo(a: AquisitivoInfo): string {
  const previstos = a.diasUsados - a.gozadosFolha - a.abonoUsado;
  const partes: string[] = [];
  if (a.gozadosFolha > 0) partes.push(`${a.gozadosFolha} já gozado(s)`);
  if (previstos > 0) partes.push(`${previstos} previsto(s)`);
  if (a.abonoUsado > 0) partes.push(`${a.abonoUsado} de abono`);
  const direito = `${a.diasDireito} dias de direito`;
  return partes.length ? `${direito}: ${partes.join(", ")}` : direito;
}

function MinhasFerias({
  minhas, aquisitivos, podeSolicitar, avisoSolicitar, onSolicitar, onReenviar, onDetalhe, onCancelar, onReagendar, hoje,
  escolhasDecimo, modoDecimo, prazoDecimo,
}: {
  minhas: FeriasRow[];
  aquisitivos: AquisitivoInfo[];
  podeSolicitar: boolean;
  avisoSolicitar: string | null;
  onSolicitar: () => void;
  onReenviar: (r: FeriasRow) => void;
  onDetalhe: (r: FeriasRow) => void;
  onCancelar: (r: FeriasRow) => void;
  onReagendar: (r: FeriasRow) => void;
  hoje: string;
  escolhasDecimo: EscolhaDecimo[] | null;
  modoDecimo: ModoPrazo;
  prazoDecimo: string;
}) {
  // sem saldo e sem nada usado é aquisitivo sem direito (faltas, afastamento): não há o que mostrar
  const relevantes = aquisitivos.filter((a) => !aquisitivoSemSaldo(a.situacao) || a.diasUsados > 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem", paddingTop: "0.9rem" }}>
      {avisoSolicitar && (
        <div className="card card-pad" style={{ fontSize: "0.85rem" }}>
          {avisoSolicitar}
        </div>
      )}

      {escolhasDecimo && <EscolhaDoDecimo escolhas={escolhasDecimo} modo={modoDecimo} ate={prazoDecimo} hoje={hoje} />}

      {relevantes.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0.8rem" }}>
          {relevantes.slice(-4).map((a) => (
            <div key={a.aqInicio} className="card card-pad">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ fontWeight: 700, fontSize: "0.9rem" }}>Aquisitivo {rotuloAquisitivo(a)}</span>
                <Badge tone={FERIAS_AQUISITIVO_TONE[a.situacao] ?? "gray"}>
                  {FERIAS_AQUISITIVO_SITUACAO[a.situacao] ?? a.situacao}
                </Badge>
              </div>
              <p className="soft" style={{ fontSize: "0.76rem", margin: "0.25rem 0 0.6rem" }}>
                Gozar até {formatDate(a.concessivoFim)}
              </p>
              <div style={{ fontSize: "1.35rem", fontWeight: 700 }} className="tabular">
                {a.saldo} <span className="soft" style={{ fontSize: "0.8rem", fontWeight: 400 }}>dia(s) de saldo</span>
              </div>
              <p className="soft" style={{ fontSize: "0.76rem", margin: "0.3rem 0 0" }}>
                {composicaoDoSaldo(a)}
              </p>
            </div>
          ))}
        </div>
      )}

      {minhas.length === 0 ? (
        <EmptyState
          title="Nenhuma previsão de férias"
          description={podeSolicitar
            ? "Solicite as suas férias: o pedido vai ao seu gestor e depois ao departamento pessoal."
            : "Quando houver uma previsão para você, ela aparece aqui com o andamento."}
          action={podeSolicitar ? (
            <button type="button" className="btn btn-primary" onClick={onSolicitar}>
              <Plane size={15} aria-hidden /> Solicitar férias
            </button>
          ) : undefined}
        />
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Período</th>
                <th style={{ width: 70, textAlign: "right" }}>Dias</th>
                <th style={{ width: 80, textAlign: "right" }}>Abono</th>
                <th style={{ width: 170 }}>Aquisitivo</th>
                <th style={{ width: 360 }}>Situação</th>
                <th style={{ width: 210, textAlign: "right" }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {minhas.map((r) => (
                <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => onDetalhe(r)}>
                  <td style={{ fontWeight: 600 }}>
                    {formatDate(r.startDate)} a {formatDate(r.endDate)}
                    {r.status === "efetivada" && r.startDate <= hoje && r.endDate >= hoje && (
                      <span className="soft" style={{ fontWeight: 400 }}> · em gozo</span>
                    )}
                  </td>
                  <td className="tabular" style={{ textAlign: "right" }}>{r.dias}</td>
                  <td className="tabular" style={{ textAlign: "right" }}>{r.abonoDias || "—"}</td>
                  <td className="muted" style={{ fontSize: "0.82rem", whiteSpace: "nowrap" }}>{periodoAquisitivo(r.aquisitivoInicio, r.aquisitivoFim)}</td>
                  <td><SituacaoDoMeuPedido status={r.status} /></td>
                  <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "inline-flex", gap: "0.35rem" }}>
                      {r.status === "reprovada" && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReenviar(r)}>
                          <Pencil size={13} aria-hidden /> Corrigir
                        </button>
                      )}
                      {(r.status === "solicitada" || r.status === "reprovada") && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => onCancelar(r)}>
                          <Ban size={13} aria-hidden /> Cancelar
                        </button>
                      )}
                      {r.status === "efetivada" && r.startDate > hoje && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReagendar(r)}>
                          <CalendarPlus size={13} aria-hidden /> Reagendar
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDetalhe(r)}>Detalhe</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const DIA_SP = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * O adiantamento do 13º de quem não solicita as próprias férias (o gestor
 * lança): a escolha é da pessoa, uma por ano, até o prazo que a empresa
 * definiu (a lei garante até 31/01 do ano das férias), e vai no primeiro
 * período de férias daquele ano.
 *
 * É coisa séria (LUIZ, 10/11/2026): o colaborador confirma, a escolha vai na
 * hora ao DP e não muda mais por aqui. Quem libera uma nova escolha é o DP.
 *
 * A confirmação pede a senha (o mesmo celular passa de um motorista para
 * outro): quem pegou uma sessão esquecida aberta não escolhe pelo colega. Quem
 * confere é o banco, dentro de `ferias_escolher_decimo`.
 */
function EscolhaDoDecimo({ escolhas, modo, ate, hoje }: {
  escolhas: EscolhaDecimo[];
  modo: ModoPrazo;
  /** prazo da empresa, "MM-DD" do ano das férias */
  ate: string;
  hoje: string;
}) {
  const [salvando, iniciar] = useTransition();
  const anos = anosDaEscolhaDecimo(hoje, escolhas, modo, ate);
  const [pedido, setPedido] = useState<{ ano: number; quer: boolean } | null>(null);
  const [erroSenha, setErroSenha] = useState<string | null>(null);

  const escolher = (ano: number, quer: boolean) => { setErroSenha(null); setPedido({ ano, quer }); };

  const confirmar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!pedido) return;
    const senha = String(new FormData(e.currentTarget).get("senha_13") ?? "");
    if (!senha) { setErroSenha("Digite a sua senha."); return; }
    iniciar(async () => {
      const r = await escolherDecimo({ ano: pedido.ano, quer: pedido.quer, senha });
      if (r.error) { setErroSenha(r.error); return; }
      setPedido(null);
      toast.success(r.message ?? "Escolha enviada ao departamento pessoal.");
    });
  };

  return (
    <div className="card card-pad">
      <span style={{ fontWeight: 700, fontSize: "0.92rem" }}>Adiantamento do 13º salário</span>
      <p className="soft" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0.75rem" }}>
        A 1ª parcela do 13º pode ser paga junto com as suas férias, uma vez por ano. Ela vai no primeiro
        período de férias do ano. A escolha é enviada ao departamento pessoal e não pode ser mudada por
        aqui depois de confirmada.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        {anos.map(({ ano, prazo, aberto, escolha }) => (
          <div
            key={ano}
            style={{
              display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
              gap: "0.5rem 1rem", padding: "0.6rem 0.75rem", border: "1px solid var(--border)", borderRadius: 9,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "0.88rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                Férias de {ano}
                {escolha
                  ? <Badge variant="quiet" tone={escolha.quer ? "green" : "gray"}>{escolha.quer ? "Quero adiantar" : "Não quero adiantar"}</Badge>
                  : aberto && <Badge tone="amber">Escolha pendente</Badge>}
              </div>
              <div className="soft" style={{ fontSize: "0.76rem" }}>
                {escolha
                  ? `Enviada ao departamento pessoal em ${DIA_SP.format(new Date(escolha.escolhidoEm))}. Para mudar, fale com o DP.`
                  : aberto
                    ? `Escolha até ${formatDate(prazo)}.`
                    : `Prazo encerrado em ${formatDate(prazo)}.`}
              </div>
            </div>
            {!escolha && aberto && (
              <div style={{ display: "inline-flex", gap: "0.4rem", flexWrap: "wrap" }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={salvando} onClick={() => escolher(ano, true)}>
                  Quero adiantar
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={salvando} onClick={() => escolher(ano, false)}>
                  Não quero adiantar
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <DetailModal
        open={!!pedido}
        onClose={() => { if (!salvando) setPedido(null); }}
        title={pedido ? (pedido.quer ? `Adiantar o 13º nas férias de ${pedido.ano}?` : `Não adiantar o 13º nas férias de ${pedido.ano}?`) : ""}
        width="sm"
        footer={
          <>
            <span />
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button type="button" className="btn btn-ghost" disabled={salvando} onClick={() => setPedido(null)}>Cancelar</button>
              <button type="submit" form="confirmar-13" className="btn btn-primary" disabled={salvando}>
                {salvando ? "Enviando…" : "Confirmar e enviar ao DP"}
              </button>
            </div>
          </>
        }
      >
        {pedido && (
          <form id="confirmar-13" onSubmit={confirmar} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <p style={{ margin: 0, fontSize: "0.875rem", lineHeight: 1.55 }}>
              Você está escolhendo <strong>{pedido.quer ? "receber" : "não receber"}</strong> a 1ª parcela do 13º
              junto com as férias de {pedido.ano}. A escolha vai agora para o departamento pessoal e não pode ser
              mudada por aqui depois.
            </p>
            <div>
              <label className="label" htmlFor="senha_13">Sua senha, para confirmar que é você</label>
              <PasswordInput id="senha_13" name="senha_13" autoComplete="current-password" />
              {erroSenha && (
                <p role="alert" style={{ color: "var(--mh-danger)", fontSize: "0.8rem", margin: "0.4rem 0 0" }}>{erroSenha}</p>
              )}
            </div>
          </form>
        )}
      </DetailModal>
    </div>
  );
}

/**
 * Quem já escolheu o adiantamento do 13º do ano, entre os operacionais que o
 * gestor acompanha (o DP e o Gerencial, a empresa). Aba própria (LUIZ,
 * 10/11/2026); o cartão do topo leva até ela. O DP libera uma nova escolha de
 * quem errou; a do colaborador é definitiva.
 */
function EscolhasDoDecimo({ ano, prazo, pessoas, ehDp }: {
  ano: number;
  /** AAAA-MM-DD */
  prazo: string;
  pessoas: EscolhaDecimoDaEquipe[];
  ehDp: boolean;
}) {
  const pendentes = pessoas.filter((p) => p.quer === null);
  const escolheram = pessoas.filter((p) => p.quer !== null);
  const [filtro, setFiltro] = useState<"pendentes" | "escolheram" | "todos">(pendentes.length > 0 ? "pendentes" : "todos");
  const [salvando, iniciar] = useTransition();
  const [busca, setBusca] = useState("");
  const lista = (filtro === "pendentes" ? pendentes : filtro === "escolheram" ? escolheram : pessoas)
    .filter((p) => casaBusca(busca, p.nome, p.matricula));
  const enviadoEm = (p: EscolhaDecimoDaEquipe) => (p.escolhidoEm ? DIA_SP.format(new Date(p.escolhidoEm)) : "");
  const rotulo = (p: EscolhaDecimoDaEquipe) => (p.quer === null ? "Pendente" : p.quer ? "Quer adiantar" : "Não quer adiantar");

  const liberar = async (p: EscolhaDecimoDaEquipe) => {
    const ok = await confirmDialog({
      title: "Liberar nova escolha do 13º",
      message: (
        <>
          {p.nome} escolheu <strong>{p.quer ? "adiantar" : "não adiantar"}</strong> o 13º das férias de {ano}.
          Liberar apaga essa escolha, tira o 13º das férias de {ano} ainda não efetivadas e avisa a pessoa
          para escolher de novo.
          {hojeSP() > prazo && " O prazo já passou: ela só consegue escolher de novo se a empresa aceitar fora do prazo."}
        </>
      ),
      confirmLabel: "Liberar",
      tone: "danger",
    });
    if (!ok) return;
    iniciar(async () => {
      const r = await reabrirDecimo({ userId: p.userId, ano });
      if (r.error) { toast.error(r.error); return; }
      toast.success(r.message ?? "Escolha liberada.");
    });
  };

  const filtros: { id: typeof filtro; rotulo: string }[] = [
    { id: "pendentes", rotulo: `Pendentes (${pendentes.length})` },
    { id: "escolheram", rotulo: `Já escolheram (${escolheram.length})` },
    { id: "todos", rotulo: `Todos (${pessoas.length})` },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", paddingTop: "0.9rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>Adiantamento do 13º nas férias de {ano}</div>
          <p className="soft" style={{ fontSize: "0.82rem", margin: "0.2rem 0 0" }}>
            Os colaboradores operacionais escolhem em Minhas férias até {formatDate(prazo)}. A escolha vai
            ao departamento pessoal e vale para o primeiro período de férias de {ano}.
          </p>
        </div>
        <ExportButton
          filename={`escolha-13-${ano}`}
          sheetName={`13º ${ano}`}
          headers={["Matrícula", "Nome", "Unidade", "Setor", "Escolha", "Enviada em"]}
          rows={pessoas.map((p) => [p.matricula ?? "", p.nome, p.unidade ?? "", p.setor ?? "", rotulo(p), enviadoEm(p)])}
        />
      </div>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
      <CampoBusca valor={busca} onMudar={setBusca} />
      <div style={{ display: "inline-flex", gap: "0.35rem", flexWrap: "wrap" }}>
        {filtros.map((f) => (
          <button
            key={f.id} type="button" aria-pressed={filtro === f.id}
            className={`btn btn-xs ${filtro === f.id ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setFiltro(f.id)}
          >
            {f.rotulo}
          </button>
        ))}
      </div>
      </div>
      {lista.length === 0 && busca.trim() ? (
        <NinguemNaBusca busca={busca} />
      ) : lista.length === 0 ? (
        <EmptyState
          title={filtro === "pendentes" ? "Todos já escolheram" : "Ninguém por aqui"}
          description={filtro === "pendentes" ? `Todos os operacionais já escolheram o 13º de ${ano}.` : "Nenhum operacional neste recorte."}
        />
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Colaborador</th>
                <th style={{ width: 90 }}>Matrícula</th>
                <th style={{ width: 110 }}>Unidade</th>
                <th>Setor</th>
                <th style={{ width: 170 }}>Escolha</th>
                <th style={{ width: 150 }}>Enviada em</th>
                {ehDp && <th style={{ width: 90 }} />}
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.userId}>
                  <td style={{ fontWeight: 600 }} title={p.nome}>{shortName(p.nome)}</td>
                  <td className="tabular">{p.matricula ?? ""}</td>
                  <td className="muted" style={{ fontSize: "0.82rem" }}>{p.unidade ?? ""}</td>
                  <td className="muted" style={{ fontSize: "0.82rem" }}>{p.setor ?? ""}</td>
                  <td>
                    {p.quer === null
                      ? <Badge tone="amber">Pendente</Badge>
                      : <Badge variant="quiet" tone={p.quer ? "green" : "gray"}>{rotulo(p)}</Badge>}
                  </td>
                  <td className="muted" style={{ fontSize: "0.82rem" }}>
                    {enviadoEm(p)}{p.foraPrazo ? " · fora do prazo" : ""}
                  </td>
                  {ehDp && (
                    <td style={{ textAlign: "right" }}>
                      {p.quer !== null && (
                        <button type="button" className="btn btn-ghost btn-xs" disabled={salvando} onClick={() => liberar(p)}>
                          Liberar
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/**
 * A situação do pedido pelos olhos de quem tirará as férias.
 *
 * Para o DP, "aprovada" é trabalho a fazer, e a tela dele segue em âmbar
 * ("Aguardando efetivação"). Para o colaborador é uma notícia boa pela metade:
 * o gestor já aprovou (verde), e falta o DP efetivar (âmbar, em andamento).
 * São duas pílulas de propósito, exceção à regra de uma por linha do
 * DESIGN.md: cada uma é uma etapa do trâmite (LUIZ, 06/11/2026).
 */
function SituacaoDoMeuPedido({ status }: { status: FeriasRow["status"] }) {
  if (status !== "aprovada") {
    return <Badge tone={FERIAS_STATUS_TONE[status]}>{FERIAS_STATUS[status]}</Badge>;
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
      <Badge tone="green">Aprovada pelo gestor</Badge>
      <Badge tone="amber">Aguardando efetivação do DP</Badge>
    </span>
  );
}

// ============================================================================
// Fila do gestor
// ============================================================================

// ============================================================================
// Cartões do topo
// ============================================================================

/** "Tuany Nobre, Paulo Brant e mais 3": os nomes no rodapé de um cartão */
function resumoDeNomes(nomes: (string | null)[], max = 2): string {
  const curtos = nomes.map((n) => shortName(n)).filter(Boolean);
  if (curtos.length === 0) return "";
  const vistos = curtos.slice(0, max).join(", ");
  return curtos.length > max ? `${vistos} e mais ${curtos.length - max}` : vistos;
}

/** a lista inteira de "De férias agora" ou "Próximas saídas", aberta pelo cartão */
function ListaDoPainel({ tipo, painel, onClose }: {
  tipo: "agora" | "proximas";
  painel: FeriasPainel;
  onClose: () => void;
}) {
  const agora = tipo === "agora";
  const linhas = agora ? painel.agora : painel.proximas;
  return (
    <DetailModal open onClose={onClose} width="md"
      title={agora ? `De férias agora (${linhas.length})` : `Próximas saídas, 60 dias (${linhas.length})`}>
      {linhas.length === 0 ? (
        <p className="soft" style={{ margin: 0, fontSize: "0.86rem" }}>
          {agora ? "Ninguém em gozo hoje." : "Nenhuma saída marcada para os próximos 60 dias."}
        </p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Colaborador</th>
                {agora && <th style={{ width: 170 }}>Setor</th>}
                <th style={{ width: 190 }}>Período</th>
                <th style={{ width: 110 }}>{agora ? "Volta" : "Situação"}</th>
              </tr>
            </thead>
            <tbody>
              {agora
                ? painel.agora.map((a) => (
                    <tr key={`${a.userId}${a.inicio}`}>
                      <td style={{ fontWeight: 600 }} title={a.nome ?? undefined}>{shortName(a.nome)}</td>
                      <td className="muted" style={{ fontSize: "0.82rem" }}>{a.setor ?? "—"}</td>
                      <td>{formatDate(a.inicio)} a {formatDate(a.fim)}</td>
                      <td>{formatDate(somarDias(a.fim, 1))}</td>
                    </tr>
                  ))
                : painel.proximas.map((p) => (
                    <tr key={`${p.userId}${p.inicio}`}>
                      <td style={{ fontWeight: 600 }} title={p.nome ?? undefined}>{shortName(p.nome)}</td>
                      <td>{formatDate(p.inicio)} a {formatDate(p.fim)}</td>
                      <td>
                        <Badge variant="quiet" tone={p.origem === "efetivada" ? "green" : "blue"}>
                          {p.origem === "efetivada" ? "Efetivada" : "Prevista"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
    </DetailModal>
  );
}

type LinhaDoCartao = {
  valor: number;
  rotulo: string;
  /** número acima de zero é pendência: amarelo */
  pendencia?: boolean;
  /** cor própria (vencidas em vermelho), no lugar da regra de pendência */
  cor?: string;
  /** o que o clique faz (title e leitor de tela) */
  acao: string;
  onClick: () => void;
};

/**
 * Um cartão do topo de Férias (LUIZ, 12/11/2026). Com `principal`, o cartão
 * inteiro é o botão; com `linhas`, cada linha leva ao seu detalhe (aprovação
 * e efetivação; vencendo e vencidas). Zero fica apagado; pendência, amarela.
 */
function CartaoResumo({
  titulo, principal, linhas, nota,
}: {
  titulo: string;
  principal?: { valor: React.ReactNode; hint?: string; cor?: string; acao: string; onClick: () => void };
  linhas?: LinhaDoCartao[];
  nota?: string;
}) {
  const rotuloTitulo = (
    <span className="soft" style={{ fontSize: "0.69rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>
      {titulo}
    </span>
  );
  if (principal) {
    const zero = principal.valor === 0;
    return (
      <button type="button" className="card card-pad cartao-resumo" onClick={principal.onClick}
        title={principal.acao} aria-label={`${titulo}: ${principal.acao}`}>
        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
          {rotuloTitulo}
          <ChevronRight size={15} aria-hidden style={{ color: "var(--mh-text-3)", flexShrink: 0 }} />
        </span>
        <span className="tabular" style={{
          fontSize: "1.6rem", fontWeight: 700, lineHeight: 1, letterSpacing: "-0.02em",
          color: principal.cor ?? (zero ? "var(--mh-text-3)" : "var(--mh-text-1)"),
        }}>
          {principal.valor}
        </span>
        {principal.hint && <span className="soft" style={{ fontSize: "0.78rem" }}>{principal.hint}</span>}
      </button>
    );
  }
  return (
    <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
      {rotuloTitulo}
      {(linhas ?? []).map((l) => (
        <button key={l.rotulo} type="button" className="cartao-resumo-linha" onClick={l.onClick}
          title={l.acao} aria-label={`${l.rotulo}: ${l.acao}`}>
          <span className="tabular" style={{
            fontSize: "1.35rem", fontWeight: 700, lineHeight: 1.1, minWidth: "1.6ch",
            color: l.cor ?? (l.valor === 0 ? "var(--mh-text-3)" : l.pendencia ? "var(--mh-warning)" : "var(--mh-text-1)"),
          }}>
            {l.valor}
          </span>
          <span className="soft" style={{ fontSize: "0.8rem" }}>{l.rotulo}</span>
          <ChevronRight size={14} aria-hidden style={{ marginLeft: "auto", color: "var(--mh-text-3)", flexShrink: 0 }} />
        </button>
      ))}
      {nota && <span className="soft" style={{ fontSize: "0.74rem" }}>{nota}</span>}
    </div>
  );
}

/**
 * Busca pelo colaborador nas filas (Aprovações, Efetivação e Escolha do 13º),
 * pedido do LUIZ em 25/11/2026. Nome ou matrícula, sem ligar para acento e
 * maiúscula, como em Todas as previsões.
 */
function CampoBusca({ valor, onMudar }: { valor: string; onMudar: (v: string) => void }) {
  return (
    <input
      type="search" className="input" aria-label="Buscar colaborador"
      placeholder="Buscar colaborador por nome ou matrícula…"
      value={valor} onChange={(e) => onMudar(e.target.value)} style={{ maxWidth: 320 }}
    />
  );
}

const casaBusca = (busca: string, nome: string | null, matricula: string | null) => {
  const q = normalizar(busca.trim());
  return !q || normalizar(`${nome ?? ""} ${matricula ?? ""}`).includes(q);
};

/** A busca não achou ninguém, mas a lista tem gente: diz isso, e não "nada aguardando". */
function NinguemNaBusca({ busca }: { busca: string }) {
  return <EmptyState title="Ninguém encontrado" description={`Nenhum colaborador desta lista corresponde a "${busca.trim()}".`} />;
}

function FilaGestor({
  fila, onDetalhe, onDevolver, soEquipe, anteriorDe, hoje, unidades, soUsuarios, porSetor, decide,
}: {
  fila: FeriasRow[];
  /** quem está olhando decide este pedido? A Área de Gente vê a fila e não decide */
  decide: (r: FeriasRow) => boolean;
  hoje: string;
  /** unidades do seletor do topo (null = todas) */
  unidades: string[] | null;
  /** o "Minha equipe" do topo (null = sem recorte) */
  soUsuarios: Set<string> | null;
  /** compara com o setor do colaborador, e não com a equipe toda */
  porSetor: boolean;
  /** o período que um reagendamento troca (null se não for reagendamento) */
  anteriorDe: (r: FeriasRow) => FeriasRow | null;
  onDetalhe: (r: FeriasRow) => void;
  onDevolver: (r: FeriasRow) => void;
  /** a tela está em "Minha equipe" e há outra fila em "Toda a empresa" */
  soEquipe?: boolean;
}) {
  const [decidindo, iniciar] = useTransition();
  const [vendoEquipe, setVendoEquipe] = useState(false);
  const [busca, setBusca] = useState("");
  const visiveis = fila.filter((r) => casaBusca(busca, r.fullName, r.employeeCode));

  // Quem mais estará fora no período de cada pedido (LUIZ, 12/11/2026): uma
  // busca só, que serve ao alerta de cada linha e à linha do tempo da equipe.
  const janela = useMemo(() => janelaDaEquipe(hoje, fila), [fila, hoje]);
  const agenda = useAgendaFerias(janela.de, janela.ate, unidades, soUsuarios);
  // em "Toda a empresa" o alerta não aparece (LUIZ, 12/11/2026): virava ruído
  const coincidencias = useMemo(
    () => new Map(porSetor ? [] : fila.map((r) => [r.id, coincidenciasDoPedido(agenda.itens, r, false)])),
    [fila, agenda.itens, porSetor]);

  const aprovar = async (r: FeriasRow) => {
    const fora = rotuloForaPrazo(r);
    const antes = anteriorDe(r);
    const coincide = coincidencias.get(r.id) ?? [];
    const novo = `${formatDate(r.startDate)} a ${formatDate(r.endDate)} (${r.dias} dias${r.abonoDias ? ` + ${r.abonoDias} de abono` : ""})`;
    if (!(await confirmDialog({
      title: r.reagendadaDe ? "Aprovar o reagendamento" : "Aprovar a previsão",
      message: (r.reagendadaDe
        ? `${shortName(r.fullName)}: ${antes ? `de ${formatDate(antes.startDate)} a ${formatDate(antes.endDate)} ` : ""}para ${novo}. `
          + "Segue para o departamento pessoal. Quando ele efetivar, o período novo substitui o anterior, que até lá continua valendo."
        : `${shortName(r.fullName)}: ${novo}. A previsão segue para a efetivação do departamento pessoal.`)
        + (fora ? ` Atenção: ${fora.toLowerCase()} legal, a empresa pode recusar. Aprovar é aceitar.` : "")
        + (coincide.length
          ? ` Atenção: coincide com ${coincide.length} ${coincide.length === 1 ? "pessoa" : "pessoas"} ${porSetor ? "do setor" : "da equipe"}: ${coincide.map(descreverCoincidencia).join("; ")}.`
          : ""),
      confirmLabel: "Aprovar",
    }))) return;
    iniciar(async () => {
      const res = await decidirFerias({ id: r.id, aprovar: true });
      if (res.error) { toast.error(res.error); return; }
      toast.success("Previsão aprovada.");
    });
  };

  const rotuloEquipe = `Ver as férias ${porSetor ? "por setor" : "da equipe"} na linha do tempo`;
  // sem nenhum pedido que a pessoa decida, a coluna sai
  const comDecisao = fila.some(decide);

  return (
    <div style={{ paddingTop: "0.9rem" }}>
      {/* um ícone só para a equipe inteira (LUIZ, 12/11/2026), não um por pedido */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem", marginBottom: "0.6rem" }}>
        {fila.length > 0 ? <CampoBusca valor={busca} onMudar={setBusca} /> : <span />}
        <button type="button" className="btn btn-ghost btn-sm" title={rotuloEquipe} aria-label={rotuloEquipe} onClick={() => setVendoEquipe(true)}>
          <CalendarRange size={16} aria-hidden />
        </button>
      </div>
      {fila.length === 0 ? (
        <EmptyState
          title="Nada aguardando você"
          description={soEquipe
            ? "Nenhuma solicitação da sua equipe aguarda decisão. As das outras equipes estão em Toda a empresa."
            : "As solicitações da sua equipe aparecem aqui para aprovar ou devolver."}
        />
      ) : visiveis.length === 0 ? (
        <NinguemNaBusca busca={busca} />
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Colaborador</th>
                <th style={{ width: 150 }}>Setor</th>
                <th style={{ width: 210 }}>Período</th>
                <th style={{ width: 70, textAlign: "right" }}>Dias</th>
                <th style={{ width: 80, textAlign: "right" }}>Abono</th>
                <th style={{ width: 190 }}>Prazo legal</th>
                {comDecisao && <th style={{ width: 250, textAlign: "right" }}>Decisão</th>}
              </tr>
            </thead>
            <tbody>
              {visiveis.map((r) => (
                <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => onDetalhe(r)}>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 600 }}>{shortName(r.fullName)}</span>
                      {r.reagendadaDe && <Badge variant="quiet" tone="amber">Reagendamento</Badge>}
                    </span>
                  </td>
                  <td className="muted" style={{ fontSize: "0.82rem" }}>{r.departmentName ?? "—"}</td>
                  <td>
                    {formatDate(r.startDate)} a {formatDate(r.endDate)}
                    <PeriodoAnterior anterior={anteriorDe(r)} />
                    {/* o alerta amarelo (LUIZ, 12/11/2026): quem é está no ícone da linha do tempo */}
                    <div><AlertaCoincidencia qtd={coincidencias.get(r.id)?.length ?? 0} porSetor={porSetor} /></div>
                  </td>
                  <td className="tabular" style={{ textAlign: "right" }}>{r.dias}</td>
                  <td className="tabular" style={{ textAlign: "right" }}>{r.abonoDias || "—"}</td>
                  <td>
                    {rotuloForaPrazo(r)
                      ? <Badge variant="quiet" tone="amber">{rotuloForaPrazo(r)}</Badge>
                      : <span className="soft">—</span>}
                  </td>
                  {comDecisao && (
                    <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                      {decide(r) && (
                        <div style={{ display: "inline-flex", gap: "0.35rem" }}>
                          <button type="button" className="btn btn-primary btn-sm" disabled={decidindo} onClick={() => aprovar(r)}>
                            <Check size={13} aria-hidden /> Aprovar
                          </button>
                          <button type="button" className="btn btn-warning btn-sm" onClick={() => onDevolver(r)}>
                            <Undo2 size={13} aria-hidden /> Devolver
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {vendoEquipe && (
        <LinhaDoTempoDaEquipe
          pedidos={fila} itens={agenda.itens} carregando={agenda.carregando} erro={agenda.erro}
          porSetor={porSetor} hoje={hoje} onClose={() => setVendoEquipe(false)}
        />
      )}
    </div>
  );
}

/** "antes: ..." sob o período de um reagendamento, para quem decide ver a troca. */
function PeriodoAnterior({ anterior }: { anterior: FeriasRow | null }) {
  if (!anterior) return null;
  return (
    <div className="soft" style={{ fontSize: "0.75rem", whiteSpace: "nowrap" }}>
      antes: {formatDate(anterior.startDate)} a {formatDate(anterior.endDate)}
    </div>
  );
}

// ============================================================================
// Minha equipe ou a empresa toda
// ============================================================================

type Escopo = "equipe" | "empresa";

/**
 * O recorte da tela de férias. Começa em "Minha equipe", a cadeia abaixo de
 * mim no organograma, a mesma de `manages_user`, que é quem eu decido como
 * gestor; "Toda a empresa" é o que o DP opera.
 */
function AlternadorDeEscopo({
  escopo, onMudar,
}: {
  escopo: Escopo;
  onMudar: (e: Escopo) => void;
}) {
  const opcoes: { id: Escopo; rotulo: string }[] = [
    { id: "equipe", rotulo: "Minha equipe" },
    { id: "empresa", rotulo: "Toda a empresa" },
  ];
  return (
    <div role="group" aria-label="Quem mostrar"
      style={{ display: "inline-flex", gap: "0.25rem", padding: "0.2rem", background: "var(--mh-surface-2)", borderRadius: "var(--mh-radius-full)", border: "1px solid var(--mh-border)" }}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" aria-pressed={escopo === o.id}
          className={`btn btn-xs ${escopo === o.id ? "btn-primary" : "btn-ghost"}`}
          onClick={() => onMudar(o.id)}>
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

// ============================================================================
// Fila do DP
// ============================================================================

function FilaDp({
  fila, soEquipe, anteriorDe, aguardandoDecimo, onDetalhe, onEfetivar, onDevolver, soLeitura = false,
}: {
  fila: FeriasRow[];
  /** Área de Gente: a fila sem os botões (só o DP efetiva e devolve) */
  soLeitura?: boolean;
  /** id → prazo da escolha do 13º que ainda segura a efetivação */
  aguardandoDecimo: Record<string, string>;
  /** o período que um reagendamento troca (null se não for reagendamento) */
  anteriorDe: (r: FeriasRow) => FeriasRow | null;
  /** a tela está em "Minha equipe": o vazio aqui não quer dizer que a empresa não tem nada */
  soEquipe?: boolean;
  onDetalhe: (r: FeriasRow) => void;
  onEfetivar: (r: FeriasRow) => void;
  onDevolver: (r: FeriasRow) => void;
}) {
  const [busca, setBusca] = useState("");
  if (fila.length === 0) {
    return (
      <div style={{ paddingTop: "0.9rem" }}>
        <EmptyState
          title="Nada para efetivar"
          description={soEquipe
            ? "Nenhuma previsão da sua equipe aguarda efetivação. As das outras equipes estão em Toda a empresa."
            : "Previsões aprovadas pelo gestor chegam aqui para o cálculo e a efetivação na folha."}
        />
      </div>
    );
  }
  const visiveis = fila.filter((r) => casaBusca(busca, r.fullName, r.employeeCode));
  // Planilha para a conferência do DP (LUIZ, 25/11/2026): o que está na tela,
  // com as datas como data de verdade no Excel, para ordenar e filtrar.
  const anterior = (r: FeriasRow) => {
    const a = anteriorDe(r);
    return a ? `${formatDate(a.startDate)} a ${formatDate(a.endDate)}` : "";
  };
  const situacao = (r: FeriasRow) =>
    aguardandoDecimo[r.id] ? `Aguardando escolha do 13º até ${formatDate(aguardandoDecimo[r.id])}` : "Pronta para efetivar";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", paddingTop: "0.9rem" }}>
    <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
      <CampoBusca valor={busca} onMudar={setBusca} />
      <span className="soft" style={{ fontSize: "0.8rem" }}>{visiveis.length} previsão(ões)</span>
      <div style={{ marginLeft: "auto" }}>
        <ExportButton
          filename={`efetivacao-de-ferias-${hojeSP()}`}
          sheetName="Efetivação"
          headers={["Matrícula", "Colaborador", "Unidade", "Setor", "Subsetor", "Cargo", "Início", "Término", "Dias", "Abono",
            "Adiantar 13º", "Aquisitivo", "Origem", "Período anterior", "Fora do prazo", "Aprovada em", "Aprovada por", "Situação"]}
          colunasDeData={["Início", "Término", "Aprovada em"]}
          rows={visiveis.map((r) => [
            r.employeeCode, r.fullName, r.unitName, r.departmentName, r.subdepartmentName, r.positionName,
            r.startDate, r.endDate, r.dias, r.abonoDias,
            r.decimo ? "Sim" : "Não", periodoAquisitivo(r.aquisitivoInicio, r.aquisitivoFim),
            origemDaPrevisao(r), anterior(r), rotuloForaPrazo(r) ?? "",
            r.decidedAt ? DIA_ISO_SP.format(new Date(r.decidedAt)) : null, r.decidedByName, situacao(r),
          ])}
        />
      </div>
    </div>
    {visiveis.length === 0 ? <NinguemNaBusca busca={busca} /> : (
    <div className="card" style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr>
            <th>Colaborador</th>
            <th style={{ width: 150 }}>Setor</th>
            <th style={{ width: 190 }}>Período</th>
            <th style={{ width: 70, textAlign: "right" }}>Dias</th>
            <th style={{ width: 110 }}>Origem</th>
            <th style={{ width: 190 }}>Prazo legal</th>
            <th style={{ width: 300, textAlign: "right" }}>Efetivação</th>
          </tr>
        </thead>
        <tbody>
          {visiveis.map((r) => (
            <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => onDetalhe(r)}>
              <td style={{ fontWeight: 600 }}>{shortName(r.fullName)}</td>
              <td className="muted" style={{ fontSize: "0.82rem" }}>{r.departmentName ?? "—"}</td>
              <td>
                {formatDate(r.startDate)} a {formatDate(r.endDate)}
                <PeriodoAnterior anterior={anteriorDe(r)} />
              </td>
              <td className="tabular" style={{ textAlign: "right" }}>{r.dias}</td>
              <td>
                {r.excecao
                  ? <span title={r.excecaoMotivo ?? undefined}><Badge variant="quiet" tone="amber">Exceção à regra</Badge></span>
                  : r.emDobro
                  ? <Badge variant="quiet" tone="red">Em dobro</Badge>
                  : r.reagendadaDe
                    ? <Badge variant="quiet" tone="amber">Reagendamento</Badge>
                    : r.lancadaPeloGestor
                      ? <Badge variant="quiet" tone="blue">Pelo gestor</Badge>
                      : <Badge variant="quiet" tone="gray">Solicitada</Badge>}
              </td>
              <td>
                {rotuloForaPrazo(r)
                  ? <Badge variant="quiet" tone="amber">{rotuloForaPrazo(r)}</Badge>
                  : <span className="soft">—</span>}
              </td>
              <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                  {/* O operacional ainda não escolheu o 13º do ano: efetivar agora
                      perderia o adiantamento, e o banco recusa (LUIZ, 17/11/2026). */}
                  {aguardandoDecimo[r.id] ? (
                    <span title={`O colaborador escolhe em Minhas férias até ${formatDate(aguardandoDecimo[r.id])}. A efetivação libera depois da escolha ou quando esse prazo terminar.`}>
                      <Badge tone="amber">Aguardando escolha do 13º</Badge>
                    </span>
                  ) : soLeitura ? (
                    <span className="soft" style={{ fontSize: "0.82rem" }}>Aguardando o DP</span>
                  ) : (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onEfetivar(r)}>
                      <Send size={13} aria-hidden /> Efetivar
                    </button>
                  )}
                  {!soLeitura && (
                    <button type="button" className="btn btn-warning btn-sm" onClick={() => onDevolver(r)}>
                      <Undo2 size={13} aria-hidden /> Devolver
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    )}
    </div>
  );
}

/** A origem da previsão por extenso (a mesma ordem do selo da fila do DP). */
function origemDaPrevisao(r: FeriasRow): string {
  if (r.excecao) return "Exceção à regra (antecipadas)";
  if (r.emDobro) return "Em dobro";
  if (r.reagendadaDe) return "Reagendamento";
  if (r.lancadaPeloGestor) return "Pelo gestor";
  return "Solicitada";
}

/** AAAA-MM-DD no fuso de São Paulo: a planilha transforma em data do Excel. */
const DIA_ISO_SP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

// ============================================================================
// Tabela geral
// ============================================================================

function TabelaGeral({
  rows, onDetalhe,
}: {
  rows: FeriasRow[];
  onDetalhe: (r: FeriasRow) => void;
}) {
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState("");

  const filtradas = useMemo(() => rows.filter((r) => {
    if (status && r.status !== status) return false;
    if (busca) {
      const q = normalizar(busca);
      const alvo = normalizar(`${r.fullName ?? ""} ${r.departmentName ?? ""} ${r.unitName ?? ""} ${r.employeeCode ?? ""}`);
      if (!alvo.includes(q)) return false;
    }
    return true;
  }), [rows, busca, status]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem", paddingTop: "0.9rem" }}>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <input
          className="input" placeholder="Buscar por pessoa, matrícula, setor ou unidade…"
          value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 320 }}
        />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 210 }}>
          <option value="">Todas as situações</option>
          {Object.entries(FERIAS_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="soft" style={{ fontSize: "0.8rem" }}>{filtradas.length} previsão(ões)</span>
        <div style={{ marginLeft: "auto" }}>
          <ExportButton
            filename="previsoes_de_ferias.xlsx"
            sheetName="Férias"
            // matrícula primeiro: é a chave que o DP cruza com a folha
            headers={["Matrícula", "Colaborador", "Setor", "Unidade", "Início", "Término", "Dias", "Abono", "Aquisitivo", "Situação", "Aberta por"]}
            rows={filtradas.map((r) => [
              r.employeeCode, r.fullName, r.departmentName, r.unitName,
              formatDate(r.startDate), formatDate(r.endDate), r.dias, r.abonoDias,
              periodoAquisitivo(r.aquisitivoInicio, r.aquisitivoFim),
              FERIAS_STATUS[r.status], r.createdByName,
            ])}
          />
        </div>
      </div>

      {filtradas.length === 0 ? (
        <EmptyState title="Nada por aqui" description="Nenhuma previsão de férias com esses filtros." />
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Colaborador</th>
                <th style={{ width: 140 }}>Setor</th>
                <th style={{ width: 110 }}>Unidade</th>
                <th style={{ width: 180 }}>Período</th>
                <th style={{ width: 64, textAlign: "right" }}>Dias</th>
                <th style={{ width: 170 }}>Aquisitivo</th>
                <th style={{ width: 220 }}>Situação</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map((r) => (
                <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => onDetalhe(r)}>
                  <td style={{ fontWeight: 600 }}>{shortName(r.fullName)}</td>
                  <td className="muted" style={{ fontSize: "0.82rem" }}>{r.departmentName ?? "—"}</td>
                  <td className="muted" style={{ fontSize: "0.82rem" }}>{r.unitName ?? "—"}</td>
                  <td>{formatDate(r.startDate)} a {formatDate(r.endDate)}</td>
                  <td className="tabular" style={{ textAlign: "right" }}>{r.dias}</td>
                  <td className="muted" style={{ fontSize: "0.82rem", whiteSpace: "nowrap" }}>{periodoAquisitivo(r.aquisitivoInicio, r.aquisitivoFim)}</td>
                  <td><Badge tone={FERIAS_STATUS_TONE[r.status]}>{FERIAS_STATUS[r.status]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Detalhe
// ============================================================================

/**
 * O que um reagendamento troca, dito por extenso. Aprovar ou efetivar não
 * duplica: a efetivação marca a original como reagendada e tira o período
 * antigo da folha e do calendário (`ferias_efetivar`).
 */
function NotaReagendamento({ row, anterior }: { row: FeriasRow; anterior: FeriasRow | null }) {
  if (!row.reagendadaDe) return null;
  const jaTrocou = row.status === "efetivada";
  return (
    <p style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--mh-warning)" }}>
      <strong>Reagendamento</strong>
      {anterior
        ? ` de ${formatDate(anterior.startDate)} a ${formatDate(anterior.endDate)} (${anterior.dias} dias)`
        : ""}
      {jaTrocou
        ? ". O período anterior foi substituído por este."
        : ". Quando o departamento pessoal efetivar, este período substitui o anterior, que até lá continua valendo."}
    </p>
  );
}

function DetalheFerias({
  row, anterior, meuId, ehDp, ehOwner, decide, onFechar, onReenviar, onReagendar, onEfetivar, onDevolver, onCancelar,
}: {
  row: FeriasRow;
  /** a previsão que este reagendamento troca */
  anterior: FeriasRow | null;
  meuId: string;
  ehDp: boolean;
  ehOwner: boolean;
  /** quem vê decide esta pessoa: o DP ou o gestor da cadeia (`ferias_decidir`) */
  decide: boolean;
  onFechar: () => void;
  onReenviar: (r: FeriasRow) => void;
  onReagendar: (r: FeriasRow) => void;
  onEfetivar: (r: FeriasRow) => void;
  onDevolver: (r: FeriasRow) => void;
  onCancelar: (r: FeriasRow) => void;
}) {
  const [excluindo, iniciar] = useTransition();

  const excluir = async () => {
    if (!(await confirmDialog({
      title: "Excluir o registro",
      message: "A exclusão apaga o registro do trâmite. O caminho normal é cancelar, que mantém o histórico. Excluir mesmo assim?",
      confirmLabel: "Excluir",
      tone: "danger",
    }))) return;
    iniciar(async () => {
      const r = await excluirFerias(row.id);
      if (r.error) { toast.error(r.error); return; }
      toast.success(r.message ?? "Excluído.");
      onFechar();
    });
  };

  const podeCancelar =
    (row.status === "solicitada" && (row.createdBy === meuId || ehDp))
    || (row.status === "reprovada" && (row.createdBy === meuId || ehDp))
    || (row.status === "aprovada" && ehDp)
    || (row.status === "efetivada" && ehOwner);

  return (
    <DetailModal
      open
      onClose={onFechar}
      title={shortName(row.fullName)}
      width="lg"
      badges={
        <>
          {row.userId === meuId
            ? <SituacaoDoMeuPedido status={row.status} />
            : <Badge tone={FERIAS_STATUS_TONE[row.status]}>{FERIAS_STATUS[row.status]}</Badge>}
          {row.excecao && <Badge variant="quiet" tone="amber">Exceção à regra</Badge>}
          {row.emDobro && <Badge variant="quiet" tone="red">Em dobro</Badge>}
          {row.reagendadaDe && <Badge variant="quiet" tone="amber">Reagendamento</Badge>}
          {row.lancadaPeloGestor && <Badge variant="quiet" tone="blue">Lançada pelo gestor</Badge>}
          {row.decimo && <Badge variant="quiet" tone="gray">Adianta o 13º</Badge>}
          {rotuloForaPrazo(row) && <Badge variant="quiet" tone="amber">{rotuloForaPrazo(row)}</Badge>}
        </>
      }
      footer={
        <>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            {ehOwner && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={excluindo} onClick={excluir}>
                <Trash2 size={13} aria-hidden /> Excluir
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            {row.status === "reprovada" && row.createdBy === meuId && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReenviar(row)}>
                <Pencil size={13} aria-hidden /> Corrigir e reenviar
              </button>
            )}
            {row.status === "efetivada" && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReagendar(row)}>
                <CalendarPlus size={13} aria-hidden /> Reagendar
              </button>
            )}
            {podeCancelar && (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => onCancelar(row)}>
                <Ban size={13} aria-hidden /> Cancelar
              </button>
            )}
            {/* aguardando o DP: o gestor da cadeia também devolve para correção,
                até o DP efetivar (LUIZ, 07/12/2026); efetivar é só do DP */}
            {row.status === "aprovada" && (ehDp || decide) && (
              <button type="button" className="btn btn-warning btn-sm" onClick={() => onDevolver(row)}>
                <Undo2 size={13} aria-hidden /> Devolver
              </button>
            )}
            {row.status === "aprovada" && ehDp && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onEfetivar(row)}>
                <Send size={13} aria-hidden /> Efetivar
              </button>
            )}
          </div>
        </>
      }
    >
      <FieldGrid>
        <Field label="Colaborador">{row.fullName}</Field>
        <Field label="Matrícula">{row.employeeCode}</Field>
        <Field label="Setor">{row.departmentName}</Field>
        <Field label="Subsetor">{row.subdepartmentName}</Field>
        <Field label="Função">{row.positionName}</Field>
        <Field label="Hierarquia">{row.hierarchyName}</Field>
        <Field label="Gestor">{row.managerName ? shortName(row.managerName) : null}</Field>
        <Field label="Unidade">{row.unitName}</Field>
      </FieldGrid>

      <DetailSection title="O período">
        <FieldGrid min={140}>
          <Field label="Início">{formatDate(row.startDate)}</Field>
          <Field label="Término">{formatDate(row.endDate)}</Field>
          <Field label="Dias de gozo">{String(row.dias)}</Field>
          <Field label="Abono pecuniário">{row.abonoDias ? `${row.abonoDias} dia(s)` : "Não"}</Field>
          <Field label="Aquisitivo">{`${formatDate(row.aquisitivoInicio)} a ${formatDate(row.aquisitivoFim)}`}</Field>
        </FieldGrid>
        <NotaReagendamento row={row} anterior={anterior} />
        {row.emDobro && (
          <p style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--mh-danger)" }}>
            <strong>Férias em dobro</strong> (gozo depois do prazo de concessão, art. 137).
            {row.justificativaDobro ? ` Justificativa do DP: ${row.justificativaDobro}` : ""}
          </p>
        )}
        <NotaExcecao row={row} podeVerDoc={ehDp} />
        <NotaForaPrazo row={row} />
      </DetailSection>

      <DetailSection title="O trâmite">
        <FieldGrid min={180}>
          <Field label="Aberta por">{row.createdByName ? shortName(row.createdByName) : null}</Field>
          <Field label="Aberta em">{formatDateTime(row.createdAt)}</Field>
          {row.decidedAt && (
            <Field label={row.status === "reprovada" ? "Devolvida por" : "Aprovada por"}>
              {`${row.decidedByName ? shortName(row.decidedByName) : "—"} em ${formatDateTime(row.decidedAt)}`}
            </Field>
          )}
          {row.efetivadaAt && (
            <Field label="Efetivada por">{`${row.efetivadaByName ? shortName(row.efetivadaByName) : "—"} em ${formatDateTime(row.efetivadaAt)}`}</Field>
          )}
          {row.cancelledAt && <Field label="Cancelada em">{formatDateTime(row.cancelledAt)}</Field>}
        </FieldGrid>
        {row.decisionNote && (
          <p style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--border)" }}>
            {row.decisionNote}
          </p>
        )}
        {row.efetivacaoNote && (
          <p className="soft" style={{ fontSize: "0.8rem", margin: "0.5rem 0 0" }}>Efetivação: {row.efetivacaoNote}</p>
        )}
        {row.cancelNote && (
          <p className="soft" style={{ fontSize: "0.8rem", margin: "0.5rem 0 0" }}>Cancelamento: {row.cancelNote}</p>
        )}
      </DetailSection>
    </DetailModal>
  );
}

// ============================================================================
// Efetivação (DP)
// ============================================================================

function EfetivarDialog({
  row, anterior, prazoDecimo, onFechar, onDevolver,
}: {
  row: FeriasRow;
  /** a previsão que este reagendamento troca */
  anterior: FeriasRow | null;
  /** o operacional ainda não escolheu o 13º do ano: prazo da escolha (aaaa-mm-dd) */
  prazoDecimo: string | null;
  onFechar: () => void;
  onDevolver: (r: FeriasRow) => void;
}) {
  const [ctx, setCtx] = useState<ContextoEfetivacao | null | "carregando">("carregando");
  const [descontaRv, setDescontaRv] = useState(true);
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, iniciar] = useTransition();

  // o informativo chega por RPC (o RH não lê employee_absences direto)
  useEffect(() => {
    getContextoEfetivacao(row.id).then((c) => setCtx(c));
  }, [row.id]);

  const efetivar = () => {
    setErro("");
    iniciar(async () => {
      const r = await efetivarFerias({ id: row.id, descontaRv, nota: obs });
      if (r.error) { setErro(r.error); return; }
      toast.success("Férias efetivadas.");
      onFechar();
    });
  };

  const c = ctx === "carregando" ? null : ctx;

  return (
    <DetailModal
      open
      onClose={onFechar}
      title={`Efetivar: ${shortName(row.fullName)}`}
      width="md"
      badges={
        <>
          <Badge tone="amber">{FERIAS_STATUS.aprovada}</Badge>
          {row.excecao && <Badge variant="quiet" tone="amber">Exceção à regra</Badge>}
          {row.emDobro && <Badge variant="quiet" tone="red">Em dobro</Badge>}
          {row.reagendadaDe && <Badge variant="quiet" tone="amber">Reagendamento</Badge>}
          {row.decimo && <Badge variant="quiet" tone="gray">Adianta o 13º</Badge>}
          {rotuloForaPrazo(row) && <Badge variant="quiet" tone="amber">{rotuloForaPrazo(row)}</Badge>}
        </>
      }
      footer={
        <>
          <button type="button" className="btn btn-warning btn-sm" onClick={() => onDevolver(row)}>
            <Undo2 size={13} aria-hidden /> Devolver
          </button>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={salvando || !!prazoDecimo} onClick={efetivar}>
              {salvando ? "Efetivando…" : "Confirmar efetivação"}
            </button>
          </div>
        </>
      }
    >
      <FieldGrid min={140}>
        <Field label="Período">{`${formatDate(row.startDate)} a ${formatDate(row.endDate)}`}</Field>
        <Field label="Dias de gozo">{String(row.dias)}</Field>
        <Field label="Abono">{row.abonoDias ? `${row.abonoDias} dia(s)` : "Não"}</Field>
        <Field label="Aquisitivo">{periodoAquisitivo(row.aquisitivoInicio, row.aquisitivoFim)}</Field>
        {c && <Field label="Saldo do aquisitivo">{`${c.saldo ?? "—"} dia(s)`}</Field>}
        {c?.concessivoFim && <Field label="Gozar até">{formatDate(c.concessivoFim)}</Field>}
      </FieldGrid>
      <NotaReagendamento row={row} anterior={anterior} />
      {row.emDobro && (
        <p style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--mh-danger)" }}>
          <strong>Férias em dobro</strong>: o gozo termina depois do prazo de concessão (art. 137).
          {row.justificativaDobro ? ` Justificativa: ${row.justificativaDobro}` : ""}
        </p>
      )}
      <NotaExcecao row={row} podeVerDoc />
      <NotaForaPrazo row={row} />
      {prazoDecimo && (
        <p style={{ fontSize: "0.84rem", margin: "0.6rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--mh-warning)" }}>
          <strong>Aguardando a escolha do 13º.</strong> {shortName(row.fullName)} ainda não escolheu se quer o
          adiantamento do 13º junto com as férias de {row.startDate.slice(0, 4)}. A escolha é do colaborador, em
          Minhas férias, até {formatDate(prazoDecimo)}. Efetivar antes faria o adiantamento se perder, então a
          efetivação libera depois da escolha ou quando esse prazo terminar.
        </p>
      )}

      <DetailSection title={c?.origem === "folha" ? "Dados importados do aquisitivo" : "Informativo do art. 130 (faltas injustificadas)"}>
        {c == null ? (
          <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Carregando…</p>
        ) : (
          <>
            <FieldGrid min={160}>
              {c.origem === "folha" && (
                <>
                  <Field label="Direito no aquisitivo">{`${c.direitoFolha ?? "—"} dias`}</Field>
                  <Field label="Já gozados (importados)">{`${c.gozadosFolha ?? 0} dia(s)`}</Field>
                  {c.referencia && <Field label="Dados de">{formatDate(c.referencia)}</Field>}
                </>
              )}
              <Field label="Faltas registradas aqui">{`${c.faltasDias} dia(s) em ${c.faltasQtd} registro(s)`}</Field>
              {c.origem !== "folha" && <Field label="Direito pela tabela">{`${c.direitoArt130} dias`}</Field>}
            </FieldGrid>
            <p className="soft" style={{ fontSize: "0.76rem", margin: "0.5rem 0 0" }}>
              {c.origem === "folha"
                ? "O direito e os dias gozados vêm da última importação de períodos aquisitivos, que já considera as faltas do art. 130. Ao confirmar, o sistema confere de novo o saldo e o prazo."
                : "Só informação para o cálculo da folha: o sistema não reduz o saldo sozinho."}
              {c.origem !== "folha" && c.direitoArt130 < 30 ? " Atenção: pelas faltas registradas, o direito seria menor que 30 dias." : ""}
            </p>
            {c.irmas.length > 0 && (
              <p className="soft" style={{ fontSize: "0.76rem", margin: "0.4rem 0 0" }}>
                Outros períodos do mesmo aquisitivo: {c.irmas.map((i) => `${formatDate(i.inicio)} a ${formatDate(i.fim)} (${FERIAS_STATUS[i.status as Enums<"ferias_status">] ?? i.status})`).join("; ")}.
              </p>
            )}
          </>
        )}
      </DetailSection>

      <DetailSection title="Efetivação">
        <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.84rem", cursor: "pointer" }}>
          <input type="checkbox" className="mh-switch" role="switch" checked={descontaRv} onChange={(e) => setDescontaRv(e.target.checked)} />
          Os dias contam na proporcionalidade da remuneração variável
        </label>
        <div style={{ marginTop: "0.6rem" }}>
          <label className="label">Observação da efetivação</label>
          <textarea
            className="input" rows={2} value={obs}
            placeholder="Ex.: calculada na folha de setembro."
            onChange={(e) => setObs(e.target.value)}
          />
        </div>
        {erro && (
          <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: "0.6rem 0 0", background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
            {erro}
          </p>
        )}
      </DetailSection>
    </DetailModal>
  );
}

// ============================================================================
// Visão geral (gestor e DP)
// ============================================================================

function VisaoGeral({
  painel, hoje, ultimaImportacao, porSetor, setores, unidades, soUsuarios,
}: {
  painel: FeriasPainel;
  hoje: string;
  /** só o DP recebe */
  ultimaImportacao: UltimaImportacaoFolha | null;
  /** "Toda a empresa": sem o alerta de coincidência */
  porSetor: boolean;
  /** para o calendário do mês (a chave "Mês" de "Quem está fora") */
  setores: { id: string; name: string }[];
  unidades: string[] | null;
  soUsuarios: Set<string> | null;
}) {
  // "Quem está fora" em ano (linha do tempo) ou mês (calendário), no mesmo lugar
  const [visao, setVisao] = useState<"ano" | "mes">("ano");
  const temPrazo = (s: FeriasPainel["saldos"][number]) => s.situacao === "vencida" || s.situacao === "a_vencer";
  // o afastado com prazo vencido ou vencendo sai das pendências e vira observação
  const comPendencia = painel.saldos.filter((s) => (temPrazo(s) && !s.statusColaborador) || s.semFolha);
  const afastadosComPrazo = painel.saldos.filter((s) => temPrazo(s) && s.statusColaborador);
  const semFolhaQtd = painel.saldos.filter((s) => s.semFolha).length;
  const [mostrarTodos, setMostrarTodos] = useState(false);
  const listaSaldos = mostrarTodos ? painel.saldos : comPendencia;

  // Quem fica de férias junto com quem na linha do tempo (LUIZ, 12/11/2026),
  // o mesmo alerta de Aprovações: só na equipe (em "Toda a empresa" virava
  // ruído) e de hoje em diante (o que já passou não pede decisão).
  const pares = useMemo(() => {
    if (porSetor) return [];
    return paresCoincidentes(
      painel.timeline.flatMap((l) => l.itens.map((it, k) => ({
        chave: `${l.userId}|${k}`, userId: l.userId, nome: l.nome, inicio: it.inicio, fim: it.fim,
        situacao: it.tipo === "efetivada" ? "efetivada" : "prevista",
      }))),
      hoje > painel.janelaInicio ? hoje : painel.janelaInicio, painel.janelaFim);
  }, [painel, porSetor, hoje]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem", paddingTop: "0.9rem" }}>
      {/* Quem está fora (LUIZ, 12/11/2026): a linha do tempo de um ano e o
          calendário do mês no mesmo cartão, em vez de duas subabas. */}
      <div className="card card-pad">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Quem está fora</h3>
          <div role="group" aria-label="Ver por"
            style={{ display: "inline-flex", gap: "0.25rem", padding: "0.2rem", background: "var(--mh-surface-2)", borderRadius: "var(--mh-radius-full)", border: "1px solid var(--mh-border)" }}>
            {([["ano", "Ano"], ["mes", "Mês"]] as const).map(([v, r]) => (
              <button key={v} type="button" aria-pressed={visao === v}
                className={`btn btn-xs ${visao === v ? "btn-primary" : "btn-ghost"}`} onClick={() => setVisao(v)}>
                {r}
              </button>
            ))}
          </div>
        </div>
        {visao === "ano" ? (
          painel.timeline.length === 0 ? (
            <p className="soft" style={{ fontSize: "0.82rem", margin: "0.7rem 0 0" }}>Ninguém de férias nos próximos 12 meses.</p>
          ) : (
            <div style={{ marginTop: "0.6rem" }}>
              <FeriasTimeline
                linhas={painel.timeline}
                janelaInicio={painel.janelaInicio}
                janelaFim={painel.janelaFim}
                hoje={hoje}
                semCartao
                // um ano de janela (rola para o lado); a empresa toda passa de cem linhas
                alturaMax={520}
                aviso={pares.length > 0 && <AlertaDeCoincidencias pares={pares} quem="na equipe" />}
              />
            </div>
          )
        ) : (
          <FeriasCalendario setores={setores} unidades={unidades} hoje={hoje} soUsuarios={soUsuarios} />
        )}
      </div>

      <div id="ferias-saldos" className="card card-pad" style={{ scrollMarginTop: 90 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "0.5rem" }}>
          <div>
            <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Saldos e prazos de concessão</h3>
            {ultimaImportacao && (
              <p className="soft" style={{ fontSize: "0.76rem", margin: "0.2rem 0 0" }}>
                Última importação: dados de {formatDate(ultimaImportacao.referencia)}, importados
                em {formatDateTime(ultimaImportacao.importadoEm)}
                {ultimaImportacao.importadoPor ? ` por ${shortName(ultimaImportacao.importadoPor)}` : ""},
                {" "}{ultimaImportacao.pessoas} colaboradores.
                {semFolhaQtd > 0 && ` ${semFolhaQtd} ativo(s) sem período importado.`}
              </p>
            )}
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMostrarTodos((v) => !v)}>
              {mostrarTodos ? "Ver só as pendências" : `Ver todos (${painel.saldos.length})`}
            </button>
          </div>
        </div>
        {listaSaldos.length === 0 ? (
          <p className="soft" style={{ fontSize: "0.82rem", margin: "0.7rem 0 0" }}>
            Nenhum período a vencer ou vencido, e ninguém sem período importado. Tudo em dia.
          </p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "0.7rem" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Colaborador</th>
                  <th style={{ width: 150 }}>Setor</th>
                  <th style={{ width: 170 }}>Aquisitivo</th>
                  <th style={{ width: 80, textAlign: "right" }}>Saldo</th>
                  <th style={{ width: 120 }}>Gozar até</th>
                  <th style={{ width: 130 }}>Situação</th>
                  <th style={{ width: 220 }}>Status do colaborador</th>
                </tr>
              </thead>
              <tbody>
                {listaSaldos.slice(0, 60).map((s) => (
                  <tr key={s.userId}>
                    <td style={{ fontWeight: 600 }}>{shortName(s.nome)}</td>
                    <td className="muted" style={{ fontSize: "0.82rem" }}>{s.setor ?? "—"}</td>
                    <td className="muted" style={{ fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                      {s.aquisitivoInicio && s.aquisitivoFim ? periodoAquisitivo(s.aquisitivoInicio, s.aquisitivoFim) : "—"}
                    </td>
                    <td className="tabular" style={{ textAlign: "right" }}>{s.saldo}</td>
                    <td className="muted" style={{ fontSize: "0.82rem" }}>{s.gozarAte ? formatDate(s.gozarAte) : "—"}</td>
                    <td>
                      {s.semFolha ? (
                        // não é "em dia": a pessoa não veio no relatório, e sem ele
                        // não há saldo conferível (pedidos dela são recusados)
                        <Badge tone="amber">Sem período importado</Badge>
                      ) : s.situacao ? (
                        // afastado: o prazo fica registrado, mas sem o alarme da pílula tintada
                        <Badge tone={FERIAS_AQUISITIVO_TONE[s.situacao] ?? "gray"}
                          variant={s.statusColaborador && temPrazo(s) ? "quiet" : "tint"}>
                          {FERIAS_AQUISITIVO_SITUACAO[s.situacao] ?? s.situacao}
                        </Badge>
                      ) : (
                        <Badge variant="quiet" tone="green">Em dia</Badge>
                      )}
                    </td>
                    <td>
                      {/* explica a situação: "Vencida" de quem está aposentado por
                          invalidez há anos não é atraso do gestor */}
                      <SituacaoBadge situacao={s.statusColaborador} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {listaSaldos.length > 60 && (
              <p className="soft" style={{ fontSize: "0.76rem", margin: "0.5rem 0 0" }}>
                Mostrando 60 de {listaSaldos.length}. Use a exportação de Todas as previsões para a lista completa.
              </p>
            )}
          </div>
        )}
        {afastadosComPrazo.length > 0 && (
          <div style={{ fontSize: "0.8rem", margin: "0.8rem 0 0", paddingLeft: "0.6rem", borderLeft: "2px solid var(--mh-border-strong)" }}>
            <strong>Fora da contagem, por estarem afastados:</strong>
            <ul className="soft" style={{ margin: "0.3rem 0 0", paddingLeft: "1.1rem" }}>
              {afastadosComPrazo.map((s) => (
                <li key={s.userId}>
                  {shortName(s.nome)}: {rotuloSituacao(s.statusColaborador)}
                  {s.statusColaborador?.desde ? ` desde ${formatDate(s.statusColaborador.desde)}` : ""}
                  {s.situacao === "vencida"
                    ? `, aquisitivo vencido${s.gozarAte ? ` em ${formatDate(s.gozarAte)}` : ""}`
                    : `, concessão vence${s.gozarAte ? ` em ${formatDate(s.gozarAte)}` : ""}`}
                  {` (${s.saldo} dia${s.saldo === 1 ? "" : "s"} de saldo).`}
                </li>
              ))}
            </ul>
            <span className="soft">
              O prazo de quem tem afastamento ou licença em vigor não entra em Vencidas nem em A vencer.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// Nota (devolver / cancelar)
// ============================================================================

function NotaDialog({
  titulo, descricao, rotuloConfirmar, onConfirmar, onFechar,
}: {
  titulo: string;
  descricao: string;
  rotuloConfirmar: string;
  /** devolve a mensagem de erro, ou null se deu certo */
  onConfirmar: (nota: string) => Promise<string | null>;
  onFechar: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, iniciar] = useTransition();

  const confirmar = () => {
    setErro("");
    if (!texto.trim()) { setErro("Informe o motivo."); return; }
    iniciar(async () => {
      const e = await onConfirmar(texto.trim());
      if (e) setErro(e);
    });
  };

  return (
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)",
        backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "8vh 1rem", zIndex: 70, overflowY: "auto",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 480, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>{titulo}</h2>
          <button
            type="button" onClick={onFechar} className="muted" aria-label="Fechar"
            style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1 }}
          >
            ×
          </button>
        </div>
        <div style={{ padding: "1.15rem 1.25rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
          <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>{descricao}</p>
          <div>
            <label className="label">Motivo <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <textarea className="input" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </div>
          {erro && (
            <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0, background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
              {erro}
            </p>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={salvando} onClick={confirmar}>
            {salvando ? "Salvando…" : rotuloConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
