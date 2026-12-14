"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle, Ban, CalendarPlus, Check, Download, FileSpreadsheet, FileText, Mail, Paperclip, Pencil, RefreshCw, Send, Sparkles, Stethoscope, Trash2, Undo2, X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { Badge } from "@/components/ui/Badge";
import { DetailSection, Field, FieldGrid } from "@/components/ui/Field";
import { DetailModal } from "@/components/ui/DetailModal";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExportButton } from "@/components/ui/ExportButton";
import { Dropdown } from "@/components/ui/Dropdown";
import { IconImport } from "@/components/ui/ImpExpIcons";
import { PeoplePicker } from "@/components/PeoplePicker";
import { confirmDialog } from "@/components/ui/confirm";
import { formatDate, formatDateTime, normalizar, shortName } from "@/lib/format";
import { formatCpf } from "@/lib/cpf";
import {
  ABSENCE_KIND_LABEL, ABSENCE_KIND_TONE,
  ABSENTEISMO_STATUS, ABSENTEISMO_STATUS_TONE, DIAS_PARA_REVER_INSS, GRAUS_PARENTESCO, SEM_RETORNO,
} from "@/lib/constants";
import {
  anexarDocumentoAbsenteismo, buscarCid, cancelarAbsenteismo, comunicarAberturaPendente, conferirPeriodo, confirmarAbsenteismo, continuaAusente,
  encerrarSemTermino,
  marcarRevisaoDoAfastamento,
  decidirAbsenteismo, getAlertaInss, getAtestado, getCpfDoLancamento, getDocumentoAbsenteismoUrl,
  lancarNaoComparecimento, marcarAbonoNoPonto, reenviarComunicado, removerDocumentoAbsenteismo,
  salvarConfirmacao,
  lerAtestadoComIA,
  type AlertaInss, type AtestadoLido, type ConfirmacaoInput,
} from "@/lib/actions/absenteismos";
import { AprovacaoBloqueada, AvisoDeCruzamento, useConferencia } from "@/components/absenteismo/AvisoDeCruzamento";
import { RelatorioAbsenteismoDialog } from "@/components/RelatorioAbsenteismoDialog";
import {
  comPeriodoOriginal, destinoDoDiaInformado, porExtenso, rotuloDoCruzamento, semJaLancados,
  type Cruzamento, type DiasNovos, type PedidoDeConferencia,
} from "@/lib/absenteismo-cruzamento";
import { efeitoNaRv } from "@/lib/absenteismo-efeito-rv";
import { faixaDaAusencia, minutosDeAusencia, rotuloDeHoras, terminaNoDiaSeguinte } from "@/lib/absenteismo-horas";
import { nomeParaBaixar, rotuloTipoDocumento } from "@/lib/absenteismo-documento";
import { juntarArquivos } from "@/lib/enviar-arquivos";
// só o tipo: o módulo é de servidor, e "use server" não pode reexportar tipo (quebra o arquivo de actions inteiro)
import type { AtestadoLidoPorIA } from "@/lib/atestado-ia";
import type { Enums } from "@/types/database";

// Janelas que só existem quando alguém as abre: o código delas sai do pacote da
// tela e vem sob demanda, no primeiro clique (desempenho, LUIZ 18/11/2026).
const ImportarHistoricoAbsenteismo = dynamic(() => import("@/components/ImportarHistoricoAbsenteismo").then((m) => m.ImportarHistoricoAbsenteismo));
const ImportarComunicadosAbsenteismo = dynamic(() => import("@/components/ImportarComunicadosAbsenteismo").then((m) => m.ImportarComunicadosAbsenteismo));

export type AbsenteismoRow = {
  id: string;
  status: Enums<"absenteismo_status">;
  userId: string;
  occurredOn: string;
  reasonNote: string | null;
  absenceTypeId: string | null;
  typeName: string | null;
  kind: Enums<"absence_kind"> | null;
  requiresDocument: boolean;
  requiresMedical: boolean;
  startDate: string | null;
  endDate: string | null;
  discountsRv: boolean | null;
  note: string | null;
  kinship: string | null;
  workAccident: boolean;
  certificateKind: string | null;
  waived: boolean;
  /**
   * abono ou compensação (LUIZ, 27/11/2026); nulo = falta descontada. waived =
   * abono ou compensação. No atestado em horas (09/12/2026): nulo = abonado,
   * "desconto" = descontado na folha (não é waived), "compensacao" = banco de horas.
   */
  tratamento: Tratamento | "desconto" | null;
  hoursStart: string | null;
  hoursEnd: string | null;
  /** trabalhou parte do dia, com ou sem horário ainda (LUIZ, 12/11/2026) */
  partialDay: boolean;
  /**
   * Primeiro dia do atestado (LUIZ, 12/11/2026): "trabalhou" o dia todo ou
   * "parcial" (horas em hoursStart/hoursEnd). O período segue o documento.
   */
  primeiroDia: PrimeiroDia;
  /** primeiro dia INTEIRO de ausência, calculado no banco */
  ausenciaInicio: string | null;
  /**
   * "Continua ausente" (LUIZ, 17/11/2026): último dia registrado sem comparecer.
   * De occurredOn a ausenteAte são os dias acumulados no lançamento em aberto.
   */
  ausenteAte: string | null;
  fullName: string | null;
  employeeCode: string | null;
  departmentName: string | null;
  subdepartmentName: string | null;
  positionName: string | null;
  managerName: string | null;
  unitName: string | null;
  docPath: string | null;
  docFilename: string | null;
  createdBy: string;
  createdByName: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  emailStatus: string | null;
  emailAt: string | null;
  /** veio da importação de histórico: aprovado, sem comunicado e sem anexo */
  importado: boolean;
  /**
   * Veio da importação de comunicados (LUIZ, 17/11/2026): entrou em aberto, sem
   * e-mail, no nome do gestor atual (createdBy), e segue o fluxo normal.
   */
  comunicadoImportado: boolean;
  /** quem importou o comunicado */
  importadoPorName: string | null;
  /**
   * Lançado sem data de término: a falta (LUIZ, 17/11/2026) e o afastamento em
   * que o INSS não disse até quando (LUIZ, 14/12/2026). Enquanto segue, endDate é
   * SEM_RETORNO; informado o término, vira o último dia e a marca fica.
   */
  faltaContinua: boolean;
  /** afastamento sem término: o dia de conferir de novo no INSS */
  reverEm: string | null;
  /** o término veio do desligamento do colaborador */
  faltaEncerradaNoDesligamento: boolean;
};

/**
 * Linha da aba "Abonos e compensações" (LUIZ, 24 e 27/11/2026): o abono ou a
 * compensação aprovados, com a marca de quem lançou no sistema de ponto, e quando.
 */
export type LinhaAbono = AbsenteismoRow & {
  pontoEm: string | null;
  pontoPorName: string | null;
};

/** Um passo da marca no ponto (LUIZ, 27/11/2026), da tabela absenteismo_ponto_historico. */
export type EventoPonto = { acao: "lancado" | "desfeito" | "retirado"; porName: string | null; em: string };
const ACAO_NO_PONTO: Record<EventoPonto["acao"], string> = {
  lancado: "Lançado no ponto",
  desfeito: "Marca desfeita (ainda não lançado)",
  retirado: "Retirado do ponto (lançamento cancelado)",
};

/** Onde o abono ou a compensação está no ponto: falta lançar, já lançado, ou cancelado depois de lançado. */
function situacaoNoPonto(a: LinhaAbono): "retirar" | "lancar" | "lancado" {
  if (a.status !== "aprovado") return "retirar";
  return a.pontoEm ? "lancado" : "lancar";
}

/**
 * Abono x compensação (LUIZ, 27/11/2026). Nos dois o dia não é descontado na
 * folha nem pesa na remuneração variável; no abono a empresa perdoa as horas, na
 * compensação elas viram débito no banco de horas.
 */
export type Tratamento = "abono" | "compensacao";
const PALAVRAS: Record<Tratamento, { inf: string; Inf: string; part: string; parts: string; Parts: string; subst: string; motivo: string }> = {
  abono: { inf: "abonar", Inf: "Abonar", part: "abonado", parts: "abonados", Parts: "Abonados", subst: "abono", motivo: "Abono" },
  compensacao: { inf: "compensar", Inf: "Compensar", part: "compensado", parts: "compensados", Parts: "Compensados", subst: "compensação", motivo: "Compensação" },
};

/** altura dos botões da coluna Ações: todos iguais, para a linha não pular */
const ALTURA_ACAO = 28;

/** o que foi lançado sem término e ainda segue (enviado ao DP ou aprovado) */
function semTerminoAberto(r: Pick<AbsenteismoRow, "faltaContinua" | "endDate" | "status">): boolean {
  return r.faltaContinua && r.endDate === SEM_RETORNO && (r.status === "pendente" || r.status === "aprovado");
}

/** A dica da coluna Término do que segue sem data. */
function dicaSemTermino(r: Pick<AbsenteismoRow, "kind" | "reverEm">): string {
  if (r.kind !== "afastamento") return "Falta sem data de término: segue faltando";
  return `Afastamento sem data de término${r.reverEm ? `. Conferir no INSS em ${formatDate(r.reverEm)}` : ""}`;
}

export type Pessoa = {
  id: string;
  name: string;
  matricula: string | null;
  setor: string | null;
  subsetor: string | null;
  funcao: string | null;
  gestor: string | null;
  unidade: string | null;
};

type Tipo = {
  id: string;
  name: string;
  description: string | null;
  kind: Enums<"absence_kind">;
  requiresDocument: boolean;
  requiresMedical: boolean;
  requiresCompanion: boolean;
  requiresKinship: boolean;
  discountsRvDefault: boolean;
  active: boolean;
  /** o motivo Abono (LUIZ, 26/11/2026): sempre abonado, destino dos dias abonados à parte */
  abono?: boolean;
  /** o motivo Compensação (LUIZ, 27/11/2026): sempre compensado, destino dos dias compensados à parte */
  compensacao?: boolean;
};

type PrimeiroDia = "integral" | "trabalhou" | "parcial";

type Confirmacao = {
  absenceTypeId: string;
  startDate: string;
  endDate: string;
  note: string;
  parentesco: string;
  acidenteTrabalho: boolean;
  tipoAtestado: string;
  /** afastamento: "medico" | "pericia_inss"; começa em branco e é obrigatório no envio */
  tipoDocumento: string;
  /**
   * Na falta: "" descontada, abono ou compensação (LUIZ, 27/11/2026). No atestado
   * em horas (09/12/2026): "" abonado, "desconto" ou "compensacao".
   */
  tratamento: "" | Tratamento | "desconto";
  cid: string;
  cidDescricao: string;
  medico: string;
  crm: string;
  local: string;
  emitidoEm: string;
  emHoras: boolean;
  horaInicio: string;
  horaFim: string;
  /** só vale em período de 2 dias ou mais, fora da ausência de horas */
  primeiroDia: PrimeiroDia;
  acompanhado: string;
  /** sem data de término; só vale com motivo de falta ou de afastamento */
  semTermino: boolean;
  /** afastamento sem término: dia de conferir no INSS; vazio = a sugestão da tela */
  reverEm: string;
  /**
   * Abonar ou compensar parte dos dias (LUIZ, 26 e 27/11/2026). Não fica no
   * rascunho: vai só no envio, quando o banco separa os dias num lançamento à parte.
   */
  abonoParcial: boolean;
  abonoInicio: string;
  abonoFim: string;
  parteTratamento: Tratamento;
};

/**
 * Reduz a foto para a leitura com IA (o anexo guardado continua o original):
 * foto de celular passa de 4000 px e vários MB, e a IA lê bem com 2000 px.
 * PDF e o que o navegador não abre (HEIC fora do Safari) seguem como vieram.
 */
async function reduzirParaLeitura(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.size < 1_500_000) return f;
  try {
    const img = await createImageBitmap(f);
    const escala = Math.min(1, 2000 / Math.max(img.width, img.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.width * escala);
    cv.height = Math.round(img.height * escala);
    cv.getContext("2d")?.drawImage(img, 0, 0, cv.width, cv.height);
    const blob: Blob | null = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch {
    return f;
  }
}

/** Anexa o documento comprobatório ao lançamento. */
async function anexarDocumento(id: string, arquivo: File): Promise<{ error?: string }> {
  const fd = new FormData();
  fd.set("id", id);
  const error = await juntarArquivos(fd, [{ campo: "file", arquivos: [arquivo] }]);
  return error ? { error } : anexarDocumentoAbsenteismo(fd);
}

/** Dias corridos do período, contando os dois extremos. */
function diasDoPeriodo(inicio: string, fim: string): number | null {
  if (!inicio || !fim) return null;
  const n = Math.round((Date.parse(fim) - Date.parse(inicio)) / 86400000) + 1;
  return Number.isFinite(n) && n >= 1 ? n : null;
}

/** O dia seguinte de uma data ISO (AAAA-MM-DD), sem passar por fuso. */
function diaSeguinte(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function maisDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Quando conferir de novo no INSS (LUIZ, 14/12/2026): 120 dias do início, o prazo
 * em que o benefício sem data fixada cessa. Se esse dia já passou, daqui a 30.
 */
function sugestaoDeRevisao(inicio: string): string {
  const pelaLei = inicio ? maisDias(inicio, DIAS_PARA_REVER_INSS) : "";
  return pelaLei > hoje() ? pelaLei : maisDias(hoje(), 30);
}

/**
 * Abonar parte dos dias (LUIZ, 26/11/2026): o trecho abonado fica no começo ou
 * no fim do período e deixa pelo menos um dia de ausência no lançamento. As
 * mesmas regras de `absenteismo_confirmar_e_separar`, conferidas aqui para o
 * erro aparecer antes do envio. Devolve o que sobra para o motivo.
 */
function conferirAbono(
  inicio: string, fim: string, abIni: string, abFim: string, primeiroDia: PrimeiroDia,
  trat: Tratamento, nomeDoMotivo: string,
): { erro: string } | { restoIni: string; restoFim: string; dias: number } {
  const w = PALAVRAS[trat];
  if (!abIni || !abFim) return { erro: `Informe o primeiro e o último dia ${w.part}.` };
  if (abFim < abIni) return { erro: `O último dia ${w.part} não pode ser antes do primeiro.` };
  if (abIni < inicio || abFim > fim) return { erro: `Os dias ${w.parts} precisam estar dentro do período (${intervalo([inicio, fim])}).` };
  if (abIni === inicio && abFim === fim) return { erro: `Para ${w.inf} o período inteiro, escolha o motivo ${nomeDoMotivo}.` };
  if (abIni !== inicio && abFim !== fim) return { erro: `Os dias ${w.parts} precisam ser os do começo ou os do fim do período.` };
  if (abIni === inicio && primeiroDia !== "integral") {
    return { erro: `Com o primeiro dia trabalhado, os dias ${w.parts} precisam ser os do fim do período.` };
  }
  const restoIni = abIni === inicio ? diaSeguinte(abFim) : inicio;
  const restoFim = abFim === fim ? diaAnterior(abIni) : fim;
  if (primeiroDia === "trabalhou" && restoFim <= restoIni) {
    return { erro: `Com o primeiro dia trabalhado, sobraria só ele no lançamento. Deixe pelo menos um dia de ausência fora do ${w.subst}.` };
  }
  return { restoIni, restoFim, dias: diasDoPeriodo(abIni, abFim) ?? 0 };
}

/**
 * A conta do horário digitado, logo abaixo dos campos (LUIZ, 21/11/2026): quanto
 * dá a ausência e, no turno da noite, que o "Até" cai no dia seguinte. Também
 * denuncia na hora quem digitou o horário trabalhado (das 10:00 às 17:00 = 7h).
 */
function ContaDasHoras({ dia, inicio, fim }: { dia: string; inicio: string; fim: string }) {
  const minutos = minutosDeAusencia(inicio, fim);
  if (minutos === null) return null;
  if (minutos === 0) {
    return (
      <p style={{ fontSize: "0.78rem", margin: 0, color: "var(--mh-danger)" }}>
        Os horários de início e fim da ausência não podem ser iguais.
      </p>
    );
  }
  return (
    <p className="soft" style={{ fontSize: "0.78rem", margin: 0 }}>
      Ausência de <strong>{rotuloDeHoras(minutos)}</strong>
      {terminaNoDiaSeguinte(inicio, fim) && (
        <>, terminando às {fim.slice(0, 5)} {dia ? `de ${diaMes(diaSeguinte(dia))}` : "do dia seguinte"}</>
      )}.
    </p>
  );
}

/** O dia anterior de uma data ISO (AAAA-MM-DD), sem passar por fuso. */
function diaAnterior(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "09/11" de uma data ISO. */
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * Os dias sem comparecer acumulados pelo "Continua ausente" (LUIZ, 17/11/2026),
 * quando passam de um. null = só o dia do lançamento.
 */
function semComparecer(r: Pick<AbsenteismoRow, "occurredOn" | "ausenteAte">): { inicio: string; fim: string; dias: number } | null {
  if (!r.ausenteAte || r.ausenteAte <= r.occurredOn) return null;
  return { inicio: r.occurredOn, fim: r.ausenteAte, dias: diasDoPeriodo(r.occurredOn, r.ausenteAte) ?? 0 };
}

/**
 * Os dias sem comparecer que o documento não cobre: no envio ao DP eles viram
 * falta, num lançamento à parte. Mesma conta da RPC
 * `absenteismo_confirmar_e_separar`. null = o documento não cobre nenhum deles.
 */
function diasForaDoDocumento(
  sem: { inicio: string; fim: string }, inicio: string, fim: string, primeiroDia: PrimeiroDia,
): [string, string][] | null {
  // o primeiro dia trabalhado do documento não cobre ausência
  const cobre = primeiroDia === "trabalhou" ? diaSeguinte(inicio) : inicio;
  if (cobre > fim || cobre > sem.fim || fim < sem.inicio) return null;
  const blocos: [string, string][] = [];
  if (sem.inicio < cobre) blocos.push([sem.inicio, diaAnterior(cobre)]);
  if (sem.fim > fim) blocos.push([diaSeguinte(fim), sem.fim]);
  return blocos;
}

/** "16/11/2026" ou "16/11/2026 a 17/11/2026". */
const intervalo = ([a, b]: [string, string]) => (a === b ? formatDate(a) : `${formatDate(a)} a ${formatDate(b)}`);

/**
 * O primeiro dia que vale de fato: só em período de 2 dias ou mais, e nunca
 * na ausência de horas (que é de um dia só).
 */
function primeiroDiaQueVale(c: Pick<Confirmacao, "emHoras" | "startDate" | "endDate" | "primeiroDia">): PrimeiroDia {
  return !c.emHoras && (diasDoPeriodo(c.startDate, c.endDate) ?? 0) >= 2 ? c.primeiroDia : "integral";
}

/**
 * O resumo do "Enviar ao DP": rótulo e valor em duas colunas, o motivo maior
 * e em negrito, o aviso da falta à parte em amarelo e a trava no fim.
 */
function ResumoDoEnvio({ itens, avisoFalta }: { itens: [string, string, boolean?][]; avisoFalta: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
      <span>Confira antes de enviar:</span>
      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "0.3rem 0.8rem", margin: 0, alignItems: "baseline" }}>
        {itens.map(([rotulo, valor, destaque]) => (
          <div key={rotulo} style={{ display: "contents" }}>
            <dt style={{ fontSize: "0.78rem" }}>{rotulo}</dt>
            <dd style={{
              margin: 0, color: "var(--mh-text-1)", minWidth: 0, overflowWrap: "anywhere",
              fontWeight: destaque ? 700 : 500, fontSize: destaque ? "0.98rem" : "0.86rem",
            }}>
              {valor}
            </dd>
          </div>
        ))}
      </dl>
      {avisoFalta && (
        <p style={{ fontSize: "0.82rem", margin: 0, color: "var(--mh-text-1)", background: "var(--mh-warning-soft)", padding: "0.5rem 0.65rem", borderRadius: 8, borderLeft: "3px solid var(--mh-warning)" }}>
          {avisoFalta}
        </p>
      )}
      <span>Depois de enviado, o lançamento fica congelado até o DP decidir. Para corrigir algo, será preciso pedir a reprovação.</span>
    </div>
  );
}

/** O dia de HOJE do navegador. No servidor, em UTC, viraria amanhã às 21h. */
const hoje = () => {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mes}-${dia}`;
};

/**
 * A tela do processo de absenteísmo.
 *
 * Três abas sobre a mesma lista: "Em aberto" é o que foi lançado e ainda não tem
 * motivo confirmado (e o reprovado, que volta para correção); "Aguardando o DP" é
 * a fila de quem decide; "Histórico" é o que já foi encerrado (aprovado ou cancelado).
 *
 * O bloco de atestado (CID, médico, local) só aparece quando o TIPO exige, e o
 * dado é buscado sob demanda pela RPC, nunca junto da lista.
 */
export function AbsenteismosManager({
  rows, pessoas, equipe, tipos, unidades, kindsComRedutor, meuId, podeDecidir, veEmpresa, podeCancelarAprovado, podeImportarHistorico,
  cruzamentos, abonos, historicoPonto = null, abaInicial, abaAusentes, abaEntrevistas, lancamentoInicial,
}: {
  rows: AbsenteismoRow[];
  /** os da fila do DP que não podem ser aprovados, porque cruzam com outro registro */
  cruzamentos: Record<string, Cruzamento>;
  pessoas: Pessoa[];
  /** quem está abaixo de mim na hierarquia, inclusive desligados: decide o Efetivar da gestão acima */
  equipe: string[];
  tipos: Tipo[];
  /** para o filtro do relatório do DP */
  unidades: { id: string; name: string }[];
  /**
   * Comportamentos que já têm faixa de redutor ativa em Remuneração variável.
   * A tela usa para dizer ao gestor o efeito real do tipo escolhido, em vez de
   * deixá-lo adivinhar.
   */
  kindsComRedutor: Enums<"absence_kind">[];
  meuId: string;
  podeDecidir: boolean;
  /**
   * Vê o que o DP vê (a fila do DP e o Relatório completo): o próprio DP e a
   * Área de Gente, que só lê (LUIZ, 19/11/2026). Agir continua em `podeDecidir`.
   */
  veEmpresa: boolean;
  podeCancelarAprovado: boolean;
  /** importação do histórico: só o proprietário (LUIZ, 16/11/2026) */
  podeImportarHistorico: boolean;
  /**
   * Faltas abonadas para lançar no ponto (LUIZ, 24/11/2026). Nulo para quem não
   * vê a fila do DP: a aba nem aparece.
   */
  abonos: LinhaAbono[] | null;
  /** cada marca no ponto, por lançamento; nulo para quem não vê a aba */
  historicoPonto?: Record<string, EventoPonto[]> | null;
  /** Entrevista de absenteísmo (LUIZ, 09/12/2026): a aba pronta, montada pela página */
  abaEntrevistas?: { label: string; content: React.ReactNode };
  /** a aba aberta ao chegar (o aviso do ponto leva a "abonos") */
  abaInicial?: string;
  /** Ausentes agora (LUIZ, 07/12/2026): quem está fora numa data, a empresa toda */
  abaAusentes?: React.ReactNode;
  /** o lançamento que o link do e-mail pede para abrir */
  lancamentoInicial?: string;
}) {
  const [novo, setNovo] = useState<
    {
      userId: string; occurredOn: string; reasonNote: string; emHoras: boolean; horaInicio: string; horaFim: string;
      /**
       * "Já sei o motivo e já recebi o documento" (LUIZ, 11/11/2026): a janela já
       * é o formulário do Efetivar, e o lançamento só nasce no envio ao DP
       */
      comMotivo: boolean;
    } | null
  >(null);
  const [confirmando, setConfirmando] = useState<AbsenteismoRow | null>(null);
  // o lançamento do "Já sei o motivo" que foi gravado mas não chegou ao DP (o
  // envio falhou no meio): ao fechar a janela, sai o aviso de abertura
  const [semComunicado, setSemComunicado] = useState<string | null>(null);
  // o mesmo valor em ref: o fechamento logo depois do envio ainda enxergaria o estado velho
  const semComunicadoRef = useRef<string | null>(null);
  const marcarSemComunicado = (id: string | null) => { semComunicadoRef.current = id; setSemComunicado(id); };
  const [aberto, setAberto] = useState<AbsenteismoRow | null>(
    () => (lancamentoInicial ? rows.find((r) => r.id === lancamentoInicial) ?? null : null),
  );
  // o link do e-mail abre o lançamento uma vez; sem isso, recarregar a página reabriria
  useEffect(() => {
    if (!lancamentoInicial) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("lancamento");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [lancamentoInicial]);
  // cancelar um lançamento em aberto direto da lista (LUIZ, 12/11/2026)
  const [cancelando, setCancelando] = useState<AbsenteismoRow | null>(null);
  // "Continua ausente" (LUIZ, 17/11/2026)
  const [continuando, setContinuando] = useState<AbsenteismoRow | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  // os diálogos do menu Planilhas moram fora dele: fechar o menu os desmontaria
  const [relatorioAberto, setRelatorioAberto] = useState(false);
  const [importarAberto, setImportarAberto] = useState(false);
  const [importarComunicados, setImportarComunicados] = useState(false);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();

  // "Ainda não sei o motivo": o dia que já está em outro lançamento (LUIZ, 01/12/2026)
  const conferenciaDoDia = useConferencia(novo && !novo.comMotivo && novo.userId && novo.occurredOn
    ? { userId: novo.userId, inicio: novo.occurredOn, fim: novo.occurredOn, parcial: novo.emHoras, falta: true }
    : null);

  const tiposAtivos = tipos.filter((t) => t.active);
  const pessoaPorId = useMemo(() => new Map(pessoas.map((p) => [p.id, p])), [pessoas]);

  // "Sem término": quem segue faltando (LUIZ, 17/11/2026) ou afastado sem data
  const [soSemTermino, setSoSemTermino] = useState(false);
  const [aba, setAba] = useState<string | undefined>(abaInicial);
  const quantosSemTermino = rows.filter(semTerminoAberto).length;

  const filtrar = (lista: AbsenteismoRow[]) => {
    const q = normalizar(busca.trim());
    const base = soSemTermino ? lista.filter(semTerminoAberto) : lista;
    if (!q) return base;
    return base.filter((r) =>
      [r.fullName, r.typeName, r.employeeCode, r.departmentName]
        .some((v) => v && normalizar(v).includes(q)));
  };

  // O reprovado volta ao gestor (LUIZ, 17/11/2026): fica em "Em aberto", no topo,
  // porque é trabalho dele corrigir e reenviar. E SÓ lá (LUIZ, 24/11/2026):
  // repetido no Histórico ele aparecia como encerrado sem estar. Ao reenviar vai
  // para a fila do DP; ao cancelar, para o Histórico.
  const emAberto = filtrar([
    ...rows.filter((r) => r.status === "reprovado"),
    ...rows.filter((r) => r.status === "aberto"),
  ]);
  const fila = filtrar(rows.filter((r) => r.status === "pendente"));
  const historico = filtrar(rows.filter((r) => r.status === "aprovado" || r.status === "cancelado"));

  /**
   * Abonos e compensações, na ordem do trabalho: primeiro o cancelado que já tinha ido
   * ao ponto (precisa sair de lá), depois o que falta lançar (o mais antigo
   * antes) e, por último, os já lançados (o mais recente antes).
   */
  const listaAbonos = useMemo(() => {
    const ordem = { retirar: 0, lancar: 1, lancado: 2 } as const;
    const inicio = (a: LinhaAbono) => a.ausenciaInicio ?? a.startDate ?? a.occurredOn;
    return [...(abonos ?? [])].sort((x, y) => {
      const sx = situacaoNoPonto(x), sy = situacaoNoPonto(y);
      if (sx !== sy) return ordem[sx] - ordem[sy];
      if (sx === "lancado") return (y.pontoEm ?? "").localeCompare(x.pontoEm ?? "");
      return inicio(x).localeCompare(inicio(y));
    });
  }, [abonos]);
  const abonosVistos = filtrar(listaAbonos) as LinhaAbono[];
  const abonosPorFazer = listaAbonos.filter((a) => situacaoNoPonto(a) !== "lancado").length;

  const [marcandoPonto, setMarcandoPonto] = useState<string | null>(null);
  const marcarPonto = (a: LinhaAbono, lancado: boolean) => {
    setMarcandoPonto(a.id);
    iniciar(async () => {
      const r = await marcarAbonoNoPonto(a.id, lancado);
      setMarcandoPonto(null);
      if (r.error) { toast.error(r.error); return; }
      toast.success(
        lancado ? "Marcado como lançado no ponto."
          : a.status === "aprovado" ? "Marca desfeita: voltou para lançar."
          : "Pronto: saiu da lista.",
      );
      router.refresh();
    });
  };

  /** "Ainda não sei o motivo": grava e comunica na hora; o resto vem pelo Efetivar. */
  const lancar = () => {
    if (!novo) return;
    setErro("");
    const n = novo;
    // absenteísmo é o que já aconteceu (LUIZ, 03/12/2026); o banco confere de novo
    if (n.occurredOn > hoje()) { setErro("O dia da ausência não pode ser depois de hoje."); return; }
    iniciar(async () => {
      // o que vai ao servidor é só o que ele grava, e as horas só quando a
      // ausência é de horas: a marcação é estado de tela, não dado do lançamento
      const r = await lancarNaoComparecimento({
        userId: n.userId,
        occurredOn: n.occurredOn,
        reasonNote: n.reasonNote,
        horaInicio: n.emHoras ? n.horaInicio : "",
        horaFim: n.emHoras ? n.horaFim : "",
        parcial: n.emHoras,
      });
      if (r.error) { setErro(r.error); return; }
      setNovo(null);
      if (r.warning) setErro(r.warning);
    });
  };

  /**
   * Fecha o "Lançar ausência". Se o caminho com o motivo gravou o lançamento e o
   * envio ao DP falhou depois, ele fica em aberto como qualquer outro, e o DP
   * precisa saber: sai o aviso de abertura (uma vez só).
   */
  const fecharNovo = () => {
    setNovo(null);
    setErro("");
    const id = semComunicadoRef.current;
    if (!id) return;
    marcarSemComunicado(null);
    void comunicarAberturaPendente(id).then((r) => {
      if (r.error || r.warning) setErro(r.error ?? r.warning ?? "");
      else if (r.message) toast.success(r.message);
      router.refresh();
    });
  };

  const fecharEfetivar = () => { setConfirmando(null); setErro(""); };

  // o registro do Efetivar acompanha a lista: o anexo enviado aparece na hora
  const linhaConfirmando = confirmando ? rows.find((r) => r.id === confirmando.id) ?? confirmando : null;

  const abrirDocumento = async (path: string) => {
    const url = await getDocumentoAbsenteismoUrl(path);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };

  // O link já volta como download, com o nome no cabeçalho da resposta: a
  // página não sai do lugar e funciona igual no celular (LUIZ, 17/11/2026).
  const baixarDocumento = async (path: string, nome: string) => {
    const url = await getDocumentoAbsenteismoUrl(path, nome);
    if (!url) { toast.error("Não foi possível baixar o documento."); return; }
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const podeMexer = (r: AbsenteismoRow) =>
    (r.status === "aberto" || r.status === "reprovado")
    && (r.createdBy === meuId || podeDecidir);
  const abaixoDeMim = useMemo(() => new Set(equipe), [equipe]);
  /**
   * Efetivar e Continua ausente valem também para a gestão acima de quem lançou
   * (LUIZ, 23/11/2026): a gerente conclui o que a coordenadora dela abriu. O
   * colaborador precisa estar na mesma cadeia, que é o que a RLS,
   * `absenteismo_confirmar` e `absenteismo_continua_ausente` exigem. Cancelar segue
   * só com quem lançou e o DP.
   */
  const podeEfetivar = (r: AbsenteismoRow) =>
    podeMexer(r)
    || ((r.status === "aberto" || r.status === "reprovado") && abaixoDeMim.has(r.createdBy) && abaixoDeMim.has(r.userId));
  // Reenviar o comunicado é agir: quem lançou, o gestor da pessoa e o DP. A Área
  // de Gente só lê (LUIZ, 19/11/2026); a action confere de novo
  const podeReenviar = (r: AbsenteismoRow) =>
    podeDecidir || r.createdBy === meuId || pessoaPorId.has(r.userId);

  /** "09:00 às 11:00" (ou "... do dia seguinte"), vazio quando a ausência é do dia inteiro. */
  const faixaDeHoras = (inicio: string | null, fim: string | null) => faixaDaAusencia(inicio, fim);

  /**
   * O horário da linha: o da ausência de horas, ou o do primeiro dia parcial
   * (com o dia na frente, porque os dias inteiros começam no seguinte).
   */
  /**
   * Horário inicial e final da ausência de horas (ou do 1º dia parcial), em duas
   * colunas na planilha (LUIZ, 16/11/2026). Parcial ainda sem horário: "A confirmar".
   */
  const horariosDaLinha = (r: AbsenteismoRow): [string, string] => {
    if (!r.partialDay && r.primeiroDia !== "parcial") return ["", ""];
    if (!r.hoursStart) return [r.partialDay ? "A confirmar" : "", ""];
    return [r.hoursStart.slice(0, 5), r.hoursEnd?.slice(0, 5) ?? ""];
  };

  /**
   * Quanto durou: horas quando é ausência parcial, dias quando cobre o período.
   *
   * As duas unidades na mesma coluna porque a pergunta é uma só, e porque
   * "0 dias" para quem saiu seis horas seria pior que não dizer nada. Horas têm
   * precedência: existindo horário, o período é sempre o mesmo dia.
   */
  const duracao = (r: AbsenteismoRow): string => {
    if (r.partialDay) {
      if (!r.hoursStart || !r.hoursEnd) return "Parcial";
      // o "até" menor que o "das" é do dia seguinte (turno da noite)
      const minutos = minutosDeAusencia(r.hoursStart, r.hoursEnd);
      return minutos ? rotuloDeHoras(minutos) : "";
    }
    // sem término: os dias contados até hoje
    if (r.startDate && r.endDate === SEM_RETORNO) {
      const d = diasDoPeriodo(r.ausenciaInicio ?? r.startDate, hoje());
      return d === null ? "" : `${d} dia${d === 1 ? "" : "s"} até hoje`;
    }
    if (r.startDate && r.endDate) {
      // os dias que valem: o primeiro dia trabalhado (todo ou parte) não conta
      const d = diasDoPeriodo(r.ausenciaInicio ?? r.startDate, r.endDate);
      return d === null ? "" : `${d} dia${d === 1 ? "" : "s"}`;
    }
    // em aberto, sem período ainda: os dias acumulados pelo "Continua ausente"
    const sem = r.status === "aberto" ? semComparecer(r) : null;
    if (sem) return `${sem.dias} dias`;
    return "";
  };

  /** o complemento da duração que antes ia numa segunda linha: agora na mesma, cortado se preciso */
  const detalheDaDuracao = (r: AbsenteismoRow): string => {
    if (r.partialDay) return r.hoursStart ? faixaDeHoras(r.hoursStart, r.hoursEnd) : "horário a confirmar";
    if (r.primeiroDia === "trabalhou" && r.startDate) return `trabalhou em ${diaMes(r.startDate)}`;
    if (r.primeiroDia === "parcial" && r.startDate) {
      return r.hoursStart ? `+ ${faixaDeHoras(r.hoursStart, r.hoursEnd)} em ${diaMes(r.startDate)}` : `+ horas em ${diaMes(r.startDate)}`;
    }
    if (!r.startDate && r.status === "aberto" && semComparecer(r)) return "sem comparecer";
    return "";
  };

  /** texto que pode passar da coluna: cortado com reticências, completo na dica */
  const corta = (texto: string | null | undefined, largura: number) =>
    texto
      ? <span className="cell-trunc" style={{ maxWidth: largura }} title={texto}>{texto}</span>
      : <span className="soft">–</span>;

  // Uma linha por lançamento (LUIZ, 17/11/2026): nada quebra; a matrícula tem
  // coluna própria, antes do nome, e o que não cabe vira reticências com o
  // dado completo na dica.
  // quais botões de ação esta linha mostra; a tabela reserva a vaga de cada um
  const acoesDa = (r: AbsenteismoRow) => {
    const efetivar = podeEfetivar(r);
    const reprovado = r.status === "reprovado";
    return {
      efetivar,
      continua: r.status === "aberto" && efetivar && !r.partialDay,
      cancelar: r.status === "aberto" && podeMexer(r),
      // por que o botão está apagado, na dica (LUIZ, 27/11/2026)
      porque: {
        efetivar: "Só quem lançou, a gestão acima de quem lançou e o DP efetivam este lançamento.",
        continua: reprovado
          ? "Reprovado pelo DP: corrija e envie de novo pelo Efetivar."
          : r.partialDay
            ? "Ausência de parte do dia: vale para um dia só."
            : "Só quem lançou, a gestão acima de quem lançou e o DP registram que continua ausente.",
        cancelar: reprovado
          ? "Reprovado pelo DP: corrija e envie de novo pelo Efetivar. Para desistir do lançamento, abra pelo Ver."
          : "Só quem lançou e o DP cancelam este lançamento.",
      },
    };
  };

  const linha = (r: AbsenteismoRow, comAutor: boolean, vagas: Vagas) => {
    const dur = duracao(r);
    const acoes = acoesDa(r);
    const det = dur ? detalheDaDuracao(r) : "";
    const autor = r.importado
      ? { texto: "Importação", dica: r.createdByName ? `Importado por ${r.createdByName}` : "Importação" }
      : r.comunicadoImportado
        ? {
            texto: "Importação",
            dica: [r.importadoPorName && `Importado por ${r.importadoPorName}`, r.createdByName && `com ${r.createdByName}`]
              .filter(Boolean).join(", ") || "Importação",
          }
        : r.createdByName ? { texto: shortName(r.createdByName), dica: r.createdByName } : null;
    return (
      <tr key={r.id}>
        {/* As ações na frente (LUIZ, 17/11/2026): no fim da linha elas sumiam
            atrás da rolagem lateral em tela menor. Ordem dele: Efetivar,
            Continua ausente, Cancelar, Ver. Botões compactos (btn-xs), todos na
            mesma altura, e "Continua ausente" em duas linhas para ocupar menos
            largura (LUIZ, 17/11/2026). */}
        {/* centralizada como o cabeçalho: no Histórico, só o Ver fica no meio.
            Botão que não vale para a linha aparece apagado, sem clique e com o
            motivo na dica, para os outros não mudarem de lugar (LUIZ, 18/11 e
            27/11/2026: invisível, o buraco na linha do reprovado ficava feio) */}
        <td style={{ textAlign: "center" }}>
          <span style={{ display: "inline-flex", gap: "0.25rem", alignItems: "center" }}>
            {/* Botão com NOME, não ícone: efetivar é o passo central do fluxo, e
                escondê-lo num lápis fez parecer que o comunicado ia direto ao DP. */}
            {vagas.efetivar && (
              <Vaga mostra={acoes.efetivar} motivo={acoes.porque.efetivar}>
              <button
                type="button" className="btn btn-primary btn-xs" style={{ height: ALTURA_ACAO }}
                onClick={() => { setErro(""); setConfirmando(r); }}
              >
                <Pencil size={12} /> Efetivar
              </button>
              </Vaga>
            )}
            {/* segue sem aparecer e sem notícia: mais um dia no MESMO lançamento,
                com aviso aos destinatários (LUIZ, 17/11/2026). A ausência
                parcial é de um dia só. Com o nome (o LUIZ pediu de volta). */}
            {vagas.continua && (
              <Vaga mostra={acoes.continua} motivo={acoes.porque.continua}>
              <button
                // mais folga dos lados que o btn-xs (LUIZ, 17/11/2026: ficou espremido)
                type="button" className="btn btn-ghost btn-xs"
                style={{ height: ALTURA_ACAO, paddingInline: "0.7rem", gap: "0.4rem" }}
                title="Continua ausente: o colaborador segue sem comparecer e sem informar o motivo"
                onClick={() => { setErro(""); setContinuando(r); }}
              >
                <CalendarPlus size={12} />
                <span style={{ lineHeight: 1.15, textAlign: "left" }}>Continua<br />ausente</span>
              </button>
              </Vaga>
            )}
            {/* a ausência não se confirmou (a pessoa chegou depois das primeiras
                horas): cancela e pede ao DP para desconsiderar o comunicado */}
            {vagas.cancelar && (
              <Vaga mostra={acoes.cancelar} motivo={acoes.porque.cancelar}>
              <button
                type="button" className="icon-btn"
                title="Cancelar: a ausência não se confirmou (o colaborador chegou depois, por exemplo)"
                aria-label="Cancelar lançamento"
                style={{ color: "var(--mh-danger)", width: ALTURA_ACAO, height: ALTURA_ACAO }}
                onClick={() => { setErro(""); setCancelando(r); }}
              >
                <Ban size={13} />
              </button>
              </Vaga>
            )}
            <button
              type="button" className="icon-btn" title="Ver"
              style={{ width: ALTURA_ACAO, height: ALTURA_ACAO }}
              onClick={() => setAberto(r)}
            >
              <FileText size={13} />
            </button>
          </span>
        </td>
        <td className="tabular muted">{r.employeeCode ?? <span className="soft">–</span>}</td>
        {/* o nome reduzido (LUIZ, 12/11/2026); o completo na dica, na planilha e no relatório */}
        <td>
          <span className="cell-trunc" style={{ maxWidth: 150, fontWeight: 600 }} title={r.fullName ?? undefined}>
            {r.fullName ? shortName(r.fullName) : "Sem nome"}
          </span>
        </td>
        <td className="muted">{corta(r.departmentName, 100)}</td>
        <td className="muted">{corta(r.positionName, 120)}</td>
        {/* Só o motivo (LUIZ, 16/11/2026): o comportamento fica na ficha e na planilha. */}
        <td>
          {/* a coluna já se chama Motivo: não repete a palavra (LUIZ, 17/11/2026) */}
          {r.typeName ? corta(r.typeName, 120) : <span className="soft">Não confirmado</span>}
        </td>
        {/* Sem efetivação ainda não há período: o dia do lançamento entra aqui,
            apagado, para a linha não perder a única data que possui. */}
        <td>
          {r.startDate
            ? formatDate(r.startDate)
            : <span className="soft" title="Dia do lançamento. O período é definido na efetivação.">{formatDate(r.occurredOn)}</span>}
        </td>
        <td>
          {r.endDate === SEM_RETORNO
            ? <span title={dicaSemTermino(r)}>Sem término</span>
            : r.endDate
            ? formatDate(r.endDate)
            : r.status === "aberto" && r.ausenteAte && r.ausenteAte > r.occurredOn
              ? <span className="soft" title="Último dia registrado sem comparecer. O período é definido na efetivação.">{formatDate(r.ausenteAte)}</span>
              : <span className="soft">–</span>}
        </td>
        <td>
          {dur ? (
            <span className="cell-trunc" style={{ maxWidth: 130 }} title={det ? `${dur}, ${det}` : dur}>
              {dur}{det && <span className="soft"> · {det}</span>}
            </span>
          ) : <span className="soft">–</span>}
        </td>
        {comAutor && (
          <td className={r.importado || r.comunicadoImportado ? "muted" : undefined}>
            {autor
              ? <span className="cell-trunc" style={{ maxWidth: 125 }} title={autor.dica}>{autor.texto}</span>
              : <span className="soft">–</span>}
          </td>
        )}
        <td>
          {/* o porquê da reprovação à vista, na mesma linha do selo */}
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", maxWidth: 300 }}>
            {/* um selo por linha: o que impede a aprovação toma o lugar do Aguardando */}
            {r.status === "pendente" && cruzamentos[r.id] ? (
              <span title={[cruzamentos[r.id].cruza, cruzamentos[r.id].orientacaoDp].filter(Boolean).join(" ")}>
                <Badge tone="red">{rotuloDoCruzamento(cruzamentos[r.id])}</Badge>
              </span>
            ) : (
              <Badge tone={ABSENTEISMO_STATUS_TONE[r.status]}>{ABSENTEISMO_STATUS[r.status]}</Badge>
            )}
            {r.status === "reprovado" && r.decisionNote && (
              <span className="cell-trunc soft" style={{ maxWidth: 100 }} title={`DP: ${r.decisionNote}`}>
                DP: {r.decisionNote}
              </span>
            )}
          </span>
        </td>
        <td style={{ textAlign: "center" }}>
          {r.docPath && (
            <button
              type="button" className="icon-btn"
              title={`Abrir ${r.docFilename ?? "documento"}`} aria-label={`Abrir ${r.docFilename ?? "documento"}`}
              onClick={() => abrirDocumento(r.docPath as string)}
            >
              <Paperclip size={14} />
            </button>
          )}
        </td>
        <td style={{ textAlign: "center" }}>
          {/* Os três estados do comunicado se leem pela cor, sem abrir nada:
              verde saiu, vermelho falhou, apagado não tinha para quem mandar. */}
          {r.emailStatus === "sent" && (
            <span title="Comunicado enviado" style={{ color: "var(--mh-success)", display: "inline-flex" }}>
              <Mail size={14} aria-label="Comunicado enviado" />
            </span>
          )}
          {r.emailStatus === "failed" && (
            <span title="O comunicado não pôde ser enviado" style={{ color: "var(--mh-danger)", display: "inline-flex" }}>
              <Mail size={14} />
            </span>
          )}
          {r.emailStatus === "skipped" && (
            <span title="Nenhum destinatário configurado" className="soft" style={{ display: "inline-flex" }}>
              <Mail size={14} />
            </span>
          )}
        </td>
      </tr>
    );
  };

  const tabela = (lista: AbsenteismoRow[], comAutor: boolean, vazio: string) => {
    // a vaga de um botão só existe se alguma linha da tabela o mostra: no
    // Histórico, onde ninguém efetiva, o Ver não fica empurrado por vagas vazias
    const vagas: Vagas = { efetivar: false, continua: false, cancelar: false };
    for (const r of lista) {
      const a = acoesDa(r);
      vagas.efetivar ||= a.efetivar;
      vagas.continua ||= a.continua;
      vagas.cancelar ||= a.cancelar;
    }
    return lista.length === 0 ? (
      <EmptyState title="Nada por aqui" description={vazio} />
    ) : (
      // a rolagem lateral mora aqui dentro, e não no corpo da página
      <div style={{ overflowX: "auto" }}>
      <table className="table table-linha">
        <thead>
          <tr>
            <th style={{ textAlign: "center" }}>Ações</th>
            <th>Matrícula</th>
            <th>Colaborador</th>
            <th>Setor</th>
            <th>Função</th>
            <th>Motivo</th>
            <th>Início</th>
            <th>Fim</th>
            <th title="Horas quando a ausência é parcial; dias quando cobre o período inteiro">Duração</th>
            {comAutor && <th>Lançado por</th>}
            <th>Situação</th>
            {/* quem já tem documento, sem abrir a ficha (LUIZ, 17/11/2026) */}
            <th style={{ textAlign: "center" }} title="Clipe: o lançamento tem documento anexado. Clique para abrir.">
              Anexo
            </th>
            {/* Escrito, e não o ícone sozinho: o cabeçalho é onde a pessoa
                descobre o que a coluna significa. */}
            <th style={{ textAlign: "center" }} title="Comunicado por e-mail. Verde: enviado. Vermelho: falhou. Apagado: sem destinatário cadastrado.">
              Comunicado
            </th>
          </tr>
        </thead>
        <tbody>{lista.map((r) => linha(r, comAutor, vagas))}</tbody>
      </table>
      </div>
    );
  };

  const tabelaAbonos = (lista: LinhaAbono[]) => lista.length === 0 ? (
    <EmptyState
      title="Nenhum abono ou compensação por aqui"
      description="Quando o DP aprovar um abono ou uma compensação, eles aparecem nesta lista para serem lançados no ponto."
    />
  ) : (
    <div style={{ overflowX: "auto" }}>
      <table className="table table-linha">
        <thead>
          <tr>
            <th style={{ textAlign: "center" }}>Ações</th>
            <th>Matrícula</th>
            <th>Colaborador</th>
            {/* a matrícula repete entre unidades: no ponto, a unidade diz de quem é */}
            <th>Unidade</th>
            <th>Setor</th>
            <th>Motivo</th>
            {/* abono vai ao ponto como abono; compensação, como débito no banco de horas */}
            <th>Tipo</th>
            <th>Início</th>
            <th>Fim</th>
            <th title="Os dias ou as horas a lançar no ponto">Duração</th>
            <th>Aprovado em</th>
            <th>No ponto</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((a) => {
            const sit = situacaoNoPonto(a);
            const dur = duracao(a);
            const ocupado = marcandoPonto === a.id;
            const quemLancou = a.pontoEm
              ? `Lançado no ponto em ${formatDate(a.pontoEm)}${a.pontoPorName ? ` por ${a.pontoPorName}` : ""}`
              : undefined;
            return (
              <tr key={a.id}>
                <td style={{ textAlign: "center" }}>
                  <span style={{ display: "inline-flex", gap: "0.25rem", alignItems: "center" }}>
                    {sit === "lancar" && (
                      <button
                        type="button" className="btn btn-primary btn-xs" style={{ height: ALTURA_ACAO }}
                        disabled={pendente} onClick={() => marcarPonto(a, true)}
                        title={a.tratamento === "compensacao" ? "Já lancei o débito no banco de horas" : "Já lancei este abono no sistema de ponto"}
                      >
                        <Check size={12} /> {ocupado ? "Marcando..." : "Lançado no ponto"}
                      </button>
                    )}
                    {sit === "retirar" && (
                      <button
                        type="button" className="btn btn-danger btn-xs" style={{ height: ALTURA_ACAO }}
                        disabled={pendente} onClick={() => marcarPonto(a, false)}
                        title={a.tratamento === "compensacao" ? "O lançamento foi cancelado: já retirei o débito do banco de horas" : "O lançamento foi cancelado: já retirei o abono do sistema de ponto"}
                      >
                        <Check size={12} /> {ocupado ? "Confirmando..." : "Retirado do ponto"}
                      </button>
                    )}
                    {sit === "lancado" && (
                      <button
                        type="button" className="icon-btn"
                        style={{ width: ALTURA_ACAO, height: ALTURA_ACAO }}
                        disabled={pendente}
                        title="Desfazer: ainda não foi lançado no ponto"
                        aria-label="Desfazer a marca de lançado no ponto"
                        onClick={() => marcarPonto(a, false)}
                      >
                        <Undo2 size={13} />
                      </button>
                    )}
                    <button
                      type="button" className="icon-btn" title="Ver"
                      style={{ width: ALTURA_ACAO, height: ALTURA_ACAO }}
                      onClick={() => setAberto(a)}
                    >
                      <FileText size={13} />
                    </button>
                  </span>
                </td>
                <td className="tabular muted">{a.employeeCode ?? <span className="soft">–</span>}</td>
                <td>
                  <span className="cell-trunc" style={{ maxWidth: 150, fontWeight: 600 }} title={a.fullName ?? undefined}>
                    {a.fullName ? shortName(a.fullName) : "Sem nome"}
                  </span>
                </td>
                <td className="muted">{corta(a.unitName, 110)}</td>
                <td className="muted">{corta(a.departmentName, 100)}</td>
                <td>{a.typeName ? corta(a.typeName, 120) : <span className="soft">–</span>}</td>
                <td><Badge variant="quiet">{a.tratamento === "compensacao" ? "Compensação" : "Abono"}</Badge></td>
                <td>{formatDate(a.startDate ?? a.occurredOn)}</td>
                <td>
                  {a.endDate === SEM_RETORNO
                    ? <span title={dicaSemTermino(a)}>Sem término</span>
                    : a.endDate ? formatDate(a.endDate) : <span className="soft">–</span>}
                </td>
                <td>{dur || <span className="soft">–</span>}</td>
                <td className="muted">
                  {a.decidedAt
                    ? <span title={a.decidedByName ? `Aprovado por ${a.decidedByName}` : undefined}>{formatDate(a.decidedAt)}</span>
                    : <span className="soft">–</span>}
                </td>
                <td>
                  {/* uma pílula só, e só quando pede ação; o lançado vira texto */}
                  {sit === "lancar" && <Badge tone="amber">Falta lançar</Badge>}
                  {sit === "retirar" && (
                    <span title={quemLancou ? `${quemLancou}, e o lançamento foi cancelado depois` : undefined}>
                      <Badge tone="red">Cancelado: retirar do ponto</Badge>
                    </span>
                  )}
                  {sit === "lancado" && (
                    <span className="cell-trunc muted" style={{ maxWidth: 190 }} title={quemLancou}>
                      Lançado em {formatDate(a.pontoEm)}{a.pontoPorName ? ` · ${shortName(a.pontoPorName)}` : ""}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const abas: Tab[] = [
    {
      id: "abertos", label: `Em aberto (${emAberto.length})`,
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
            Comunicados registrados, ainda sem definição. Nada daqui foi ao DP nem conta como
            ausência: quando a situação estiver confirmada (atestado em mãos, falta assumida),
            use <strong>Efetivar</strong> para informar o motivo, o período real e os documentos.
            Os lançamentos reprovados pelo DP voltam para cá, no topo, e ficam aqui até serem
            corrigidos: use o <strong>Efetivar</strong> e envie de novo.
          </p>
          {tabela(emAberto, true, "Nenhuma ausência em aberto. Quando alguém faltar ou sair por algumas horas, lance por aqui.")}
        </div>
      ),
    },
  ];
  // Para todos (LUIZ, 25/11/2026): o gestor acompanha o que a equipe dele tem
  // com o DP; antes o lançamento sumia da tela dele entre o envio e a decisão.
  // A RLS entrega a cada um só a própria cadeia, e decidir segue só com o DP
  // (a ficha confere `podeDecidir`).
  abas.push({
    id: "fila", label: `Aguardando o DP (${fila.length})`,
    content: podeDecidir || veEmpresa
      ? tabela(fila, true, "Nenhum lançamento aguardando decisão.")
      : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
            Lançamentos da sua equipe enviados ao DP, aguardando a decisão. Nada aqui pode ser
            alterado: para corrigir algum, peça ao DP para reprovar, e ele volta para <strong>Em aberto</strong>.
          </p>
          {tabela(fila, true, "Nenhum lançamento da sua equipe aguardando o DP.")}
        </div>
      ),
  });
  abas.push({
    id: "historico", label: `Histórico (${historico.length})`,
    content: tabela(historico, true, "Nenhum lançamento decidido ainda."),
  });
  if (abaEntrevistas) {
    abas.push({ id: "entrevistas", label: abaEntrevistas.label, content: abaEntrevistas.content });
  }
  if (abaAusentes) {
    abas.push({ id: "ausentes", label: "Ausentes agora", content: abaAusentes });
  }
  if (abonos) {
    abas.push({
      // o número é o que ainda pede alguém agir, não o total da lista
      // "Abonos e compensações" (LUIZ, 27/11/2026); antes, "Abonos no ponto"
      id: "abonos", label: `Abonos e compensações (${abonosPorFazer})`,
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
            Abonos e compensações aprovados pelo DP. Lance no sistema de ponto, o <strong>abono</strong> como
            abono e a <strong>compensação</strong> como débito no banco de horas, e marque aqui em{" "}
            <strong>Lançado no ponto</strong>. Se um já lançado for cancelado depois, ele volta para o topo:
            retire do ponto e confirme em <strong>Retirado do ponto</strong>.
          </p>
          {tabelaAbonos(abonosVistos)}
        </div>
      ),
    });
  }

  const pessoaEscolhida = novo?.userId ? pessoaPorId.get(novo.userId) ?? null : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <input
          className="input" placeholder="Buscar por colaborador, motivo ou setor…"
          value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 340 }}
        />
        {(quantosSemTermino > 0 || soSemTermino) && (
          <button
            type="button"
            // vermelho translúcido para chamar atenção (LUIZ, 24/11/2026); ligado, vermelho cheio
            className="btn btn-sm btn-danger"
            style={soSemTermino ? { background: "var(--mh-danger)", borderColor: "var(--mh-danger)", color: "#fff" } : undefined}
            aria-pressed={soSemTermino}
            title="Faltas e afastamentos lançados sem data de término, que seguem"
            onClick={() => {
              const liga = !soSemTermino;
              setSoSemTermino(liga);
              // as aprovadas moram no Histórico
              if (liga) setAba("historico");
            }}
          >
            Sem término ({quantosSemTermino})
          </button>
        )}
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginLeft: "auto", flexWrap: "wrap" }}>
          {(() => {
            /* Sem CID nem médico na planilha: o arquivo sai do sistema e vai
               parar em pasta compartilhada, e-mail e pen drive. */
            const exportar = (
              <ExportButton
                filename="absenteismos.xlsx"
                sheetName="Absenteísmos"
                colunasDeData={["Dia", "Início", "Término"]}
                // mesma sequência do Relatório completo (LUIZ, 16/11/2026), com
                // as colunas que o gestor pode ver
                headers={["Unidade", "Matrícula", "Colaborador", "Setor", "Função", "Dia", "Início", "Término", "Duração", "Horário inicial", "Horário final", "Motivo", "Situação", "Efeito na RV", "Lançado por", "Decidido por", "Observação da decisão"]}
                rows={rows.map((r) => {
                  const [horaIni, horaFim] = horariosDaLinha(r);
                  return [
                    r.unitName ?? "", r.employeeCode ?? "", r.fullName ?? "", r.departmentName ?? "", r.positionName ?? "",
                    r.occurredOn,
                    // em aberto com "Continua ausente": os dias sem comparecer
                    r.startDate ?? (r.status === "aberto" && semComparecer(r) ? r.occurredOn : ""),
                    r.endDate === SEM_RETORNO ? "" : r.endDate ?? (r.status === "aberto" && semComparecer(r) ? r.ausenteAte ?? "" : ""),
                    duracao(r), horaIni, horaFim,
                    r.typeName ?? "", ABSENTEISMO_STATUS[r.status],
                    efeitoNaRv({
                      status: r.status, kind: r.kind, descontaRv: r.discountsRv, abonada: r.waived, horas: r.partialDay,
                    }, kindsComRedutor),
                    r.importado || r.comunicadoImportado ? "Importação" : r.createdByName ?? "",
                    r.decidedByName ?? "", r.decisionNote ?? "",
                  ];
                })}
              />
            );
            // A exportação simples é a do GESTOR, que não vê CPF nem dado de
            // saúde. Quem decide (proprietário, administrador, DP) usa só o
            // Relatório completo, que tem tudo o que a simples tinha (LUIZ,
            // 16/11/2026): as duas lado a lado só confundiam.
            if (!podeDecidir && !veEmpresa) return exportar;
            // Planilhas num menu só (LUIZ, 16/11/2026): botões lado a lado
            // pesavam na barra
            return (
              <Dropdown rotulo="Planilhas" pequeno alinharDireita largura={250}>
                {(fechar) => (
                  <>
                    {(podeDecidir || veEmpresa) && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setRelatorioAberto(true); fechar(); }}>
                        <FileSpreadsheet size={15} /> Relatório completo
                      </button>
                    )}
                    {podeImportarHistorico && (
                      <>
                        <div style={{ borderTop: "1px solid var(--border)", margin: "0.15rem 0" }} />
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setImportarAberto(true); fechar(); }}>
                          <IconImport /> Importar histórico
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setImportarComunicados(true); fechar(); }}>
                          <IconImport /> Importar comunicados
                        </button>
                      </>
                    )}
                  </>
                )}
              </Dropdown>
            );
          })()}
          {/* sem ninguém para quem lançar (a Área de Gente sem equipe), sem o botão */}
          {pessoas.length > 0 && (
            <button
              type="button" className="btn btn-primary btn-sm"
              onClick={() => { setErro(""); setNovo({ userId: "", occurredOn: hoje(), reasonNote: "", emHoras: false, horaInicio: "", horaFim: "", comMotivo: false }); }}
            >
              + Lançar ausência
            </button>
          )}
        </div>
      </div>

      {(podeDecidir || veEmpresa) && (
        <RelatorioAbsenteismoDialog unidades={unidades} aberto={relatorioAberto} onFechar={() => setRelatorioAberto(false)} />
      )}
      {/* montadas só abertas: as duas já zeram o próprio estado ao fechar, e
          assim o código delas só desce quando alguém abre */}
      {podeImportarHistorico && importarAberto && (
        <ImportarHistoricoAbsenteismo aberto onFechar={() => setImportarAberto(false)} />
      )}
      {podeImportarHistorico && importarComunicados && (
        <ImportarComunicadosAbsenteismo aberto onFechar={() => setImportarComunicados(false)} />
      )}

      {erro && !novo && !confirmando && !aberto && (
        <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>
      )}

      <Tabs tabs={abas} active={aba} onActiveChange={setAba} />

      {/* ---------------- lançamento da ausência ---------------- */}
      {novo && (
        <Dialogo titulo="Lançar ausência" onFechar={fecharNovo}>
          {/* dois caminhos num botão só (LUIZ, 11/11/2026) */}
          <div role="group" aria-label="Você já sabe o motivo?" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.5rem" }}>
            {([
              [false, "Ainda não sei o motivo e/ou ainda não recebi o atestado/documento comprobatório", "Comunica agora. O motivo e o documento entram depois, pelo Efetivar."],
              [true, "Já sei o motivo e já recebi o atestado/documento comprobatório", "Lança e envia ao DP de uma vez."],
            ] as [boolean, string, string][]).map(([v, titulo, texto]) => {
              const ativo = novo.comMotivo === v;
              return (
                <button
                  key={titulo} type="button" aria-pressed={ativo}
                  // depois de gravado (envio que falhou no meio), o caminho não troca mais
                  disabled={Boolean(semComunicado) && !ativo}
                  onClick={() => setNovo((n) => (n ? { ...n, comMotivo: v } : n))}
                  style={{
                    textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit", padding: "0.65rem 0.8rem",
                    borderRadius: "var(--mh-radius-lg)", display: "flex", flexDirection: "column", gap: "0.2rem",
                    border: `1px solid ${ativo ? "var(--mh-primary-500)" : "var(--border)"}`,
                    background: ativo ? "var(--mh-primary-soft)" : "var(--surface)",
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: "0.86rem" }}>{titulo}</span>
                  <span className="soft" style={{ fontSize: "0.76rem", lineHeight: 1.35 }}>{texto}</span>
                </button>
              );
            })}
          </div>

          <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
            {novo.comMotivo
              ? "Preencha o motivo, o período e o documento. O lançamento é gravado no envio, e um comunicado só sai para o DP."
              : <>
                  {novo.emHoras
                    ? "Use quando o colaborador trabalhou parte do dia (chegou atrasado ou saiu mais cedo) e o motivo ainda não é conhecido ou o atestado ainda não foi entregue."
                    : "Use quando o colaborador não apareceu e o motivo ainda não é conhecido, ou o atestado ainda não foi entregue."}{" "}
                  O comunicado por e-mail sai na hora, para os endereços definidos em Configurações.
                  Quando o motivo estiver confirmado, volte na aba Em aberto e use Efetivar.
                </>}
          </p>

          <div>
            <label className="label">Colaborador <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            {semComunicado ? (
              // já gravado para esta pessoa (o envio falhou no meio): ela não troca mais
              <div className="input" style={{ background: "var(--surface-2)" }}>{pessoaEscolhida?.name ?? "—"}</div>
            ) : (
              <PeoplePicker
                people={pessoas.map((p) => ({ id: p.id, name: p.name }))}
                selected={novo.userId ? [novo.userId] : []}
                onChange={(ids) => setNovo((n) => (n ? { ...n, userId: ids[0] ?? "" } : n))}
                placeholder="Buscar na sua equipe…"
                single
              />
            )}
          </div>

          {pessoaEscolhida && (
            <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", background: "var(--surface-2)", padding: "0.75rem" }}>
              <p className="soft" style={{ fontSize: "0.72rem", margin: "0 0 0.4rem" }}>
                Do cadastro do colaborador, congelado no lançamento.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.5rem 1rem" }}>
                <Campo rotulo="Matrícula" valor={pessoaEscolhida.matricula} />
                <Campo rotulo="Setor" valor={pessoaEscolhida.setor} />
                <Campo rotulo="Função" valor={pessoaEscolhida.funcao} />
                <Campo rotulo="Gestor imediato" valor={pessoaEscolhida.gestor} />
                <Campo rotulo="Unidade" valor={pessoaEscolhida.unidade} />
              </div>
            </div>
          )}

          {novo.comMotivo ? (
            novo.userId ? (
              <PainelConfirmacao
                key={novo.userId}
                linha={null}
                novoPara={{ userId: novo.userId, nome: pessoaEscolhida?.name }}
                tipos={tiposAtivos}
                kindsComRedutor={kindsComRedutor}
                onErro={setErro}
                erro={erro}
                onAbrirDocumento={abrirDocumento}
                onBaixarDocumento={baixarDocumento}
                onCriado={marcarSemComunicado}
                // enviado ao DP: o comunicado saiu no envio, não há aviso pendente
                onEnviado={() => { marcarSemComunicado(null); setNovo(null); setErro(""); }}
                onFechar={fecharNovo}
              />
            ) : (
              <>
                <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Escolha o colaborador para preencher o motivo e o documento.</p>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={fecharNovo}>Cancelar</button>
                </div>
              </>
            )
          ) : (
            <>
          {/* Dia e horário juntos, porque são a mesma pergunta: QUANDO.
              A marcação usa a mesma frase do Efetivar de propósito: quem lança
              aqui vai reencontrá-la lá, já preenchida, e duas palavras diferentes
              para a mesma coisa fariam parecer que são duas coisas. Aqui o
              horário é opcional (LUIZ, 12/11/2026): o gestor sabe que a pessoa
              trabalhou parte do dia, nem sempre as horas; no Efetivar ele vira
              obrigatório. */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.8rem", alignItems: "end" }}>
            <div>
              <label className="label">Dia <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              <input
                type="date" className="input" value={novo.occurredOn} max={hoje()}
                onChange={(e) => setNovo((n) => (n ? { ...n, occurredOn: e.target.value } : n))}
              />
            </div>
            {novo.emHoras && (
              <>
                <div>
                  <label className="label">Ausente das <span className="soft" style={{ textTransform: "none", fontWeight: 400 }}>(se souber)</span></label>
                  <input
                    type="time" className="input" value={novo.horaInicio}
                    onChange={(e) => setNovo((n) => (n ? { ...n, horaInicio: e.target.value } : n))}
                  />
                </div>
                <div>
                  <label className="label">Até <span className="soft" style={{ textTransform: "none", fontWeight: 400 }}>(se souber)</span></label>
                  <input
                    type="time" className="input" value={novo.horaFim}
                    onChange={(e) => setNovo((n) => (n ? { ...n, horaFim: e.target.value } : n))}
                  />
                </div>
              </>
            )}
          </div>
          {novo.emHoras && <ContaDasHoras dia={novo.occurredOn} inicio={novo.horaInicio} fim={novo.horaFim} />}

          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.82rem", cursor: "pointer" }}>
            <input
              type="checkbox" className="mh-switch" role="switch" checked={novo.emHoras}
              onChange={(e) => {
                const emHoras = e.target.checked;
                setNovo((n) => (n ? { ...n, emHoras, horaInicio: emHoras ? n.horaInicio : "", horaFim: emHoras ? n.horaFim : "" } : n));
              }}
            />
            O colaborador trabalhou parte do dia (chegou atrasado ou saiu mais cedo)
          </label>

          {novo.emHoras && (
            <p className="soft" style={{ fontSize: "0.78rem", margin: 0, background: "var(--surface-2)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
              Informe o horário em que ele <strong>não trabalhou</strong>: é esse período que sai no
              relatório do DP, para o desconto ser feito na folha. Ex.: turno das 08:00 às 17:00 e chegou
              às 10:00, ausente das 08:00 às 10:00. Se passar da meia-noite, o Até é do dia seguinte. Se não
              souber o horário agora, ele entra no Efetivar, onde passa a ser obrigatório. Ausência parcial
              não entra no cálculo da remuneração variável.
            </p>
          )}

          <div>
            <label className="label">O que se sabe até agora</label>
            <textarea
              className="input" rows={3} value={novo.reasonNote}
              placeholder="Ex.: não avisou nada até agora; avisou por mensagem que passaria no médico."
              onChange={(e) => setNovo((n) => (n ? { ...n, reasonNote: e.target.value } : n))}
            />
            {/* escreveu que já tem o atestado: o caminho completo poupa a volta pelo Efetivar */}
            {/\b(atestado|declara[çc][ãa]o)\b/i.test(novo.reasonNote) && (
              <p style={{ fontSize: "0.78rem", margin: "0.4rem 0 0", display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                <span className="soft">Já está com o atestado?</span>
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => setNovo((n) => (n ? { ...n, comMotivo: true } : n))}>
                  Lançar já com o motivo
                </button>
              </p>
            )}
          </div>

          <AvisoDeCruzamento dados={conferenciaDoDia} />

          {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}

          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button" className="btn btn-primary btn-sm" disabled={pendente || Boolean(conferenciaDoDia?.bloqueia)}
              title={conferenciaDoDia?.bloqueia ? "Este dia já está lançado" : undefined} onClick={lancar}
            >
              {pendente ? "Lançando…" : "Lançar e comunicar"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={fecharNovo}>Cancelar</button>
          </div>
            </>
          )}
        </Dialogo>
      )}

      {/* ---------------- efetivação ---------------- */}
      {linhaConfirmando && (
        <Dialogo titulo="Efetivar a ausência" onFechar={fecharEfetivar}>
          <PainelConfirmacao
            key={linhaConfirmando.id}
            linha={linhaConfirmando}
            tipos={tiposAtivos}
            kindsComRedutor={kindsComRedutor}
            onErro={setErro}
            erro={erro}
            onAbrirDocumento={abrirDocumento}
            onBaixarDocumento={baixarDocumento}
            onFechar={fecharEfetivar}
          />
        </Dialogo>
      )}

      {/* ---------------- ficha ---------------- */}
      {aberto && (
        <Dialogo titulo="Absenteísmo" onFechar={() => { setAberto(null); setErro(""); }}>
          <Ficha
            // a linha da lista, para o anexo recém-enviado ao importado aparecer
            linha={rows.find((r) => r.id === aberto.id) ?? aberto}
            kindsComRedutor={kindsComRedutor}
            cruzamento={cruzamentos[aberto.id]}
            podeDecidir={podeDecidir}
            podeCancelarAprovado={podeCancelarAprovado}
            podeCancelarProprio={aberto.createdBy === meuId || podeDecidir}
            podeReenviar={podeReenviar(aberto)}
            erro={erro}
            onErro={setErro}
            onAbrirDocumento={abrirDocumento}
            onBaixarDocumento={baixarDocumento}
            onEfetivar={podeEfetivar(aberto) ? () => { const r = aberto; setAberto(null); setErro(""); setConfirmando(r); } : undefined}
            onFechar={() => { setAberto(null); setErro(""); }}
            historicoPonto={historicoPonto ? historicoPonto[aberto.id] ?? [] : null}
          />
        </Dialogo>
      )}

      {cancelando && <CancelarAberto linha={cancelando} onFechar={() => setCancelando(null)} />}
      {continuando && <ContinuaAusente linha={continuando} onFechar={() => setContinuando(null)} />}
    </div>
  );
}

type Vagas = { efetivar: boolean; continua: boolean; cancelar: boolean };

/**
 * O espaço de um botão de ação. Quando o botão não vale para a linha, ele
 * aparece apagado (LUIZ, 27/11/2026: invisível, deixava um buraco na linha),
 * sem clique e fora do teclado (`inert`), com o motivo na dica. A dica fica no
 * invólucro: o conteúdo `inert` não recebe o mouse, e o ponteiro cai nele.
 */
function Vaga({ mostra, motivo, children }: { mostra: boolean; motivo: string; children: React.ReactNode }) {
  if (mostra) return <>{children}</>;
  return (
    <span title={motivo} aria-disabled style={{ display: "inline-flex", cursor: "not-allowed" }}>
      <span inert style={{ display: "inline-flex", opacity: 0.35, filter: "grayscale(1)" }}>{children}</span>
    </span>
  );
}

/**
 * "Continua ausente" (LUIZ, 17/11/2026): o colaborador do lançamento em aberto
 * segue sem aparecer e sem dar notícia. O dia entra no MESMO lançamento (um
 * segundo "não comparecimento" virava outra ausência, com outro Efetivar) e os
 * destinatários do comunicado recebem o aviso do novo dia.
 */
function ContinuaAusente({ linha, onFechar }: { linha: AbsenteismoRow; onFechar: () => void }) {
  const ultimo = linha.ausenteAte && linha.ausenteAte > linha.occurredOn ? linha.ausenteAte : linha.occurredOn;
  const minimo = diaSeguinte(ultimo);
  const maximo = hoje();
  const emDia = minimo > maximo;
  const [ate, setAte] = useState(emDia ? "" : maximo);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const dias = ate ? diasDoPeriodo(linha.occurredOn, ate) : null;

  const registrar = () => {
    if (!ate) { setErro("Informe até que dia o colaborador segue sem comparecer."); return; }
    setErro("");
    iniciar(async () => {
      const r = await continuaAusente(linha.id, ate);
      if (r.error) { setErro(r.error); return; }
      if (r.warning) toast.warning(r.warning);
      else toast.success(r.message ?? "Registrado.");
      onFechar();
    });
  };

  return (
    <DetailModal
      open onClose={onFechar} width="sm" title="Continua ausente"
      footer={
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={pendente || emDia} onClick={registrar}>
            <CalendarPlus size={14} /> {pendente ? "Registrando…" : "Registrar e avisar"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={onFechar}>Voltar</button>
        </div>
      }
    >
      <p style={{ margin: 0, fontSize: "0.88rem" }}>
        <strong title={linha.fullName ?? undefined}>{shortName(linha.fullName)}</strong>, sem comparecer desde{" "}
        {formatDate(linha.occurredOn)}
        {ultimo !== linha.occurredOn ? `, registrado até ${formatDate(ultimo)}` : ""}.
      </p>
      {emDia ? (
        <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>
          A ausência já está registrada até hoje. Amanhã, se o colaborador continuar sem comparecer, registre de novo.
        </p>
      ) : (
        <>
          <div style={{ maxWidth: 220 }}>
            <label className="label">Sem comparecer até <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <input
              type="date" className="input" value={ate} min={minimo} max={maximo}
              onChange={(e) => setAte(e.target.value)}
            />
          </div>
          {dias !== null && dias > 1 && (
            <p style={{ margin: 0, fontSize: "0.84rem" }}>
              Fica <strong>{formatDate(linha.occurredOn)} a {formatDate(ate)} ({dias} dias)</strong> no mesmo
              lançamento. No Efetivar, o período já vem com esses dias.
            </p>
          )}
          <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>
            Use quando o colaborador não compareceu em nenhum dia desde {formatDate(linha.occurredOn)}. Se ele
            veio em algum dia no meio, efetive este lançamento até o último dia de ausência e lance a nova
            ausência à parte. Os destinatários do comunicado recebem um e-mail avisando que ele continua ausente.
          </p>
        </>
      )}
      {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}
    </DetailModal>
  );
}

/**
 * Cancelar um lançamento em aberto (LUIZ, 12/11/2026): o colaborador não veio
 * nas primeiras horas, o gestor comunicou, e depois ele chegou. O lançamento
 * fica como cancelado e, se o comunicado tinha saído, os mesmos destinatários
 * recebem o pedido para desconsiderá-lo.
 */
function CancelarAberto({ linha, onFechar }: { linha: AbsenteismoRow; onFechar: () => void }) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const comunicou = linha.emailStatus === "sent";

  const cancelar = () => {
    if (!motivo.trim()) { setErro("Informe o motivo do cancelamento."); return; }
    setErro("");
    const fd = new FormData();
    fd.set("id", linha.id);
    fd.set("nota", motivo);
    iniciar(async () => {
      const r = await cancelarAbsenteismo(fd);
      if (r.error) { setErro(r.error); return; }
      if (r.warning) toast.warning(r.warning);
      else toast.success(r.message ?? "Lançamento cancelado.");
      onFechar();
    });
  };

  return (
    <DetailModal
      open onClose={onFechar} width="sm" title="Cancelar o lançamento"
      footer={
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button type="button" className="btn btn-danger btn-sm" disabled={pendente} onClick={cancelar}>
            <Ban size={14} /> {pendente ? "Cancelando…" : "Cancelar o lançamento"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={onFechar}>Voltar</button>
        </div>
      }
    >
      <p style={{ margin: 0, fontSize: "0.88rem" }}>
        <strong title={linha.fullName ?? undefined}>{shortName(linha.fullName)}</strong>, ausência comunicada
        em {formatDate(linha.occurredOn)}.
      </p>
      <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>
        Use quando a ausência não se confirmou, por exemplo quando o colaborador chegou depois das
        primeiras horas. O lançamento fica registrado como cancelado.
        {comunicou
          ? " Quem recebeu o comunicado recebe um e-mail pedindo para desconsiderá-lo."
          : " Nenhum comunicado tinha saído, então nenhum e-mail é enviado."}
      </p>
      <div>
        <label className="label">Motivo do cancelamento <span style={{ color: "var(--mh-danger)" }}>*</span></label>
        <textarea
          className="input" rows={2} value={motivo} autoFocus
          placeholder="O colaborador chegou às 10h; não houve ausência."
          onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
      {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}
    </DetailModal>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  // delega para a primitiva da ficha (DESIGN.md): rótulo uppercase fraco,
  // valor no tom pleno, vazio = travessão
  return <Field label={rotulo}>{valor}</Field>;
}

/** Fecha por X ou pelo botão, nunca por clique no fundo. */
function Dialogo({ titulo, children, onFechar }: { titulo: string; children: React.ReactNode; onFechar: () => void }) {
  return (
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)",
        backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "4vh 1rem", zIndex: 50, overflowY: "auto",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 760, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>{titulo}</h2>
          <button type="button" onClick={onFechar} className="muted" aria-label="Fechar"
            style={{ background: "none", border: "none", cursor: "pointer", lineHeight: 1, display: "flex" }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Busca na tabela CID-10 oficial (DATASUS), no servidor: são ~14 mil códigos,
 * e mandar o catálogo inteiro ao navegador por causa de um campo não faz
 * sentido. Escolher preenche código E descrição; digitada, a descrição chegava
 * errada ao DP.
 */
function BuscaCid({
  code, onEscolha, destaque,
}: {
  code: string;
  onEscolha: (code: string, descricao: string) => void;
  /** veio da leitura com IA: borda amarela até o gestor mexer */
  destaque?: boolean;
}) {
  const [q, setQ] = useState("");
  // O resultado guarda o termo a que responde: sem isso, "nada encontrado" e
  // "ainda buscando" eram a mesma tela vazia, e a busca parecia não rodar.
  const [resultado, setResultado] = useState<{
    termo: string; opcoes: { code: string; description: string }[]; falhou?: boolean;
  } | null>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 2) return;
    let vivo = true;
    const h = setTimeout(() => {
      buscarCid(termo)
        .then((r) => { if (vivo) setResultado({ termo, opcoes: r }); })
        .catch(() => { if (vivo) setResultado({ termo, opcoes: [], falhou: true }); });
    }, 250);
    return () => { vivo = false; clearTimeout(h); };
  }, [q]);

  const termo = q.trim();
  const pronto = termo.length >= 2 && resultado?.termo === termo ? resultado : null;
  const visiveis = pronto?.opcoes ?? [];
  const aviso = termo.length < 2 ? ""
    : !pronto ? "Buscando…"
    : pronto.falhou ? "Não foi possível buscar agora. Tente de novo."
    : visiveis.length === 0 ? `Nenhum CID encontrado para "${termo}". Confira o código no atestado.`
    : "";

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) { setAberto(false); setQ(""); }
  };

  return (
    <div onBlur={handleBlur} style={{ position: "relative" }}>
      {code ? (
        <div className="input" style={{
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", overflow: "hidden",
          ...(destaque ? { borderColor: "var(--mh-warning)", boxShadow: "0 0 0 1px var(--mh-warning)" } : {}),
        }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{code}</span>
          <button
            type="button" onClick={() => onEscolha("", "")} aria-label="Limpar"
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: "1rem", lineHeight: 1, flexShrink: 0 }}
          >
            ×
          </button>
        </div>
      ) : (
        <input
          className="input"
          value={q}
          placeholder="Código ou doença…"
          onFocus={() => setAberto(true)}
          onChange={(e) => { setQ(e.target.value); setAberto(true); }}
        />
      )}
      {aberto && !code && (visiveis.length > 0 || aviso) && (
        <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, minWidth: 260, zIndex: 20, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 9, boxShadow: "var(--mh-shadow-e3)", maxHeight: 240, overflowY: "auto" }}>
          {aviso && (
            <div role="status" className="soft" style={{ padding: "0.55rem 0.7rem", fontSize: "0.82rem" }}>{aviso}</div>
          )}
          {visiveis.map((o) => (
            <button
              key={o.code}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onEscolha(o.code, o.description); setQ(""); setAberto(false); }}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "0.45rem 0.7rem", background: "none", border: "none", borderBottom: "1px solid var(--border)", cursor: "pointer", fontSize: "0.85rem" }}
            >
              <strong>{o.code}</strong> <span className="soft">{o.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * O que a confirmação descobriu.
 *
 * As exigências vêm do tipo escolhido, e não da tela: escolher "Atestado" abre o
 * bloco clínico e trava o envio sem o documento.
 */
function PainelConfirmacao({
  linha, novoPara, tipos, kindsComRedutor, erro, onErro, onAbrirDocumento, onBaixarDocumento, onCriado, onEnviado, onFechar,
}: {
  /** o lançamento a efetivar; null no lançamento novo já com o motivo */
  linha: AbsenteismoRow | null;
  /** "Já sei o motivo" (LUIZ, 11/11/2026): para quem é; o lançamento só nasce no envio */
  novoPara?: { userId: string; nome?: string };
  tipos: Tipo[];
  kindsComRedutor: Enums<"absence_kind">[];
  erro: string;
  onErro: (m: string) => void;
  onAbrirDocumento: (path: string) => void;
  onBaixarDocumento: (path: string, nome: string) => void;
  /** o lançamento novo foi gravado (o envio pode ainda falhar depois) */
  onCriado?: (id: string) => void;
  /** chamado depois do envio ao DP dar certo, antes de fechar */
  onEnviado?: () => void;
  onFechar: () => void;
}) {
  const userId = linha?.userId ?? novoPara?.userId ?? "";
  // O motivo começa em branco nos dois caminhos (LUIZ, 16 e 17/11/2026): vindo
  // preenchido com o primeiro do catálogo ("Licença"), passava sem ninguém
  // conferir e um atestado foi ao DP como licença. Só volta o que já foi
  // gravado (rascunho ou reprovado). No lançamento novo as datas também
  // começam em branco; no Efetivar elas partem do dia já lançado.
  const [c, setC] = useState<Confirmacao>({
    absenceTypeId: linha?.absenceTypeId ?? "",
    startDate: linha?.startDate ?? linha?.occurredOn ?? "",
    // com "Continua ausente", o período parte dos dias sem comparecer; o sem
    // término guarda 9999, que não é data para o campo
    endDate: (linha?.endDate === SEM_RETORNO ? null : linha?.endDate) ?? linha?.ausenteAte ?? linha?.occurredOn ?? "",
    note: linha?.note ?? "",
    parentesco: linha?.kinship ?? "",
    acidenteTrabalho: linha?.workAccident ?? false,
    // a mesma coluna guarda o tipo do atestado e o do documento do afastamento:
    // cada campo só aproveita o valor que é dele
    tipoAtestado: linha?.certificateKind === "odontologico" ? "odontologico" : "medico",
    tipoDocumento: linha?.kind === "afastamento"
      && (linha.certificateKind === "medico" || linha.certificateKind === "pericia_inss")
      ? linha.certificateKind : "",
    tratamento: linha?.tratamento ?? (linha?.waived ? "abono" : ""),
    cid: "", cidDescricao: "", medico: "", crm: "", local: "", emitidoEm: "",
    // só o marcador: com o primeiro dia parcial há horário sem o lançamento ser de horas
    emHoras: Boolean(linha?.partialDay),
    horaInicio: linha?.hoursStart?.slice(0, 5) ?? "",
    horaFim: linha?.hoursEnd?.slice(0, 5) ?? "",
    primeiroDia: linha?.primeiroDia ?? "integral",
    acompanhado: "",
    semTermino: Boolean(linha?.faltaContinua && linha.endDate === SEM_RETORNO),
    reverEm: linha?.reverEm ?? "",
    abonoParcial: false, abonoInicio: "", abonoFim: "", parteTratamento: "abono",
  });
  const [inss, setInss] = useState<AlertaInss | null>(null);
  const [temDoc, setTemDoc] = useState(Boolean(linha?.docPath));
  // no lançamento novo o arquivo fica na tela até o envio (ainda não há onde guardá-lo)
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [arquivoSubiu, setArquivoSubiu] = useState(false);
  const [criadoId, setCriadoId] = useState<string | null>(null);
  // leitura do atestado com IA (LUIZ, 11/11/2026): opcional; os campos que vieram
  // dela ficam marcados até o gestor mexer, e o aviso amarelo fica até o fim
  const [camposIA, setCamposIA] = useState<Set<string>>(new Set());
  const [usouIA, setUsouIA] = useState(false);
  const [lendoIA, setLendoIA] = useState(false);
  const [avisoIA, setAvisoIA] = useState("");
  const seletorIA = useRef<HTMLInputElement>(null);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const ehNovo = !linha;

  const tipo = tipos.find((t) => t.id === c.absenceTypeId) ?? null;
  // afastamento: o documento é médico ou da perícia do INSS (LUIZ, 17/11/2026)
  const pedeTipoDocumento = tipo?.kind === "afastamento" && !tipo.requiresMedical;
  // sem término: a falta (LUIZ, 17/11/2026) e o afastamento em que o INSS não
  // informou a data (LUIZ, 14/12/2026); o fim vai 9999
  const podeSemTermino = !c.emHoras && (tipo?.kind === "afastamento"
    || (tipo?.kind === "falta" && !tipo.abono && !tipo.compensacao));
  const semTermino = c.semTermino && podeSemTermino;
  const afastSemTermino = semTermino && tipo?.kind === "afastamento";
  const reverEm = c.reverEm || sugestaoDeRevisao(c.startDate);
  // Datas futuras (LUIZ, 03/12/2026): o início nunca passa de hoje, e o término
  // só passa na ausência com documento (o atestado cobre os dias seguintes) e no
  // abono ou compensação. A falta descontada é o que já aconteceu.
  const faltaDescontada = tipo?.kind === "falta" && !tipo.abono && !tipo.compensacao && !c.tratamento;
  const fimEfetivo = semTermino ? SEM_RETORNO : c.endDate;
  const primeiroDia = semTermino ? "integral" : primeiroDiaQueVale(c);
  const diasNoDocumento = semTermino ? null : diasDoPeriodo(c.startDate, c.endDate);
  // o tratamento que vale (LUIZ, 27/11/2026): o motivo especial manda; fora
  // dele, só a falta escolhe (o banco confere de novo)
  const tratamentoEfetivo: Tratamento | null = tipo?.abono ? "abono" : tipo?.compensacao ? "compensacao"
    : tipo?.kind === "falta" && (c.tratamento === "abono" || c.tratamento === "compensacao") ? c.tratamento : null;
  // atestado em horas (LUIZ, 09/12/2026): abonado (o padrão), descontado ou
  // compensado no banco de horas; atestado de dias inteiros segue abonado
  const atestadoEmHoras = tipo?.kind === "atestado" && c.emHoras;
  const tratamentoDoAtestado: "desconto" | "compensacao" | null = atestadoEmHoras
    && (c.tratamento === "desconto" || c.tratamento === "compensacao") ? c.tratamento : null;
  // O que já está lançado neste período (LUIZ, 01/12/2026). A regra é do banco, a
  // mesma do envio e da aprovação; conta a partir do primeiro dia que vale.
  const inicioQueVale = c.startDate && primeiroDia !== "integral" ? diaSeguinte(c.startDate) : c.startDate;
  const pedido: PedidoDeConferencia | null = userId && inicioQueVale && fimEfetivo && fimEfetivo >= inicioQueVale
    ? {
        userId, inicio: inicioQueVale, fim: fimEfetivo, excluir: linha?.id ?? criadoId ?? undefined,
        parcial: c.emHoras, falta: tipo?.kind === "falta" && !tratamentoEfetivo,
      }
    : null;
  const conferencia = useConferencia(pedido);
  const jaLancados = conferencia?.jaLancados ?? [];
  // Dias sem comparecer que o documento não cobre (LUIZ, 17/11/2026): no envio
  // viram falta à parte, menos os que já estão em outro lançamento (01/12/2026).
  // null = não cobre nenhum, e o envio é recusado.
  const sem = linha ? semComparecer(linha) : null;
  const foraBruto = sem && c.startDate && fimEfetivo && fimEfetivo >= c.startDate
    ? diasForaDoDocumento(sem, c.startDate, fimEfetivo, primeiroDia)
    : [];
  const foraDoDocumento = foraBruto === null && sem
    ? (semJaLancados([[sem.inicio, sem.fim]], jaLancados).length === 0 ? [] : null)
    : semJaLancados(foraBruto ?? [], jaLancados);
  // O dia em que a ausência foi informada, quando o período não o inclui. Com o
  // primeiro dia trabalhado, informar a ausência nele é contradição: o banco explica.
  const informado: [string, string] | null = linha ? (sem ? [sem.inicio, sem.fim] : [linha.occurredOn, linha.occurredOn]) : null;
  const cobreDe = primeiroDia === "trabalhou" ? inicioQueVale : c.startDate;
  const trabalhouNoInformado = Boolean(informado) && primeiroDia === "trabalhou"
    && c.startDate >= informado![0] && c.startDate <= informado![1];
  const destinoDoDia = informado && conferencia && cobreDe && fimEfetivo && cobreDe <= fimEfetivo && !trabalhouNoInformado
    ? destinoDoDiaInformado({ reprovado: linha?.status === "reprovado", informado, periodo: [cobreDe, fimEfetivo], jaLancados })
    : "dentro";
  // a falta comum dos dias fora do documento, nunca o Abono nem a Compensação (o mesmo filtro do banco)
  const tipoFalta = tipos.find((t) => t.kind === "falta" && !t.requiresDocument && !t.abono && !t.compensacao) ?? null;
  const umDiaFora = foraDoDocumento?.length === 1 && foraDoDocumento[0][0] === foraDoDocumento[0][1];
  const avisoFalta = foraDoDocumento?.length
    ? `O período informado não cobre ${foraDoDocumento.map(intervalo).join(" e ")}. ${umDiaFora ? "Esse dia será lançado" : "Esses dias serão lançados"} como ${tipoFalta?.name ?? "falta"}, num lançamento à parte que vai ao DP junto.`
    : "";
  // o horário vai ao servidor na ausência de horas e no primeiro dia parcial
  const levaHoras = c.emHoras || primeiroDia === "parcial";
  // Abonar ou compensar parte dos dias (LUIZ, 26 e 27/11/2026): período de 2 dias
  // ou mais, fora do que não tem término, da ausência de horas, da falta já abonada
  // ou compensada inteira e dos próprios motivos Abono e Compensação
  const podeAbonarParte = Boolean(tipo) && !tipo?.abono && !tipo?.compensacao && !semTermino && !c.emHoras
    && (diasNoDocumento ?? 0) >= 2 && !(tipo?.kind === "falta" && c.tratamento);
  const palavras = PALAVRAS[c.parteTratamento];
  const nomeDoMotivoDaParte = tipos.find((t) => (c.parteTratamento === "abono" ? t.abono : t.compensacao))?.name ?? palavras.motivo;
  const abonoParte = podeAbonarParte && c.abonoParcial;
  const abono = abonoParte
    ? conferirAbono(c.startDate, c.endDate, c.abonoInicio, c.abonoFim, primeiroDia, c.parteTratamento, nomeDoMotivoDaParte)
    : null;
  const abonoOk = abono && !("erro" in abono) ? abono : null;

  /** Troca o período pelos dias que ainda não estão lançados. */
  const usarDatas = (dias: DiasNovos) => setC((x) => {
    const mudaInicio = dias.inicio !== inicioQueVale;
    return {
      ...x,
      startDate: mudaInicio ? dias.inicio : x.startDate,
      endDate: dias.fim ?? x.endDate,
      semTermino: dias.fim ? false : x.semTermino,
      // na véspera do novo início a pessoa já estava ausente: ele é um dia inteiro
      primeiroDia: mudaInicio ? "integral" : x.primeiroDia,
      horaInicio: mudaInicio ? "" : x.horaInicio,
      horaFim: mudaInicio ? "" : x.horaFim,
      // a parte abonada ou compensada foi escolhida sobre o período antigo
      abonoParcial: false, abonoInicio: "", abonoFim: "",
      note: comPeriodoOriginal(x.note, x.startDate, fimEfetivo, tipo?.kind !== "falta"),
    };
  });

  // O dado clínico já gravado vem pela RPC, uma vez, ao abrir. Não viaja na
  // listagem justamente para isso.
  const idDoAtestado = linha?.requiresMedical ? linha.id : null;
  useEffect(() => {
    if (!idDoAtestado) return;
    let vivo = true;
    getAtestado(idDoAtestado).then((a: AtestadoLido | null) => {
      if (!vivo || !a) return;
      setC((x) => ({
        ...x,
        cid: a.cid ?? "", cidDescricao: a.cidDescricao ?? "",
        medico: a.medico ?? "", crm: a.crm ?? "", local: a.local ?? "",
        emitidoEm: a.emitidoEm ?? "",
        acompanhado: a.acompanhado ?? "",
      }));
    });
    return () => { vivo = false; };
  }, [idDoAtestado]);

  // O alerta dos 15 dias vem do banco: a conta precisa do histórico inteiro do
  // colaborador, e não só do que está nesta tela.
  useEffect(() => {
    if (!userId) return;
    let vivo = true;
    getAlertaInss(userId, c.endDate || undefined).then((r) => { if (vivo) setInss(r); });
    return () => { vivo = false; };
  }, [userId, c.endDate]);

  const dados = (id: string): ConfirmacaoInput => ({
    id,
    absenceTypeId: c.absenceTypeId,
    startDate: c.startDate,
    endDate: fimEfetivo,
    semTermino,
    reverEm: afastSemTermino ? reverEm : undefined,
    note: c.note,
    parentesco: c.parentesco,
    acidenteTrabalho: c.acidenteTrabalho,
    tipoAtestado: c.tipoAtestado,
    tipoDocumento: c.tipoDocumento,
    tratamento: tratamentoEfetivo ?? tratamentoDoAtestado,
    horaInicio: levaHoras ? c.horaInicio : "",
    horaFim: levaHoras ? c.horaFim : "",
    parcial: c.emHoras,
    primeiroDia,
    atestado: tipo?.requiresMedical ? {
      cid: c.cid, cidDescricao: c.cidDescricao, medico: c.medico, crm: c.crm,
      local: c.local, emitidoEm: c.emitidoEm, acompanhado: c.acompanhado,
    } : undefined,
  });

  const salvar = (depois?: () => void) => {
    if (!linha) return;
    onErro("");
    iniciar(async () => {
      const r = await salvarConfirmacao(dados(linha.id));
      if (r.error) { onErro(r.error); return; }
      // Sem isto o botão não dizia nada: o diálogo fica aberto de propósito
      // (salvar sem enviar é para continuar depois), então nada na tela mudava
      // e a gravação parecia não ter acontecido.
      if (!depois) toast.success("Rascunho salvo. O lançamento segue em aberto, sem ir ao DP.");
      if (depois) depois();
    });
  };

  /**
   * O que vai ao DP, para conferir antes do envio (LUIZ, 17/11/2026): com só
   * as datas, um atestado foi como "Licença" sem ninguém perceber. O motivo
   * vem primeiro e em destaque.
   */
  const resumoDoEnvio = (): [string, string, boolean?][] => {
    const itens: [string, string, boolean?][] = [];
    const nome = linha?.fullName ?? novoPara?.nome;
    if (nome) itens.push(["Colaborador", nome]);
    itens.push(["Motivo", tipo?.name ?? "", true]);
    const dias = diasDoPeriodo(c.startDate, c.endDate) ?? 0;
    itens.push(semTermino
      ? ["Período", `Desde ${formatDate(c.startDate)}, sem data de término`, true]
      : [
          tipo?.requiresMedical ? "Período do atestado" : "Período",
          `${intervalo([c.startDate, c.endDate])} (${dias} dia${dias === 1 ? "" : "s"})`,
        ]);
    if (afastSemTermino) {
      itens.push(["Sem término", "Conta como afastado todos os dias até o DP informar o término. O desligamento encerra sozinho."]);
      itens.push(["Conferir no INSS", `Em ${formatDate(reverEm)}, com aviso ao DP`]);
    } else if (semTermino) itens.push(["Falta sem término", "Conta todos os dias até o DP encerrar. O desligamento encerra sozinho."]);
    if (tipo?.kind === "falta" && !tipo.abono && !tipo.compensacao && tratamentoEfetivo) {
      itens.push(["Na folha", tratamentoEfetivo === "abono"
        ? "Abonada: não desconta e o colaborador não repõe as horas"
        : "Compensada: não desconta e as horas viram débito no banco de horas", true]);
    }
    if (atestadoEmHoras) {
      itens.push(["Na folha", tratamentoDoAtestado === "desconto"
        ? "Descontado: as horas são descontadas na folha"
        : tratamentoDoAtestado === "compensacao"
          ? "Compensado: não desconta e as horas viram débito no banco de horas"
          : "Abonado: o atestado cobre as horas", true]);
    }
    const minutosAusente = minutosDeAusencia(c.horaInicio, c.horaFim);
    const horario = c.horaInicio
      ? `das ${faixaDaAusencia(c.horaInicio, c.horaFim || null)}${minutosAusente ? ` (${rotuloDeHoras(minutosAusente)})` : ""}`
      : "horário a informar";
    if (c.emHoras) itens.push(["Ausência de horas", horario]);
    if (primeiroDia === "trabalhou") {
      itens.push(["Primeiro dia", `Trabalhou normalmente em ${formatDate(c.startDate)}`]);
      const d = dias - 1;
      itens.push(["Ausência considerada", `${intervalo([diaSeguinte(c.startDate), c.endDate])} (${d} dia${d === 1 ? "" : "s"})`]);
    } else if (primeiroDia === "parcial") {
      itens.push(["Primeiro dia", `Trabalhou parte de ${formatDate(c.startDate)}, ausente ${horario}`]);
    }
    if (abonoOk) {
      const resto = diasDoPeriodo(abonoOk.restoIni, abonoOk.restoFim) ?? 0;
      // rótulo curto: o nome do motivo já está na linha Motivo, e um rótulo longo esmagava a coluna dos valores
      itens.push(["Dias do motivo", `${intervalo([abonoOk.restoIni, abonoOk.restoFim])} (${resto} dia${resto === 1 ? "" : "s"})`]);
      itens.push([
        `Dias ${palavras.parts}`,
        `${intervalo([c.abonoInicio, c.abonoFim])} (${abonoOk.dias} dia${abonoOk.dias === 1 ? "" : "s"}), num lançamento à parte com o motivo ${nomeDoMotivoDaParte}`,
        true,
      ]);
    }
    if (tipo?.requiresMedical) itens.push(["Tipo de atestado", c.tipoAtestado === "odontologico" ? "Odontológico" : "Médico"]);
    else if (pedeTipoDocumento) itens.push(["Tipo de documento", rotuloTipoDocumento(c.tipoDocumento) ?? ""]);
    if (tipo?.requiresCompanion && c.acompanhado.trim()) itens.push(["Acompanhado", c.acompanhado.trim()]);
    if (tipo?.requiresKinship && c.parentesco.trim()) itens.push(["Parentesco do falecido", c.parentesco.trim()]);
    if (c.acidenteTrabalho) itens.push(["Acidente de trabalho", "Sim"]);
    return itens;
  };

  const enviar = async () => {
    // antes de criar o lançamento: um erro depois dele deixaria um lançamento em aberto pela metade
    if (!c.absenceTypeId) { onErro("Escolha o motivo."); return; }
    if (!c.startDate || (!semTermino && !c.endDate)) { onErro("Informe o início e o término."); return; }
    if (!semTermino && c.endDate < c.startDate) { onErro("O término não pode ser antes do início."); return; }
    if (c.startDate > hoje()) { onErro("O início não pode ser depois de hoje: absenteísmo só se lança para o que já aconteceu."); return; }
    if (faltaDescontada && !semTermino && c.endDate > hoje()) { onErro("O término da falta não pode ser depois de hoje."); return; }
    if (afastSemTermino && reverEm <= hoje()) { onErro("O dia de conferir no INSS precisa ser depois de hoje."); return; }
    if (pedeTipoDocumento && !c.tipoDocumento) {
      onErro("Informe o tipo de documento do afastamento: Médico ou Perícia INSS.");
      return;
    }
    // Os dados do atestado que o envio exige (CRM desde 18/11/2026, pedido do
    // LUIZ). O local NÃO entra: nem todo atestado traz (LUIZ, 19/11/2026).
    // Conferidos aqui, antes de criar o lançamento novo: a recusa do banco viria
    // depois, com o lançamento já gravado em aberto. O banco confere de novo em
    // absenteismo_confirmar.
    if (tipo?.requiresMedical) {
      const faltam = [
        !c.medico.trim() && "o profissional",
        !c.crm.trim() && "o CRM ou registro",
        !c.emitidoEm && "a data de emissão",
        tipo.requiresCompanion && !c.acompanhado.trim() && "quem foi acompanhado",
      ].filter(Boolean) as string[];
      if (faltam.length) {
        const lista = faltam.length === 1 ? faltam[0] : `${faltam.slice(0, -1).join(", ")} e ${faltam[faltam.length - 1]}`;
        onErro(`Preencha nos dados do atestado: ${lista}.`);
        return;
      }
    }
    if (sem && foraDoDocumento === null) {
      onErro(`O período informado não cobre nenhum dos dias sem comparecer (${intervalo([sem.inicio, sem.fim])}).`);
      return;
    }
    if (abono && "erro" in abono) { onErro(abono.erro); return; }
    // confere de novo agora: alguém pode ter lançado enquanto o formulário estava
    // aberto, e no lançamento novo a recusa do banco viria com ele já gravado
    const agora = pedido ? await conferirPeriodo(pedido).catch(() => null) : null;
    if (agora?.bloqueia) { onErro([agora.cruza, agora.orientacao].filter(Boolean).join(" ")); return; }
    const ok = await confirmDialog({
      title: ehNovo ? "Lançar e enviar ao DP" : "Enviar ao DP",
      confirmLabel: "Enviar",
      message: <ResumoDoEnvio itens={resumoDoEnvio()} avisoFalta={avisoFalta} />,
    });
    if (!ok) return;
    onErro("");
    iniciar(async () => {
      // lançamento novo: nasce agora, sem comunicado; o único sai no envio
      let id = linha?.id ?? criadoId;
      if (!id) {
        const r = await lancarNaoComparecimento({
          userId,
          // trabalhou no primeiro dia: a ausência começa no seguinte
          occurredOn: primeiroDia === "trabalhou" ? diaSeguinte(c.startDate) : c.startDate,
          reasonNote: "",
          horaInicio: c.emHoras ? c.horaInicio : "",
          horaFim: c.emHoras ? c.horaFim : "",
          parcial: c.emHoras,
          comunicar: false,
        });
        if (r.error || !r.id) { onErro(r.error ?? "Não foi possível lançar a ausência."); return; }
        id = r.id;
        setCriadoId(r.id);
        onCriado?.(r.id);
      }

      // salva antes de enviar: a RPC valida o que está GRAVADO, não o que está
      // na tela, e o gestor não deveria descobrir isso por uma mensagem estranha
      const s = await salvarConfirmacao(dados(id));
      if (s.error) { onErro(s.error); return; }

      if (ehNovo && arquivo && !arquivoSubiu) {
        const a = await anexarDocumento(id, arquivo);
        if (a.error) { onErro(a.error); return; }
        setArquivoSubiu(true);
      }

      const fd = new FormData();
      fd.set("id", id);
      if (abonoOk) {
        fd.set("abono_inicio", c.abonoInicio);
        fd.set("abono_fim", c.abonoFim);
        fd.set("abono_tratamento", c.parteTratamento);
      }
      const r = await confirmarAbsenteismo(fd);
      if (r.error) { onErro(r.error); return; }
      onEnviado?.();
      onFechar();
      if (r.warning) toast.warning(r.warning);
      // a mensagem do servidor só vem quando algo foi separado (dias abonados, compensados ou fora do documento)
      else toast.success(r.message ?? (ehNovo ? "Ausência lançada e enviada ao DP." : "Enviado ao DP."));
    });
  };

  const docOk = ehNovo ? Boolean(arquivo) : temDoc;

  const doIA = (campo: string) => camposIA.has(campo);
  /** o gestor mexeu no campo: a marca de "veio da IA" sai dele (o aviso geral fica) */
  const revisado = (campo: string) => setCamposIA((atual) => {
    if (!atual.has(campo)) return atual;
    const n = new Set(atual);
    n.delete(campo);
    return n;
  });
  const bordaIA = (campo: string): React.CSSProperties | undefined =>
    doIA(campo) ? { borderColor: "var(--mh-warning)", boxShadow: "0 0 0 1px var(--mh-warning)" } : undefined;
  const marcaIA = (campo: string) => doIA(campo)
    ? <span title="Preenchido pela leitura com IA: confira" style={{ color: "var(--mh-warning)", fontWeight: 800, fontSize: "0.66rem", marginLeft: 5, letterSpacing: "0.04em" }}>IA</span>
    : null;

  const aplicarLeitura = (d: AtestadoLidoPorIA) => {
    const campos: Partial<Confirmacao> = {};
    const lidos = new Set<string>();
    if (d.tipoAtestado) { campos.tipoAtestado = d.tipoAtestado; lidos.add("tipoAtestado"); }
    if (d.cid) { campos.cid = d.cid; campos.cidDescricao = d.cidDescricao ?? ""; lidos.add("cid"); }
    if (d.medico) { campos.medico = d.medico; lidos.add("medico"); }
    if (d.crm) { campos.crm = d.crm; lidos.add("crm"); }
    if (d.local) { campos.local = d.local; lidos.add("local"); }
    if (d.emitidoEm) { campos.emitidoEm = d.emitidoEm; lidos.add("emitidoEm"); }
    if (d.acompanhado && tipo?.requiresCompanion) { campos.acompanhado = d.acompanhado; lidos.add("acompanhado"); }
    setC((x) => ({ ...x, ...campos }));
    setCamposIA(lidos);
    // o que a IA leu sem certeza não entra: fica em branco, com o aviso de onde olhar
    const incertos = d.acompanhado || tipo?.requiresCompanion ? d.incertos : d.incertos.filter((r) => r !== "Acompanhado");
    setAvisoIA([
      incertos.length
        ? `A IA não teve certeza e deixou em branco: ${incertos.join(", ")}. Preencha olhando o atestado.`
        : "",
      d.cidNaoEncontrado
        ? `A IA leu o CID "${d.cidNaoEncontrado}", que não existe na tabela oficial, e o campo ficou vazio. Busque o CID certo.`
        : "",
    ].filter(Boolean).join(" "));
    if (lidos.size === 0) {
      if (!incertos.length && !d.cidNaoEncontrado) toast.warning("A IA não conseguiu ler os dados deste documento. Preencha manualmente.");
      return;
    }
    setUsouIA(true);
  };

  /**
   * Lê o atestado com IA: o arquivo que acabou de ser escolhido, o anexo do
   * lançamento novo (ainda na tela) ou o anexo já guardado. Sem nenhum, abre a
   * escolha da foto, que vira também o documento comprobatório.
   */
  const lerComIA = (escolhido?: File) => {
    onErro("");
    const fd = new FormData();
    const local = escolhido ?? (ehNovo ? arquivo : null);
    if (!local && !(!ehNovo && temDoc && linha)) { seletorIA.current?.click(); return; }
    setLendoIA(true);
    void (async () => {
      if (local) {
        const error = await juntarArquivos(fd, [{ campo: "file", arquivos: [await reduzirParaLeitura(local)] }]);
        if (error) return { error, data: undefined };
      } else if (linha) fd.set("id", linha.id);
      return lerAtestadoComIA(fd);
    })().then((r) => {
      setLendoIA(false);
      if (r.error || !r.data) { onErro(r.error ?? "A leitura falhou. Preencha manualmente."); return; }
      aplicarLeitura(r.data);
    });
  };

  const escolherParaIA = (f: File) => {
    if (ehNovo) { setArquivo(f); lerComIA(f); return; }
    if (!linha) return;
    // no Efetivar, a foto escolhida para a leitura já sobe como o anexo
    setLendoIA(true);
    void anexarDocumento(linha.id, f).then((a) => {
      setLendoIA(false);
      if (a.error) { onErro(a.error); return; }
      setTemDoc(true);
      router.refresh();
      lerComIA(f);
    });
  };
  const temArquivoParaIA = ehNovo ? Boolean(arquivo) : temDoc;

  return (
    <>
      {linha && (
        <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.6rem 1rem" }}>
        <Campo rotulo="Colaborador" valor={linha.fullName} />
        {sem
          ? <Campo rotulo="Sem comparecer" valor={`${intervalo([sem.inicio, sem.fim])} (${sem.dias} dias)`} />
          : <Campo rotulo="Dia" valor={formatDate(linha.occurredOn)} />}
        <Campo rotulo="Setor" valor={linha.departmentName} />
        <Campo rotulo="Função" valor={linha.positionName} />
      </div>
      {linha.reasonNote && <Campo rotulo="O que se sabia no lançamento" valor={linha.reasonNote} />}
        </>
      )}

      {/* devolvido pelo DP: o que corrigir vem antes de tudo */}
      {linha?.status === "reprovado" && (
        <p style={{ fontSize: "0.84rem", margin: 0, color: "var(--mh-text-1)", background: "var(--mh-danger-soft)", padding: "0.6rem 0.7rem", borderRadius: 8, borderLeft: "3px solid var(--mh-danger)" }}>
          <strong>
            Reprovado pelo DP{linha.decidedByName ? ` (${shortName(linha.decidedByName)}` : ""}
            {linha.decidedByName && linha.decidedAt ? `, ${formatDate(linha.decidedAt)})` : linha.decidedByName ? ")" : ""}:
          </strong>{" "}
          {linha.decisionNote ?? "sem observação."} Corrija o que for preciso e envie de novo.
        </p>
      )}

      {/* Quatro colunas do mesmo tamanho: o Motivo ocupava metade da linha e
          empurrava o Término para baixo, separando o par de datas. O mínimo é
          150px porque com 160 a quarta coluna não cabe na largura do diálogo. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.8rem" }}>
        <div style={{ minWidth: 0 }}>
          <label className="label">Motivo <span style={{ color: "var(--mh-danger)" }}>*</span></label>
          <select
            className="select" value={c.absenceTypeId}
            onChange={(e) => {
              const novo = tipos.find((t) => t.id === e.target.value);
              // "sem término" quer dizer uma coisa na falta e outra no afastamento:
              // ao trocar de um para o outro, a pessoa marca de novo
              setC((x) => ({ ...x, absenceTypeId: e.target.value, semTermino: novo?.kind === tipo?.kind && x.semTermino }));
            }}
          >
            {!c.absenceTypeId && <option value="" disabled>Selecione…</option>}
            {tipos.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Início <span style={{ color: "var(--mh-danger)" }}>*</span></label>
          <input
            type="date" className="input" value={c.startDate} max={hoje()}
            onChange={(e) => setC((x) => ({ ...x, startDate: e.target.value, endDate: x.emHoras ? e.target.value : x.endDate }))}
          />
        </div>
        <div>
          <label className="label">Término {!semTermino && <span style={{ color: "var(--mh-danger)" }}>*</span>}</label>
          {semTermino ? (
            <div className="input" style={{ display: "flex", alignItems: "center", background: "var(--surface-2)" }}>
              Sem término
            </div>
          ) : (
            <input
              type="date" className="input" value={c.endDate}
              min={c.startDate || undefined} max={faltaDescontada ? hoje() : undefined}
              disabled={c.emHoras}
              title={c.emHoras ? "Ausência de horas vale para um único dia." : undefined}
              onChange={(e) => setC((x) => ({ ...x, endDate: e.target.value }))}
            />
          )}
        </div>
        {/* A conta é feita aqui e gravada pelo servidor: dias digitados à mão
            divergiam das datas que o DP aprova. */}
        <div>
          <label className="label">Dias de afastamento</label>
          <div className="input" style={{ display: "flex", alignItems: "center", background: "var(--surface-2)" }}>
            {c.emHoras
              ? "Em horas"
              : semTermino
              ? afastSemTermino ? "Até o DP informar" : "Até o DP encerrar"
              : (() => {
                  if (diasNoDocumento === null) return "…";
                  // o primeiro dia trabalhado (todo ou parte) não conta como dia inteiro
                  const d = diasNoDocumento - (primeiroDia === "integral" ? 0 : 1);
                  return `${d} dia${d === 1 ? "" : "s"}`;
                })()}
          </div>
        </div>
        {tipo?.requiresKinship && (
          <div style={{ gridColumn: "span 2", minWidth: 0 }}>
            <label className="label">Parentesco do falecido <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <select
              className="select" value={c.parentesco}
              onChange={(e) => setC((x) => ({ ...x, parentesco: e.target.value }))}
            >
              <option value="">Selecione…</option>
              {GRAUS_PARENTESCO.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
        )}
      </div>

      {/* O comportamento e a explicação do tipo saem do grid: dentro da célula
          do Motivo, um texto longo esticava a linha inteira. */}
      {tipo && (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "-0.4rem" }}>
          {tipo.abono || tipo.compensacao
            ? <Badge variant="quiet">{tipo.abono ? "Abono" : "Compensação"}</Badge>
            : <Badge variant="quiet" tone={ABSENCE_KIND_TONE[tipo.kind]}>{ABSENCE_KIND_LABEL[tipo.kind]}</Badge>}
          {tipo.description && (
            <span className="soft" style={{ fontSize: "0.78rem" }}>{tipo.description}</span>
          )}
        </div>
      )}

      {/* Sem término. A falta de quem parou de vir e não vai justificar (LUIZ,
          17/11/2026) e o afastamento em que o comunicado do INSS não traz a data
          de cessação (LUIZ, 14/12/2026). O DP informa depois, pela ficha. */}
      {podeSemTermino && (
        <label style={{ display: "flex", alignItems: "flex-start", gap: "0.45rem", fontSize: "0.84rem", cursor: "pointer" }}>
          <input
            type="checkbox" className="mh-switch" role="switch" checked={c.semTermino} style={{ marginTop: 3 }}
            onChange={(e) => {
              const liga = e.target.checked;
              setC((x) => ({
                ...x, semTermino: liga, primeiroDia: liga ? "integral" : x.primeiroDia,
                // quem não informou foi o INSS: o documento é o dele, salvo escolha em contrário
                tipoDocumento: liga && tipo?.kind === "afastamento" && !x.tipoDocumento ? "pericia_inss" : x.tipoDocumento,
              }));
            }}
          />
          <span>
            {tipo?.kind === "afastamento" ? "O INSS não informou a data de término" : "Continua faltando, sem data de término"}
            <span className="soft" style={{ display: "block", fontSize: "0.76rem" }}>
              {tipo?.kind === "afastamento"
                ? "Conta como afastado todos os dias até o DP informar o término pela ficha. O desligamento do colaborador encerra sozinho."
                : "Conta como falta todos os dias até o DP encerrar pela ficha. O desligamento do colaborador encerra sozinho."}
            </span>
          </span>
        </label>
      )}
      {afastSemTermino && (
        <div style={{ display: "flex", gap: "0.8rem", alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: "0 0 170px" }}>
            <label className="label" htmlFor="rever-em-inss">Conferir no INSS em <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <input
              id="rever-em-inss" type="date" className="input" value={reverEm} min={maisDias(hoje(), 1)}
              onChange={(e) => setC((x) => ({ ...x, reverEm: e.target.value }))}
            />
          </div>
          <p className="soft" style={{ flex: "1 1 260px", fontSize: "0.76rem", margin: 0 }}>
            O DP é avisado nesse dia.{" "}
            {c.startDate && maisDias(c.startDate, DIAS_PARA_REVER_INSS) <= hoje()
              ? `A sugestão é daqui a 30 dias, porque já se passaram ${DIAS_PARA_REVER_INSS} dias do início: sem data fixada pelo INSS, o benefício costuma cessar nesse prazo, salvo pedido de prorrogação. Vale conferir agora.`
              : `A sugestão é de ${DIAS_PARA_REVER_INSS} dias do início: quando o INSS não fixa a data, o benefício costuma cessar nesse prazo, salvo pedido de prorrogação.`}
          </p>
        </div>
      )}

      <AvisoDeCruzamento dados={conferencia} onUsar={usarDatas} />

      {/* O dia informado acompanha o período (LUIZ, 01/12/2026): depois de uma
          reprovação, dá para corrigir as datas sem cancelar e lançar de novo. */}
      {informado && (destinoDoDia === "coberto" || destinoDoDia === "correcao") && (
        <p style={{ fontSize: "0.82rem", margin: 0, color: "var(--mh-text-1)", background: "var(--surface-2)", padding: "0.6rem 0.7rem", borderRadius: 8 }}>
          {destinoDoDia === "coberto"
            ? `A ausência foi informada ${porExtenso(...informado)}, mas isso já está em outro registro. No envio, o dia informado passa a ser ${formatDate(cobreDe)}.`
            : `A ausência foi informada ${porExtenso(...informado)}, fora deste período. No envio, o dia informado passa a ser ${formatDate(cobreDe)}. Se a pessoa também faltou ${porExtenso(...informado)}, lance esse dia à parte.`}
        </p>
      )}
      {informado && !sem && destinoDoDia === "descoberto" && (
        <p style={{ fontSize: "0.82rem", margin: 0, color: "var(--mh-danger)", background: "var(--mh-danger-soft)", padding: "0.6rem 0.7rem", borderRadius: 8 }}>
          O período precisa incluir o dia em que a ausência foi informada ({formatDate(informado[0])}).
        </p>
      )}

      {/* Dias sem comparecer fora do documento (LUIZ, 17/11/2026): viram falta
          à parte no envio. Avisado aqui, antes, e repetido na confirmação. */}
      {sem && foraDoDocumento === null && c.startDate && c.endDate && (
        <p style={{ fontSize: "0.82rem", margin: 0, color: "var(--mh-danger)", background: "var(--mh-danger-soft)", padding: "0.6rem 0.7rem", borderRadius: 8 }}>
          O período informado não cobre nenhum dos dias sem comparecer ({intervalo([sem.inicio, sem.fim])}). Ajuste o
          início e o término.
        </p>
      )}
      {avisoFalta && (
        <p style={{ fontSize: "0.82rem", margin: 0, color: "var(--mh-text-1)", background: "var(--mh-warning-soft)", padding: "0.6rem 0.7rem", borderRadius: 8, borderLeft: "3px solid var(--mh-warning)" }}>
          <strong>Dias sem comparecer: {intervalo([sem!.inicio, sem!.fim])}.</strong> {avisoFalta} Se não for isso, ajuste o período.
        </p>
      )}

      {/* Primeiro dia (LUIZ, 12/11/2026): atestado de 09 a 11 de quem foi ao
          médico depois do expediente do dia 09 descontava um dia trabalhado.
          O período segue o documento; a resposta decide a ausência que vale.
          "Não trabalhou" vem marcado: é o caso comum, e o DP revisa. */}
      {!c.emHoras && (diasNoDocumento ?? 0) >= 2 && (
        <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", padding: "0.7rem 0.8rem", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
          <span className="label" style={{ margin: 0 }}>
            {tipo?.requiresMedical ? "No primeiro dia do atestado" : "No primeiro dia"} ({formatDate(c.startDate)}), o colaborador:
          </span>
          {([
            ["integral", "Não trabalhou"],
            ["trabalhou", tipo?.requiresMedical ? "Trabalhou o dia todo e foi ao médico depois do expediente" : "Trabalhou o dia todo"],
            ["parcial", "Trabalhou parte do dia"],
          ] as [PrimeiroDia, string][]).map(([v, rotulo]) => (
            <label key={v} style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.84rem", cursor: "pointer" }}>
              <input
                type="radio" name={`primeiro-dia-${linha?.id ?? "novo"}`} value={v}
                checked={c.primeiroDia === v}
                onChange={() => setC((x) => ({ ...x, primeiroDia: v }))}
              />
              {rotulo}
            </label>
          ))}
          {c.primeiroDia === "parcial" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 160px))", gap: "0.8rem", paddingLeft: "1.4rem" }}>
              <div>
                <label className="label">Ausente das <span style={{ color: "var(--mh-danger)" }}>*</span></label>
                <input
                  type="time" className="input" value={c.horaInicio}
                  onChange={(e) => setC((x) => ({ ...x, horaInicio: e.target.value }))}
                />
              </div>
              <div>
                <label className="label">Até <span style={{ color: "var(--mh-danger)" }}>*</span></label>
                <input
                  type="time" className="input" value={c.horaFim}
                  onChange={(e) => setC((x) => ({ ...x, horaFim: e.target.value }))}
                />
              </div>
            </div>
          )}
          {c.primeiroDia === "parcial" && (
            <div style={{ paddingLeft: "1.4rem" }}>
              <ContaDasHoras dia={c.startDate} inicio={c.horaInicio} fim={c.horaFim} />
            </div>
          )}
          {primeiroDia !== "integral" && c.endDate && (
            <p style={{ fontSize: "0.8rem", margin: 0, background: "var(--surface-2)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
              {(() => {
                const inicio = diaSeguinte(c.startDate);
                const d = diasNoDocumento! - 1;
                const inteiros = `${formatDate(inicio)} a ${formatDate(c.endDate)} (${d} dia${d === 1 ? "" : "s"})`;
                if (primeiroDia === "trabalhou") {
                  return <>Conta como ausência: <strong>{inteiros}</strong>. O dia {formatDate(c.startDate)} não é descontado.</>;
                }
                const faixa = c.horaInicio && c.horaFim ? `das ${faixaDaAusencia(c.horaInicio, c.horaFim)}` : "(horário a informar)";
                return (
                  <>
                    Conta como ausência: <strong>{formatDate(c.startDate)} {faixa}</strong> e <strong>{inteiros}</strong>.
                    As horas do primeiro dia não entram no cálculo da remuneração variável: saem no relatório do DP, com o horário, para o desconto ser feito na folha.
                  </>
                );
              })()}
            </p>
          )}
        </div>
      )}

      {/* Abonar ou compensar parte dos dias (LUIZ, 26 e 27/11/2026): atestado de
          acompanhamento de 5 dias em que a lei cobre 1, e os outros 4 a empresa
          abona ou o colaborador compensa no banco de horas. Os dias saem deste
          lançamento e vão ao DP num lançamento à parte, com o motivo Abono ou
          Compensação; aprovados, aparecem em Abonos e compensações. */}
      {podeAbonarParte && (
        <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", padding: "0.7rem 0.8rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
          <label style={{ display: "flex", alignItems: "flex-start", gap: "0.45rem", fontSize: "0.84rem", cursor: "pointer" }}>
            <input
              type="checkbox" className="mh-switch" role="switch" checked={c.abonoParcial} style={{ marginTop: 3 }}
              // os dias começam em branco (LUIZ, 26/11/2026): vindo preenchidos, a
              // pessoa podia enviar sem conferir quais dias estava abonando
              onChange={(e) => {
                const liga = e.target.checked;
                setC((x) => ({ ...x, abonoParcial: liga }));
              }}
            />
            <span>
              Abonar ou compensar parte dos dias
              <span className="soft" style={{ display: "block", fontSize: "0.76rem" }}>
                Quando o motivo não cobre o período todo. Os dias escolhidos saem deste lançamento e vão ao DP num
                lançamento à parte. <strong>Abonados</strong>: a empresa perdoa as horas. <strong>Compensados</strong>: as
                horas viram débito no banco de horas. Nos dois casos não são descontados na folha, não pesam na
                remuneração variável e, depois de aprovados, aparecem em Abonos e compensações.
              </span>
            </span>
          </label>
          {c.abonoParcial && (
            <>
              <div style={{ display: "flex", gap: "1.1rem", flexWrap: "wrap", paddingLeft: "1.4rem" }}>
                {(["abono", "compensacao"] as Tratamento[]).map((t) => (
                  <label key={t} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.84rem", cursor: "pointer" }}>
                    <input
                      type="radio" name={`parte-tratamento-${linha?.id ?? "novo"}`} checked={c.parteTratamento === t}
                      onChange={() => setC((x) => ({ ...x, parteTratamento: t }))}
                    />
                    {t === "abono" ? "Abonar" : "Compensar no banco de horas"}
                  </label>
                ))}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 170px))", gap: "0.8rem", paddingLeft: "1.4rem" }}>
                <div>
                  <label className="label">{palavras.Inf} de <span style={{ color: "var(--mh-danger)" }}>*</span></label>
                  <input
                    type="date" className="input" value={c.abonoInicio} min={c.startDate} max={c.endDate}
                    onChange={(e) => setC((x) => ({ ...x, abonoInicio: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label">Até <span style={{ color: "var(--mh-danger)" }}>*</span></label>
                  <input
                    type="date" className="input" value={c.abonoFim} min={c.startDate} max={c.endDate}
                    onChange={(e) => setC((x) => ({ ...x, abonoFim: e.target.value }))}
                  />
                </div>
              </div>
              {!c.abonoInicio || !c.abonoFim ? (
                <p className="soft" style={{ fontSize: "0.8rem", margin: "0 0 0 1.4rem" }}>
                  Informe de que dia até que dia {c.parteTratamento === "abono" ? "a empresa abona" : "o colaborador compensa"}: os primeiros ou os últimos dias do período.
                </p>
              ) : abono && "erro" in abono ? (
                <p style={{ fontSize: "0.8rem", margin: "0 0 0 1.4rem", color: "var(--mh-danger)" }}>{abono.erro}</p>
              ) : abonoOk ? (
                <p style={{ fontSize: "0.8rem", margin: "0 0 0 1.4rem", background: "var(--surface-2)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
                  {(() => {
                    const resto = diasDoPeriodo(abonoOk.restoIni, abonoOk.restoFim) ?? 0;
                    return (
                      <>
                        Fica como {tipo?.name ?? "o motivo"}: <strong>{intervalo([abonoOk.restoIni, abonoOk.restoFim])} ({resto} dia{resto === 1 ? "" : "s"})</strong>.
                        {" "}{palavras.Parts} à parte: <strong>{intervalo([c.abonoInicio, c.abonoFim])} ({abonoOk.dias} dia{abonoOk.dias === 1 ? "" : "s"})</strong>.
                      </>
                    );
                  })()}
                </p>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* A ausência de horas vale para QUALQUER motivo: no atestado ela é o
          meio período no consultório; na falta, é o horário que a folha vai
          descontar. Por isso ela mora aqui, e não no bloco clínico. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.8rem", alignItems: "end" }}>
        {!semTermino && (c.emHoras || (diasNoDocumento ?? 1) <= 1) && (
          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.82rem", cursor: "pointer", gridColumn: "span 2" }}>
            <input
              type="checkbox" className="mh-switch" role="switch" checked={c.emHoras}
              onChange={(e) => {
                const emHoras = e.target.checked;
                // o horário fica guardado ao desmarcar: se o atestado tiver mais
                // dias, ele vira o horário do primeiro dia parcial
                setC((x) => ({ ...x, emHoras, endDate: emHoras ? x.startDate : x.endDate }));
              }}
            />
            O colaborador trabalhou parte do dia (chegou atrasado ou saiu mais cedo)
          </label>
        )}
        {c.emHoras && (
          <>
            <div>
              <label className="label">Ausente das <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              <input
                type="time" className="input" value={c.horaInicio}
                onChange={(e) => setC((x) => ({ ...x, horaInicio: e.target.value }))}
              />
            </div>
            <div>
              <label className="label">Até <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              <input
                type="time" className="input" value={c.horaFim}
                onChange={(e) => setC((x) => ({ ...x, horaFim: e.target.value }))}
              />
            </div>
          </>
        )}
        {/* Abono x compensação (LUIZ, 27/11/2026): os dois não descontam na
            folha nem pesam na remuneração variável; a compensação vira débito
            no banco de horas. Só na falta: nos demais motivos o motivo já diz. */}
        {tipo?.kind === "falta" && !tipo.abono && !tipo.compensacao && (
          <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            <span className="label" style={{ margin: 0 }}>Na folha, esta falta</span>
            <div style={{ display: "flex", gap: "1.1rem", flexWrap: "wrap" }}>
              {([
                ["", "É descontada"],
                ["abono", "É abonada (o colaborador não repõe as horas)"],
                ["compensacao", "É compensada no banco de horas"],
              ] as ["" | Tratamento, string][]).map(([v, rotulo]) => (
                <label key={v || "desconta"} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input
                    type="radio" name={`tratamento-${linha?.id ?? "novo"}`} checked={(tratamentoEfetivo ?? "") === v}
                    onChange={() => setC((x) => ({ ...x, tratamento: v }))}
                  />
                  {rotulo}
                </label>
              ))}
            </div>
            {c.tratamento && (
              <span className="soft" style={{ fontSize: "0.76rem" }}>
                Fica registrada, não é descontada na folha, não pesa na remuneração variável e, depois de aprovada,
                aparece em Abonos e compensações para o DP lançar no ponto
                {c.tratamento === "compensacao" ? ", como débito no banco de horas." : "."}
              </span>
            )}
          </div>
        )}
        {/* Atestado em horas (LUIZ, 09/12/2026): a empresa decide se as horas do
            atestado são abonadas, descontadas ou compensadas. Atestado de dias
            inteiros segue abonado, como manda a lei. */}
        {atestadoEmHoras && (
          <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            <span className="label" style={{ margin: 0 }}>Na folha, estas horas</span>
            <div style={{ display: "flex", gap: "1.1rem", flexWrap: "wrap" }}>
              {([
                ["", "São abonadas (o atestado cobre)"],
                ["desconto", "São descontadas"],
                ["compensacao", "São compensadas no banco de horas"],
              ] as ["" | "desconto" | "compensacao", string][]).map(([v, rotulo]) => (
                <label key={v || "abonado"} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input
                    type="radio" name={`tratamento-atestado-${linha?.id ?? "novo"}`}
                    checked={(tratamentoDoAtestado ?? "") === v}
                    onChange={() => setC((x) => ({ ...x, tratamento: v }))}
                  />
                  {rotulo}
                </label>
              ))}
            </div>
            <span className="soft" style={{ fontSize: "0.76rem" }}>
              {tratamentoDoAtestado === "desconto"
                ? "As horas saem no relatório do DP como desconto na folha."
                : tratamentoDoAtestado === "compensacao"
                  ? "Não desconta. Depois de aprovado, aparece em Abonos e compensações para o DP lançar o débito no banco de horas."
                  : "Não desconta e o colaborador não repõe as horas."}
            </span>
          </div>
        )}
      </div>
      {c.emHoras && <ContaDasHoras dia={c.startDate} inicio={c.horaInicio} fim={c.horaFim} />}

      {c.emHoras && atestadoEmHoras && (
        <p className="soft" style={{ fontSize: "0.78rem", margin: 0, background: "var(--surface-2)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
          Informe o horário coberto pelo atestado, em que ele <strong>não trabalhou</strong>. Ex.: consulta das 08:00
          às 10:00. Ausência de horas não entra no cálculo da remuneração variável: ela sai no relatório do DP, com o
          horário e o que fazer na folha.
        </p>
      )}
      {c.emHoras && !atestadoEmHoras && (
        <p className="soft" style={{ fontSize: "0.78rem", margin: 0, background: "var(--surface-2)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
          Informe o horário em que ele <strong>não trabalhou</strong>: é esse período que será
          descontado. Ex.: turno das 08:00 às 17:00 e chegou às 10:00, ausente das 08:00 às 10:00.
          Se passar da meia-noite, o Até é do dia seguinte. Ausência de horas não entra no cálculo da remuneração variável: ela sai no relatório do
          DP, com o horário, para o desconto ser feito na folha.
        </p>
      )}

      {/* O alerta legal mais importante do processo: passando de 15 dias, quem
          paga do 16º em diante é o INSS. */}
      {inss?.atinge && (
        <p style={{ fontSize: "0.8rem", margin: 0, color: "var(--mh-warning)", background: "var(--mh-warning-soft)", padding: "0.6rem 0.7rem", borderRadius: 8 }}>
          <strong>Atenção: {inss.dias} dias de atestado.</strong>{" "}
          {inss.motivo === "mesma_doenca"
            ? "São períodos da mesma doença dentro de 60 dias, que a lei manda somar."
            : "São períodos contínuos, que a lei manda somar."}{" "}
          A empresa paga os 15 primeiros dias; do 16º em diante o pagamento é do INSS. Encaminhe o
          colaborador para a perícia.
        </p>
      )}

      {/* O efeito na remuneração variável é POLÍTICA do tipo, definida em
          Configurações, e não escolha de quem lança: se cada gestor marcasse
          por conta, o mesmo atestado descontaria numa equipe e não na outra.
          Aqui a tela só INFORMA o que vai acontecer. */}
      {tipo && (
        <p className="soft" style={{ fontSize: "0.78rem", margin: 0, background: "var(--surface-2)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
          {tratamentoEfetivo
            // abono e compensação não pesam nem reduzem férias (LUIZ, 27/11/2026)
            ? <>Efeito na remuneração variável: <strong>nenhum</strong>. {tratamentoEfetivo === "abono" ? "Abonada" : "Compensada"}, a ausência não pesa na remuneração variável nem reduz os dias de férias.</>
            : kindsComRedutor.includes(tipo.kind)
            ? <>Efeito na remuneração variável: este motivo já entra no <strong>redutor por faixa de dias</strong> configurado em Remuneração variável. Para não descontar duas vezes o mesmo dia, os dias do período não são descontados de novo na proporcionalidade.</>
            : tipo.discountsRvDefault
              ? <>Efeito na remuneração variável: os dias do período <strong>descontam proporcionalmente</strong> o valor do mês, conforme definido para este tipo em Configurações.</>
              : <>Efeito na remuneração variável: <strong>nenhum</strong>, conforme definido para este tipo em Configurações.</>}
        </p>
      )}

      {tipo?.requiresMedical && (
        <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", background: "var(--surface-2)", padding: "0.9rem" }}>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", marginBottom: "0.3rem", flexWrap: "wrap" }}>
            <Stethoscope size={15} />
            <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>Dados do atestado</span>
            {/* leitura com IA: opcional, quem quiser preenche à mão (LUIZ, 11/11/2026) */}
            <button
              type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }}
              disabled={lendoIA || pendente || arquivoSubiu}
              title="Lê a foto ou o PDF do atestado e preenche o que conseguir. Confira tudo depois."
              onClick={() => lerComIA()}
            >
              <Sparkles size={14} aria-hidden />
              {lendoIA ? "Lendo o atestado…" : temArquivoParaIA ? "Preencher com IA" : "Preencher com IA pela foto"}
            </button>
            <input
              ref={seletorIA} type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) escolherParaIA(f); e.target.value = ""; }}
            />
          </div>
          <p className="soft" style={{ fontSize: "0.74rem", margin: "0 0 0.7rem" }}>
            Ficam guardados à parte, com acesso restrito a você e ao DP. Não saem em e-mail, não
            entram na planilha exportada e não aparecem em Logs do sistema. O &quot;Preencher com IA&quot;
            é opcional: ele envia a foto ou o PDF do atestado à OpenAI só para a leitura, e só preenche
            o que três leituras confirmarem; o que ficar em dúvida fica em branco
            {temArquivoParaIA ? "" : ". A foto escolhida vira também o documento comprobatório"}.
          </p>

          {usouIA && (
            <div role="alert" style={{
              display: "flex", gap: "0.65rem", alignItems: "flex-start", margin: "0 0 0.8rem", padding: "0.75rem 0.9rem",
              borderRadius: 10, border: "2px solid var(--mh-warning)",
              background: "color-mix(in srgb, var(--mh-warning) 22%, var(--surface))", color: "var(--mh-text-1)",
            }}>
              <AlertTriangle size={22} aria-hidden style={{ color: "var(--mh-warning)", flexShrink: 0, marginTop: 1 }} />
              <div style={{ fontSize: "0.82rem", lineHeight: 1.45 }}>
                <strong style={{ display: "block", fontSize: "0.9rem" }}>Revise os dados antes de enviar</strong>
                Os campos marcados com IA foram preenchidos por leitura com inteligência artificial, que
                pode errar. Confira cada um com o atestado e corrija o que estiver diferente.
                <strong style={{ display: "block", marginTop: "0.3rem" }}>
                  A responsabilidade pelo preenchimento continua sendo sua.
                </strong>
              </div>
            </div>
          )}
          {avisoIA && (
            <p style={{ fontSize: "0.8rem", margin: "0 0 0.8rem", color: "var(--mh-warning)", fontWeight: 600 }}>{avisoIA}</p>
          )}
          <div style={{ display: "flex", gap: "1.2rem", flexWrap: "wrap", marginBottom: "0.8rem" }}>
            <div>
              <label className="label">Tipo de atestado <span style={{ color: "var(--mh-danger)" }}>*</span>{marcaIA("tipoAtestado")}</label>
              <div style={{ display: "flex", gap: "1rem", alignItems: "center", height: 34 }}>
                {[["medico", "Médico"], ["odontologico", "Odontológico"]].map(([v, r]) => (
                  <label key={v} style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", cursor: "pointer" }}>
                    <input
                      type="radio" name={`tipo-atestado-${linha?.id ?? "novo"}`} value={v}
                      checked={c.tipoAtestado === v}
                      onChange={() => { setC((x) => ({ ...x, tipoAtestado: v })); revisado("tipoAtestado"); }}
                    />
                    {r}
                  </label>
                ))}
              </div>
            </div>
            {/* O caso que gera CAT. Fica no lançamento (e não no dado clínico)
                porque é fato trabalhista: sai no relatório e no indicador. */}
            <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.82rem", cursor: "pointer", alignSelf: "end", height: 34 }}>
              <input
                type="checkbox" className="mh-switch" role="switch" checked={c.acidenteTrabalho}
                onChange={(e) => setC((x) => ({ ...x, acidenteTrabalho: e.target.checked }))}
              />
              Acidente de trabalho ou de trajeto
            </label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.8rem" }}>
            <div>
              <label className="label">CID{marcaIA("cid")}</label>
              <BuscaCid
                code={c.cid}
                destaque={doIA("cid")}
                onEscolha={(code, descricao) => { setC((x) => ({ ...x, cid: code, cidDescricao: descricao })); revisado("cid"); }}
              />
            </div>
            <div style={{ gridColumn: "span 2", minWidth: 0 }}>
              <label className="label">Descrição do CID</label>
              {/* Vem da tabela oficial junto com o código; digitada, ela chegava
                  errada ao DP ("gripe" onde o documento diz outra coisa). */}
              <div className="input" style={{ background: "var(--surface-2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.cidDescricao || undefined}>
                {c.cidDescricao || <span className="soft">Preenchida ao escolher o CID</span>}
              </div>
            </div>
            {tipo?.requiresCompanion && (
              <div style={{ gridColumn: "span 2", minWidth: 0 }}>
                <label className="label">Acompanhado (quem foi acompanhado) <span style={{ color: "var(--mh-danger)" }}>*</span>{marcaIA("acompanhado")}</label>
                <input
                  className="input" value={c.acompanhado} placeholder="Ex.: filho, Pedro, 4 anos" style={bordaIA("acompanhado")}
                  onChange={(e) => { setC((x) => ({ ...x, acompanhado: e.target.value })); revisado("acompanhado"); }}
                />
              </div>
            )}
            <div style={{ gridColumn: "span 2", minWidth: 0 }}>
              <label className="label">Profissional <span style={{ color: "var(--mh-danger)" }}>*</span>{marcaIA("medico")}</label>
              <input
                className="input" value={c.medico} placeholder="Dra. Marina Alves" style={bordaIA("medico")}
                onChange={(e) => { setC((x) => ({ ...x, medico: e.target.value })); revisado("medico"); }}
              />
            </div>
            <div>
              <label className="label">CRM ou registro <span style={{ color: "var(--mh-danger)" }}>*</span>{marcaIA("crm")}</label>
              <input
                className="input" value={c.crm} placeholder="CRM-BA 12345" style={bordaIA("crm")}
                onChange={(e) => { setC((x) => ({ ...x, crm: e.target.value })); revisado("crm"); }}
              />
            </div>
            <div style={{ gridColumn: "span 2", minWidth: 0 }}>
              <label className="label">Hospital, clínica ou local{marcaIA("local")}</label>
              <input
                className="input" value={c.local} placeholder="Hospital Santa Izabel" style={bordaIA("local")}
                onChange={(e) => { setC((x) => ({ ...x, local: e.target.value })); revisado("local"); }}
              />
            </div>
            <div>
              <label className="label">Emitido em <span style={{ color: "var(--mh-danger)" }}>*</span>{marcaIA("emitidoEm")}</label>
              <input
                type="date" className="input" value={c.emitidoEm} style={bordaIA("emitidoEm")}
                onChange={(e) => { setC((x) => ({ ...x, emitidoEm: e.target.value })); revisado("emitidoEm"); }}
              />
            </div>
          </div>
        </div>
      )}

      {/* O anexo aparece para QUALQUER tipo: uma falta pode ter o print da
          conversa em que o colaborador a assume. O que o catálogo controla é a
          obrigatoriedade, não a possibilidade. */}
      {pedeTipoDocumento && (
        <div>
          <label className="label">Tipo de documento <span style={{ color: "var(--mh-danger)" }}>*</span></label>
          <div style={{ display: "flex", gap: "1rem", alignItems: "center", minHeight: 34, flexWrap: "wrap" }}>
            {[["medico", "Médico"], ["pericia_inss", "Perícia INSS"]].map(([v, r]) => (
              <label key={v} style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="radio" name={`tipo-documento-${linha?.id ?? "novo"}`} value={v}
                  checked={c.tipoDocumento === v}
                  onChange={() => setC((x) => ({ ...x, tipoDocumento: v }))}
                />
                {r}
              </label>
            ))}
          </div>
        </div>
      )}

      {linha ? (
        <Anexo
          linha={linha}
          obrigatorio={Boolean(tipo?.requiresDocument)}
          temDoc={temDoc}
          onMudou={(v) => setTemDoc(v)}
          onErro={onErro}
          onAbrir={onAbrirDocumento}
          onBaixar={onBaixarDocumento}
          // o nome segue o que está NA TELA (motivo e tipo podem ter mudado agora)
          nomeBaixar={linha.docPath ? nomeParaBaixar({
            kind: tipo?.kind ?? null,
            tipoDocumento: tipo?.requiresMedical ? c.tipoAtestado : pedeTipoDocumento ? c.tipoDocumento : null,
            emHoras: c.emHoras,
            inicio: c.startDate || null,
            original: linha.docFilename,
            caminho: linha.docPath,
          }) : ""}
        />
      ) : (
        <AnexoNoEnvio obrigatorio={Boolean(tipo?.requiresDocument)} arquivo={arquivo} onArquivo={setArquivo} travado={arquivoSubiu} />
      )}

      <div>
        <label className="label">Observação</label>
        <textarea
          className="input" rows={2} value={c.note}
          placeholder="O que o DP precisa saber para conferir."
          onChange={(e) => setC((x) => ({ ...x, note: e.target.value }))}
        />
        <p className="soft" style={{ fontSize: "0.78rem", margin: "0.35rem 0 0" }}>
          Este texto vai no e-mail a todos os destinatários do comunicado. Não inclua CPF, CID nem diagnóstico.
        </p>
      </div>

      {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {/* no lançamento novo não há rascunho: quem ainda não tem tudo usa o outro caminho */}
        {!ehNovo && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={() => salvar()}>
            {pendente ? "Salvando…" : "Salvar sem enviar"}
          </button>
        )}
        <button
          type="button" className="btn btn-primary btn-sm"
          disabled={pendente || !userId || Boolean(conferencia?.bloqueia) || (Boolean(tipo?.requiresDocument) && !docOk)}
          title={conferencia?.bloqueia ? "O período cruza com o que já está lançado: ajuste as datas"
            : tipo?.requiresDocument && !docOk ? "Anexe o documento primeiro" : undefined}
          onClick={enviar}
        >
          <Send size={15} /> {pendente && ehNovo ? "Enviando…" : ehNovo ? "Lançar e enviar ao DP" : "Enviar ao DP"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onFechar}>{ehNovo ? "Cancelar" : "Fechar"}</button>
      </div>

      <p className="soft" style={{ fontSize: "0.75rem", margin: 0 }}>
        Enquanto o DP não aprovar, este lançamento não conta como ausência e não altera
        remuneração variável.
      </p>
    </>
  );
}

function Anexo({
  linha, obrigatorio, temDoc, onMudou, onErro, onAbrir, onBaixar, nomeBaixar,
}: {
  linha: AbsenteismoRow;
  obrigatorio: boolean;
  temDoc: boolean;
  onMudou: (v: boolean) => void;
  onErro: (m: string) => void;
  onAbrir: (path: string) => void;
  onBaixar: (path: string, nome: string) => void;
  /** ATD_2026_11_16.pdf e afins; ver `nomeParaBaixar` */
  nomeBaixar: string;
}) {
  const [enviando, iniciar] = useTransition();
  const [nome, setNome] = useState(linha.docFilename);
  const troca = useRef<HTMLInputElement>(null);
  // Atestado já enviado ao DP não fica sem documento (o banco recusa): o
  // anexo errado se corrige trocando o arquivo, num passo só (LUIZ, 09/12/2026).
  // Remover só quando o documento é opcional ou o lançamento ainda está em aberto.
  const podeRemover = !obrigatorio || linha.status === "aberto";

  const subir = (file: File) => {
    onErro("");
    iniciar(async () => {
      const r = await anexarDocumento(linha.id, file);
      if (r.error) { onErro(r.error); return; }
      setNome(file.name);
      onMudou(true);
    });
  };

  const remover = () => {
    const fd = new FormData();
    fd.set("id", linha.id);
    iniciar(async () => {
      const r = await removerDocumentoAbsenteismo(fd);
      if (r.error) { onErro(r.error); return; }
      onMudou(false);
    });
  };

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", padding: "0.75rem" }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.3rem" }}>
        Documento comprobatório
        {obrigatorio
          ? <span style={{ color: "var(--mh-danger)" }}> *</span>
          : <span className="soft" style={{ fontWeight: 400 }}> (opcional)</span>}
      </div>
      <p className="soft" style={{ fontSize: "0.75rem", margin: "0 0 0.6rem" }}>
        O atestado digitalizado ou, no caso de falta, um comprovante como o print da conversa em
        que o colaborador confirma. PDF ou foto, até 10 MB. Fica em área restrita, e só quem pode
        ver este lançamento consegue abrir.
      </p>
      {temDoc && linha.docPath ? (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAbrir(linha.docPath as string)}>
            <Paperclip size={15} /> {nome ?? "Ver documento"}
          </button>
          <button
            type="button" className="btn btn-ghost btn-sm" title={`Baixar como ${nomeBaixar}`}
            onClick={() => onBaixar(linha.docPath as string, nomeBaixar)}
          >
            <Download size={15} /> Baixar
          </button>
          <input
            ref={troca} type="file" hidden accept="application/pdf,image/*"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) subir(f); e.target.value = ""; }}
          />
          <button type="button" className="btn btn-ghost btn-sm" disabled={enviando} onClick={() => troca.current?.click()}
            title="Escolher outro arquivo no lugar deste">
            <RefreshCw size={15} /> Trocar arquivo
          </button>
          {podeRemover && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={enviando} onClick={remover}>
              Remover
            </button>
          )}
        </div>
      ) : (
        <input
          type="file" className="input" disabled={enviando}
          accept="application/pdf,image/*"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) subir(f); e.target.value = ""; }}
        />
      )}
      {enviando && <p className="soft" style={{ fontSize: "0.75rem", margin: "0.4rem 0 0" }}>Enviando…</p>}
    </div>
  );
}

/**
 * O anexo do lançamento novo: o arquivo fica na tela e sobe no envio, depois que
 * o lançamento existe (o armazenamento é por lançamento).
 */
function AnexoNoEnvio({ obrigatorio, arquivo, onArquivo, travado }: {
  obrigatorio: boolean;
  arquivo: File | null;
  onArquivo: (f: File | null) => void;
  /** já subiu (envio que falhou depois): não troca mais */
  travado: boolean;
}) {
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", padding: "0.75rem" }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.3rem" }}>
        Documento comprobatório
        {obrigatorio
          ? <span style={{ color: "var(--mh-danger)" }}> *</span>
          : <span className="soft" style={{ fontWeight: 400 }}> (opcional)</span>}
      </div>
      <p className="soft" style={{ fontSize: "0.75rem", margin: "0 0 0.6rem" }}>
        O atestado digitalizado ou, no caso de falta, um comprovante como o print da conversa em
        que o colaborador confirma. PDF ou foto, até 10 MB. Sobe junto com o envio e fica em área
        restrita.
      </p>
      {arquivo ? (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem" }}>
            <Paperclip size={15} aria-hidden /> {arquivo.name}
          </span>
          {!travado && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onArquivo(null)}>Remover</button>
          )}
        </div>
      ) : (
        <input
          type="file" className="input" accept="application/pdf,image/*"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onArquivo(f); e.target.value = ""; }}
        />
      )}
    </div>
  );
}

/** O que muda no texto entre a falta e o afastamento sem término. */
const TEXTO_SEM_TERMINO = {
  falta: {
    titulo: "Falta sem término",
    segue: "Conta como falta todos os dias até ser encerrada. Quando a situação se resolver, informe o último dia de falta. O desligamento do colaborador encerra sozinho, na data dele.",
    encerrada: "A falta já foi encerrada. Corrija a data se ela estiver errada, ou reabra se a pessoa segue faltando.",
    campo: "Último dia de falta",
    encerrar: "Encerrar as faltas",
    reabrir: "Reabrir (segue faltando)",
  },
  afastamento: {
    titulo: "Afastamento sem data de término",
    segue: "Conta como afastado todos os dias até o término ser informado. Quando o INSS disser a data, informe aqui o último dia do afastamento, que pode ser no futuro. O desligamento do colaborador encerra sozinho, na data dele.",
    encerrada: "O término já foi informado. Corrija a data se o INSS prorrogou, ou volte para sem término se ele prorrogou e não disse até quando.",
    campo: "Último dia do afastamento",
    encerrar: "Informar o término",
    reabrir: "Voltar para sem término",
  },
} as const;

/**
 * Encerrar, corrigir ou reabrir o que foi lançado sem término. Só o DP. A falta
 * (LUIZ, 17/11/2026) encerra com um dia até hoje; o afastamento (LUIZ,
 * 14/12/2026) pode ter o término no futuro, e enquanto segue tem o dia de
 * conferir de novo no INSS.
 *
 * Informar o término manda o comunicado. Depois dá para corrigir a data ou
 * reabrir, por exemplo quando o desligamento foi lançado errado.
 */
function EncerrarSemTermino({ linha, onErro }: { linha: AbsenteismoRow; onErro: (m: string) => void }) {
  const afastamento = linha.kind === "afastamento";
  const texto = TEXTO_SEM_TERMINO[afastamento ? "afastamento" : "falta"];
  const segue = linha.endDate === SEM_RETORNO;
  const [corrigindo, setCorrigindo] = useState(false);
  // no afastamento o dia começa em branco: "hoje" quase nunca é o término
  const [dia, setDia] = useState(segue ? (afastamento ? "" : hoje()) : linha.endDate ?? hoje());
  const [rever, setRever] = useState(linha.reverEm ?? "");
  const [pendente, iniciar] = useTransition();
  const inicio = linha.ausenciaInicio ?? linha.startDate ?? undefined;
  const nome = linha.fullName ?? "colaborador";

  const aplicar = async (ultimoDia: string | null) => {
    if (ultimoDia !== null && !ultimoDia) { onErro(`Informe o ${texto.campo.toLowerCase()}.`); return; }
    const ok = await confirmDialog(ultimoDia === null
      ? {
          title: afastamento ? "Voltar para sem término" : "Reabrir a falta",
          confirmLabel: afastamento ? "Voltar" : "Reabrir",
          message: afastamento
            ? `O afastamento de ${nome} volta a seguir sem data de término. Confira depois o dia de conferir no INSS.`
            : `A falta de ${nome} volta a seguir sem data de término e a contar até hoje.`,
        }
      : {
          title: segue ? texto.encerrar : "Corrigir o término",
          confirmLabel: segue ? (afastamento ? "Informar" : "Encerrar") : "Corrigir",
          message: `${texto.campo} de ${nome}: ${formatDate(ultimoDia)}. Os destinatários de sempre recebem o comunicado ${afastamento ? "com o término" : "de encerramento"}.`,
        });
    if (!ok) return;
    onErro("");
    iniciar(async () => {
      const r = await encerrarSemTermino({ id: linha.id, ultimoDia, afastamento });
      if (r.error) { onErro(r.error); return; }
      if (r.warning) toast.warning(r.warning);
      else if (r.message) toast.success(r.message);
      setCorrigindo(false);
    });
  };

  const salvarRevisao = () => {
    if (!rever || rever <= hoje()) { onErro("O dia de conferir no INSS precisa ser depois de hoje."); return; }
    onErro("");
    iniciar(async () => {
      const r = await marcarRevisaoDoAfastamento({ id: linha.id, data: rever });
      if (r.error) { onErro(r.error); return; }
      if (r.message) toast.success(r.message);
    });
  };

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>{texto.titulo}</div>
      <p className="soft" style={{ fontSize: "0.78rem", margin: 0 }}>{segue ? texto.segue : texto.encerrada}</p>
      {segue || corrigindo ? (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label className="label" htmlFor={`ultimo-dia-${linha.id}`}>{texto.campo}</label>
            <input
              id={`ultimo-dia-${linha.id}`} type="date" className="input" value={dia}
              min={inicio} max={afastamento ? undefined : hoje()} onChange={(e) => setDia(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-primary btn-sm" disabled={pendente} onClick={() => aplicar(dia)}>
            {segue ? texto.encerrar : "Salvar término"}
          </button>
          {!segue && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={() => setCorrigindo(false)}>
              Cancelar
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={() => setCorrigindo(true)}>
            Corrigir término
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={() => aplicar(null)}>
            {texto.reabrir}
          </button>
        </div>
      )}
      {afastamento && segue && (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap", borderTop: "1px solid var(--border)", paddingTop: "0.6rem" }}>
          <div>
            <label className="label" htmlFor={`rever-em-${linha.id}`}>Conferir no INSS em</label>
            <input
              id={`rever-em-${linha.id}`} type="date" className="input" value={rever}
              min={maisDias(hoje(), 1)} onChange={(e) => setRever(e.target.value)}
            />
          </div>
          <button
            type="button" className="btn btn-ghost btn-sm" disabled={pendente || !rever || rever === linha.reverEm}
            onClick={salvarRevisao}
          >
            Mudar o dia
          </button>
          <span className="soft" style={{ flex: "1 1 180px", fontSize: "0.76rem" }}>
            O DP é avisado nesse dia e, sem resposta, de novo a cada 7 dias.
          </span>
        </div>
      )}
    </div>
  );
}

/** A ficha completa, com a decisão do DP quando for o caso. */
function Ficha({
  linha, cruzamento, kindsComRedutor, podeDecidir, podeCancelarAprovado, podeCancelarProprio, podeReenviar, erro, onErro, onAbrirDocumento, onBaixarDocumento, onEfetivar, onFechar,
  historicoPonto = null,
}: {
  linha: AbsenteismoRow;
  /** por que este lançamento, que está na fila, não pode ser aprovado */
  cruzamento?: Cruzamento;
  /** as marcas no ponto deste lançamento; nulo = quem olha não vê a aba do ponto */
  historicoPonto?: EventoPonto[] | null;
  kindsComRedutor: Enums<"absence_kind">[];
  podeDecidir: boolean;
  podeCancelarAprovado: boolean;
  podeCancelarProprio: boolean;
  /** quem age no lançamento; a Área de Gente só lê */
  podeReenviar: boolean;
  erro: string;
  onErro: (m: string) => void;
  onAbrirDocumento: (path: string) => void;
  onBaixarDocumento: (path: string, nome: string) => void;
  /** presente quando o lançamento ainda pode ser efetivado por quem está olhando */
  onEfetivar?: () => void;
  onFechar: () => void;
}) {
  const [medico, setMedico] = useState<AtestadoLido | null>(null);
  const [verMedico, setVerMedico] = useState(false);
  // ATD_/ATH_/PERÍCIA_INSS_ + início do documento (LUIZ, 17/11/2026)
  const nomeBaixar = linha.docPath ? nomeParaBaixar({
    kind: linha.kind,
    tipoDocumento: linha.certificateKind,
    emHoras: linha.partialDay,
    inicio: linha.startDate ?? linha.occurredOn,
    original: linha.docFilename,
    caminho: linha.docPath,
  }) : "";
  const [motivo, setMotivo] = useState("");
  // separado de `erro` porque o reenvio bem-sucedido é notícia boa, e notícia
  // boa em vermelho faz a pessoa achar que quebrou
  const [avisoEmail, setAvisoEmail] = useState("");
  const [pendente, iniciar] = useTransition();

  const abrirMedico = async () => {
    setVerMedico(true);
    if (!medico) setMedico(await getAtestado(linha.id));
  };

  // CPF só no "Ver" (LUIZ, 12/11/2026): vem por RPC com a guarda de quem vê o
  // lançamento, porque o CPF não é legível direto da tabela de perfis
  const [cpf, setCpf] = useState<{ id: string; valor: string | null } | null>(null);
  useEffect(() => {
    let vivo = true;
    getCpfDoLancamento(linha.id).then((v) => { if (vivo) setCpf({ id: linha.id, valor: v }); });
    return () => { vivo = false; };
  }, [linha.id]);
  const cpfDaLinha = cpf?.id === linha.id ? cpf.valor : undefined;

  const decidir = (aprovar: boolean) => {
    onErro("");
    const fd = new FormData();
    fd.set("id", linha.id);
    fd.set("aprovar", aprovar ? "1" : "0");
    fd.set("nota", motivo);
    iniciar(async () => {
      const r = await decidirAbsenteismo(fd);
      if (r.error) { onErro(r.error); return; }
      onFechar();
    });
  };

  // remover o documento direto da ficha (LUIZ, 18/11/2026: atestado de outra
  // pessoa anexado por engano, e o Remover só existia dentro do Efetivar). Vale
  // para quem pode efetivar; o servidor confere de novo (recusaDoAnexo)
  const removerDocumento = async () => {
    const ok = await confirmDialog({
      title: "Remover o documento",
      tone: "danger",
      confirmLabel: "Remover",
      message: `Remover ${linha.docFilename ? `"${linha.docFilename}"` : "o documento"} deste lançamento? O arquivo é apagado e não volta. Se ainda for usar, baixe antes.`,
    });
    if (!ok) return;
    onErro("");
    const fd = new FormData();
    fd.set("id", linha.id);
    iniciar(async () => {
      const r = await removerDocumentoAbsenteismo(fd);
      if (r.error) { onErro(r.error); return; }
      toast.success("Documento removido.");
    });
  };

  // trocar o documento direto da ficha (LUIZ, 09/12/2026): atestado reprovado
  // não pode ficar sem documento, então o anexo errado se corrige trocando
  const trocaDoc = useRef<HTMLInputElement>(null);
  const trocarDocumento = (file: File) => {
    onErro("");
    iniciar(async () => {
      const r = await anexarDocumento(linha.id, file);
      if (r.error) { onErro(r.error); return; }
      toast.success("Documento trocado.");
    });
  };
  const podeRemoverDoc = !linha.requiresDocument || linha.status === "aberto";

  const aprovar = async () => {
    const ok = await confirmDialog({
      title: "Aprovar absenteísmo",
      confirmLabel: "Aprovar",
      message: `Aprovar ${(linha.typeName ?? "a ausência").toLowerCase()} de ${linha.fullName ?? "colaborador"}? A partir daqui ela passa a valer e entra no cálculo da remuneração variável do período.`,
    });
    if (ok) decidir(true);
  };

  const reprovar = () => {
    if (!motivo.trim()) { onErro("Informe o motivo da reprovação."); return; }
    decidir(false);
  };

  const cancelar = async () => {
    if (!motivo.trim()) { onErro("Informe o motivo do cancelamento."); return; }
    const ok = await confirmDialog({
      title: "Cancelar lançamento",
      tone: "danger",
      confirmLabel: "Cancelar o lançamento",
      message: linha.status === "aprovado"
        ? `Cancelar ${(linha.typeName ?? "a ausência").toLowerCase()} de ${linha.fullName ?? "colaborador"}? Ela deixa de contar para a remuneração variável, e o lançamento fica registrado como cancelado.${
            linha.emailStatus === "sent" ? " Quem recebeu o comunicado recebe um e-mail para desconsiderá-lo, com o motivo do cancelamento." : ""}`
        : linha.status === "aberto" && linha.emailStatus === "sent"
          ? "O lançamento fica registrado como cancelado, e quem recebeu o comunicado recebe um e-mail pedindo para desconsiderá-lo."
          : "O lançamento fica registrado como cancelado.",
    });
    if (!ok) return;
    onErro("");
    const fd = new FormData();
    fd.set("id", linha.id);
    fd.set("nota", motivo);
    iniciar(async () => {
      const r = await cancelarAbsenteismo(fd);
      if (r.error) { onErro(r.error); return; }
      if (r.warning) toast.warning(r.warning);
      else if (r.message) toast.success(r.message);
      onFechar();
    });
  };

  const decidindo = podeDecidir && linha.status === "pendente";
  // a importação entra sem anexo: o DP anexa o atestado depois (LUIZ, 17/11/2026)
  const anexandoImportado = podeDecidir && linha.importado && linha.status === "aprovado";
  const cancelandoAprovado = podeCancelarAprovado && linha.status === "aprovado";
  const cancelandoAberto = podeCancelarProprio && (linha.status === "aberto" || linha.status === "reprovado");

  return (
    <>
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        <Badge tone={ABSENTEISMO_STATUS_TONE[linha.status]}>{ABSENTEISMO_STATUS[linha.status]}</Badge>
        {/* abono e compensação têm comportamento Falta, mas "Falta sem
            justificativa" no topo da ficha enganava (LUIZ, 27/11/2026) */}
        {linha.waived && linha.kind === "falta"
          ? <Badge variant="quiet">{linha.tratamento === "compensacao" ? "Compensação" : "Abono"}</Badge>
          : linha.kind && <Badge variant="quiet" tone={ABSENCE_KIND_TONE[linha.kind]}>{ABSENCE_KIND_LABEL[linha.kind]}</Badge>}
      </div>

      <DetailSection title="Colaborador">
        <FieldGrid min={150}>
        <Campo rotulo="Colaborador" valor={linha.fullName} />
        <Campo rotulo="Matrícula" valor={linha.employeeCode} />
        <Campo rotulo="CPF" valor={cpfDaLinha === undefined ? "…" : cpfDaLinha ? formatCpf(cpfDaLinha) : null} />
        <Campo rotulo="Setor" valor={linha.departmentName} />
        <Campo rotulo="Subsetor" valor={linha.subdepartmentName} />
        <Campo rotulo="Função" valor={linha.positionName} />
        <Campo rotulo="Gestor imediato" valor={linha.managerName} />
        <Campo rotulo="Unidade" valor={linha.unitName} />
        <Campo rotulo="Dia" valor={formatDate(linha.occurredOn)} />
        {/* em aberto com "Continua ausente": os dias acumulados */}
        {linha.status === "aberto" && semComparecer(linha) && (
          <Campo rotulo="Sem comparecer" valor={`${intervalo([linha.occurredOn, linha.ausenteAte!])} (${semComparecer(linha)!.dias} dias)`} />
        )}
        </FieldGrid>
      </DetailSection>

      {linha.reasonNote && <Campo rotulo="O que se sabia no lançamento" valor={linha.reasonNote} />}

      <DetailSection title="A ausência">
        <FieldGrid min={150}>
        <Campo rotulo="Motivo" valor={linha.typeName} />
        <Campo
          rotulo={linha.primeiroDia === "integral" ? "Período" : "Período do atestado"}
          valor={linha.startDate && linha.endDate === SEM_RETORNO
            ? (() => {
                const d = diasDoPeriodo(linha.ausenciaInicio ?? linha.startDate, hoje()) ?? 0;
                return `Desde ${formatDate(linha.startDate)}, sem término (${d} dia${d === 1 ? "" : "s"} até hoje)`;
              })()
            : linha.startDate && linha.endDate ? `${formatDate(linha.startDate)} a ${formatDate(linha.endDate)}` : null}
        />
        {linha.faltaContinua && linha.endDate !== SEM_RETORNO && linha.endDate && (
          linha.kind === "afastamento" ? (
            <Campo
              rotulo="Lançado sem término"
              valor={linha.faltaEncerradaNoDesligamento
                ? `Encerrado no desligamento, em ${formatDate(linha.endDate)}`
                : `Término informado pelo DP: ${formatDate(linha.endDate)}`}
            />
          ) : (
            <Campo
              rotulo="Falta sem término"
              valor={linha.faltaEncerradaNoDesligamento
                ? `Encerrada no desligamento, em ${formatDate(linha.endDate)}`
                : `Encerrada pelo DP, último dia ${formatDate(linha.endDate)}`}
            />
          )
        )}
        {linha.reverEm && linha.endDate === SEM_RETORNO && (
          <Campo rotulo="Conferir no INSS em" valor={formatDate(linha.reverEm)} />
        )}
        {linha.primeiroDia !== "integral" && linha.startDate && linha.endDate && linha.ausenciaInicio && (
          <>
            <Campo
              rotulo="Primeiro dia"
              valor={linha.primeiroDia === "trabalhou"
                ? `Trabalhou normalmente em ${formatDate(linha.startDate)}`
                : `Trabalhou parte de ${formatDate(linha.startDate)}, ausente ${linha.hoursStart ? `das ${faixaDaAusencia(linha.hoursStart, linha.hoursEnd)}` : "(horário a informar)"}`}
            />
            <Campo
              rotulo="Ausência considerada"
              valor={(() => {
                const d = diasDoPeriodo(linha.ausenciaInicio!, linha.endDate!) ?? 0;
                return `${formatDate(linha.ausenciaInicio)} a ${formatDate(linha.endDate)} (${d} dia${d === 1 ? "" : "s"})`;
              })()}
            />
          </>
        )}
        <Campo
          rotulo="Efeito na RV"
          valor={efeitoNaRv({
            status: linha.status, kind: linha.kind, descontaRv: linha.discountsRv,
            abonada: linha.waived, horas: linha.partialDay,
          }, kindsComRedutor)}
        />
        {linha.kinship && <Campo rotulo="Parentesco do falecido" valor={linha.kinship} />}
        {linha.partialDay && (
          <Campo
            rotulo="Horário da ausência"
            valor={linha.hoursStart
              ? faixaDaAusencia(linha.hoursStart, linha.hoursEnd)
              : "Parcial, horário a confirmar"}
          />
        )}
        {linha.certificateKind && (
          <Campo
            rotulo={linha.kind === "afastamento" ? "Tipo de documento" : "Tipo de atestado"}
            valor={rotuloTipoDocumento(linha.certificateKind)}
          />
        )}
        {linha.workAccident && <Campo rotulo="Acidente de trabalho" valor="Sim" />}
        {linha.waived && linha.kind !== "atestado" && (
          <Campo
            rotulo="Abono ou compensação"
            valor={linha.tratamento === "compensacao" ? "Compensação no banco de horas" : "Abono"}
          />
        )}
        {linha.kind === "atestado" && linha.partialDay && (
          <Campo
            rotulo="Na folha"
            valor={linha.tratamento === "desconto" ? "Horas descontadas"
              : linha.tratamento === "compensacao" ? "Compensação no banco de horas" : "Horas abonadas pelo atestado"}
          />
        )}
        {linha.note && (
          <div style={{ gridColumn: "1 / -1" }}>
            <Campo rotulo="Observação" valor={linha.note} />
          </div>
        )}
        </FieldGrid>
      </DetailSection>

      {/* O dado clínico não vem na lista: quem quiser ver pede, e a leitura passa
          pela RPC que confere a alçada. */}
      {linha.requiresMedical && (
        <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", padding: "0.75rem" }}>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
            <span style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.85rem", fontWeight: 600 }}>
              <Stethoscope size={15} /> Dados do atestado
            </span>
            {!verMedico && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={abrirMedico}>Mostrar</button>
            )}
          </div>
          {verMedico && (
            <div style={{ marginTop: "0.7rem" }}>
            <FieldGrid min={150}>
              <Campo rotulo="CID" valor={medico?.cid ?? null} />
              <Campo rotulo="Descrição" valor={medico?.cidDescricao ?? null} />
              {medico?.acompanhado && <Campo rotulo="Acompanhado" valor={medico.acompanhado} />}
              <Campo rotulo="Profissional" valor={medico?.medico ?? null} />
              <Campo rotulo="CRM ou registro" valor={medico?.crm ?? null} />
              <Campo rotulo="Local" valor={medico?.local ?? null} />
              <Campo rotulo="Emitido em" valor={medico?.emitidoEm ? formatDate(medico.emitidoEm) : null} />
              <Campo rotulo="Dias de afastamento" valor={medico?.diasAfastamento?.toString() ?? null} />
            </FieldGrid>
            </div>
          )}
        </div>
      )}

      <DetailSection title="Trâmite">
        <FieldGrid min={150}>
        {linha.importado ? (
          <>
            {/* sem envio ao DP nem decisão: entrou aprovado pela importação de histórico */}
            <Campo rotulo="Origem" valor="Importação de histórico, sem comunicado" />
            <Campo rotulo="Importado por" valor={linha.createdByName} />
            <Campo rotulo="Importado em" valor={linha.decidedAt ? formatDate(linha.decidedAt) : null} />
          </>
        ) : (
          <>
            {linha.comunicadoImportado ? (
              <>
                {/* entrou em aberto pela importação de comunicados, no nome do gestor */}
                <Campo rotulo="Origem" valor="Comunicado importado, sem e-mail na importação" />
                <Campo rotulo="Importado por" valor={linha.importadoPorName} />
                <Campo rotulo="Com o gestor" valor={linha.createdByName} />
              </>
            ) : (
              <Campo rotulo="Lançado por" valor={linha.createdByName} />
            )}
            <Campo rotulo="Enviado ao DP em" valor={linha.submittedAt ? formatDate(linha.submittedAt) : null} />
            <Campo rotulo="Decidido por" valor={linha.decidedByName} />
            <Campo rotulo="Decidido em" valor={linha.decidedAt ? formatDate(linha.decidedAt) : null} />
          </>
        )}
        {linha.decisionNote && !linha.importado && (
          <div style={{ gridColumn: "1 / -1" }}>
            <Campo rotulo="Motivo da decisão" valor={linha.decisionNote} />
          </div>
        )}
        {linha.cancelNote && (
          <div style={{ gridColumn: "1 / -1" }}>
            <Campo rotulo="Motivo do cancelamento" valor={linha.cancelNote} />
          </div>
        )}
        </FieldGrid>
      </DetailSection>

      {/* No ponto (LUIZ, 27/11/2026): cada marca de quem lançou, desfez ou
          retirou do sistema de ponto, e quando. Só para o DP e a Área de Gente. */}
      {linha.waived && historicoPonto && (linha.status === "aprovado" || historicoPonto.length > 0) && (
        <DetailSection title="No ponto">
          {historicoPonto.length === 0 ? (
            <p className="soft" style={{ fontSize: "0.84rem", margin: 0 }}>
              Ainda não lançado no ponto{linha.tratamento === "compensacao" ? " (débito no banco de horas)" : ""}.
            </p>
          ) : (
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.35rem" }}>
              {historicoPonto.map((h, i) => (
                <li key={i} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.84rem" }}>
                  <strong style={{ fontWeight: 600 }}>{ACAO_NO_PONTO[h.acao]}</strong>
                  <span className="muted">
                    {h.porName ?? "Usuário removido"} · {formatDateTime(h.em)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </DetailSection>
      )}

      {podeDecidir && linha.faltaContinua && (linha.status === "aprovado" || linha.status === "pendente") && (
        <EncerrarSemTermino linha={linha} onErro={onErro} />
      )}

      {anexandoImportado && (
        <Anexo
          linha={linha}
          obrigatorio={false}
          temDoc={Boolean(linha.docPath)}
          onMudou={() => {}}
          onErro={onErro}
          onAbrir={onAbrirDocumento}
          onBaixar={onBaixarDocumento}
          nomeBaixar={nomeBaixar}
        />
      )}

      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        {onEfetivar && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onEfetivar}>
            <Pencil size={15} /> Efetivar
          </button>
        )}
        {linha.docPath && !anexandoImportado && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAbrirDocumento(linha.docPath as string)}>
            <Paperclip size={15} /> {linha.docFilename ?? "Documento"}
          </button>
        )}
        {nomeBaixar && !anexandoImportado && (
          <button
            type="button" className="btn btn-ghost btn-sm" title={`Baixar como ${nomeBaixar}`}
            onClick={() => onBaixarDocumento(linha.docPath as string, nomeBaixar)}
          >
            <Download size={15} /> Baixar
          </button>
        )}
        {linha.docPath && !anexandoImportado && onEfetivar && (
          <>
            <input
              ref={trocaDoc} type="file" hidden accept="application/pdf,image/*"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) trocarDocumento(f); e.target.value = ""; }}
            />
            <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={() => trocaDoc.current?.click()}
              title="Escolher outro arquivo no lugar deste">
              <RefreshCw size={15} /> {pendente ? "Enviando…" : "Trocar arquivo"}
            </button>
          </>
        )}
        {linha.docPath && !anexandoImportado && onEfetivar && podeRemoverDoc && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={removerDocumento}>
            <Trash2 size={15} /> Remover
          </button>
        )}
        {linha.emailStatus && (
          <span className="soft" style={{ fontSize: "0.78rem", display: "inline-flex", gap: "0.3rem", alignItems: "center" }}>
            <Mail size={14} />
            {linha.emailStatus === "sent" && `Comunicado enviado${linha.emailAt ? " em " + formatDate(linha.emailAt) : ""}`}
            {linha.emailStatus === "failed" && "O comunicado não pôde ser enviado"}
            {linha.emailStatus === "skipped" && "Sem destinatário configurado, nenhum comunicado saiu"}
          </span>
        )}
        {/* Sem fila e sem retry automático, reenviar é a única recuperação. O
            cancelado não reenvia: o e-mail de "desconsidere" já saiu no cancelamento. */}
        {/* o comunicado importado não teve e-mail (decisão do LUIZ): o primeiro sai no envio ao DP */}
        {podeReenviar && linha.status !== "cancelado" && !linha.importado && !(linha.comunicadoImportado && !linha.emailStatus) && <button
          type="button" className="btn btn-ghost btn-sm" disabled={pendente}
          onClick={() => {
            onErro("");
            setAvisoEmail("");
            const fd = new FormData();
            fd.set("id", linha.id);
            iniciar(async () => {
              const r = await reenviarComunicado(fd);
              if (r.error) { onErro(r.error); return; }
              setAvisoEmail(r.warning ?? r.message ?? "");
            });
          }}
        >
          <Mail size={15} /> Reenviar comunicado
        </button>}
      </div>
      {avisoEmail && (
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>{avisoEmail}</p>
      )}

      {(decidindo || cancelandoAprovado || cancelandoAberto) && (
        <div style={{ borderTop: "1px solid var(--border)", paddingTop: "1rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          {decidindo && cruzamento && <AprovacaoBloqueada dados={cruzamento} onUsarMotivo={setMotivo} />}
          <div>
            <label className="label">
              {decidindo ? "Motivo da reprovação" : "Motivo do cancelamento"}
              <span className="soft" style={{ fontWeight: 400 }}> (obrigatório)</span>
            </label>
            <textarea
              className="input" rows={2} value={motivo}
              placeholder={decidindo
                ? "O que o gestor precisa corrigir antes de reenviar."
                : "Por que este lançamento deixou de valer."}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
          {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {decidindo && (
              <>
                <button
                  type="button" className="btn btn-primary btn-sm" disabled={pendente || Boolean(cruzamento)}
                  title={cruzamento ? "O período cruza com outro registro" : undefined} onClick={aprovar}
                >
                  <Check size={15} /> Aprovar
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={reprovar}>
                  <Ban size={15} /> Reprovar
                </button>
              </>
            )}
            {(cancelandoAprovado || cancelandoAberto) && (
              <button type="button" className="btn btn-danger btn-sm" disabled={pendente} onClick={cancelar}>
                <Ban size={15} /> Cancelar o lançamento
              </button>
            )}
          </div>
        </div>
      )}

      {erro && !decidindo && !cancelandoAprovado && !cancelandoAberto && (
        <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>
      )}
    </>
  );
}
