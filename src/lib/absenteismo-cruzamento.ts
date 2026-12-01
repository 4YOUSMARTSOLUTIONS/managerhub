import { SEM_RETORNO } from "@/lib/constants";
import { formatDate } from "@/lib/format";

/**
 * Períodos que se cruzam no Absenteísmo (LUIZ, 01/12/2026).
 *
 * A regra é uma só e mora no banco (`absenteismo_cruzamentos`): a tela, o envio
 * ao DP e a aprovação perguntam a ela. Aqui ficam os tipos do que ela devolve e
 * o que a tela precisa para explicar.
 */
export type ItemDoCruzamento = {
  /**
   * ausencia: já vale no cadastro · falta: falta que já vale e que o documento
   * pode justificar · pendente: com o DP. Esses bloqueiam; os outros só avisam.
   */
  tipo: "ausencia" | "falta" | "pendente" | "aberto" | "reprovado" | "horas" | "ferias";
  bloqueia: boolean;
  nome: string;
  inicio: string;
  /** nulo: sem data de término */
  fim: string | null;
  autor: string | null;
};

/** Um trecho do período que ainda não está lançado. */
export type DiasNovos = { inicio: string; fim: string | null; dias: number | null };

export type Cruzamento = {
  itens: ItemDoCruzamento[];
  bloqueia: boolean;
  sugestoes: DiasNovos[];
  /** "O período cruza com …"; nulo quando nada bloqueia */
  cruza: string | null;
  /** o que fazer, para quem lança */
  orientacao: string | null;
  orientacaoDp: string | null;
};

export type ConferenciaDePeriodo = Cruzamento & {
  /** dos dias sem comparecer deste lançamento, os que já estão em outro */
  jaLancados: { inicio: string; fim: string }[];
};

export type PedidoDeConferencia = {
  userId: string;
  /** o primeiro dia de ausência que vale (depois do primeiro dia trabalhado) */
  inicio: string;
  fim: string;
  /** o lançamento em edição, que não cruza com ele mesmo */
  excluir?: string;
  /** ausência de horas: nada bloqueia */
  parcial?: boolean;
  /** falta comum: outra falta no dia é só dia já lançado */
  falta?: boolean;
};

type Faixa = [string, string];

/** "de 20/10/2026 a 18/11/2026", "em 24/11/2026" ou "desde 20/10/2026, sem data de término" */
export function porExtenso(inicio: string, fim: string | null): string {
  if (!fim || fim === SEM_RETORNO) return `desde ${formatDate(inicio)}, sem data de término`;
  return inicio === fim ? `em ${formatDate(inicio)}` : `de ${formatDate(inicio)} a ${formatDate(fim)}`;
}

function somarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** As faixas, sem os dias que já estão em outro lançamento. */
export function semJaLancados(faixas: Faixa[], jaLancados: ConferenciaDePeriodo["jaLancados"]): Faixa[] {
  let resto = faixas;
  for (const ja of jaLancados) {
    resto = resto.flatMap(([inicio, fim]): Faixa[] => {
      if (ja.fim < inicio || ja.inicio > fim) return [[inicio, fim]];
      const partes: Faixa[] = [];
      if (inicio < ja.inicio) partes.push([inicio, somarDias(ja.inicio, -1)]);
      if (fim > ja.fim) partes.push([somarDias(ja.fim, 1), fim]);
      return partes;
    });
  }
  return resto;
}

const MARCA = "Os dias já lançados ficaram de fora.";

/** Deixa na observação o período original, para o DP entender a diferença do documento. */
export function comPeriodoOriginal(nota: string, inicio: string, fim: string, doDocumento: boolean): string {
  if (nota.includes(MARCA)) return nota;
  const frase = `${doDocumento ? "Documento" : "Período informado"} ${porExtenso(inicio, fim)}. ${MARCA}`;
  return [nota.trim(), frase].filter(Boolean).join(" ");
}

const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** O selo da fila do DP: "Cruza com 20/10 a 18/11". */
export function rotuloDoCruzamento({ itens }: Cruzamento): string {
  const bloqueios = itens.filter((i) => i.bloqueia);
  if (bloqueios.length !== 1) return `Cruza com ${bloqueios.length} lançamentos`;
  const { inicio, fim } = bloqueios[0];
  if (!fim) return `Cruza desde ${diaMes(inicio)}`;
  return inicio === fim ? `Cruza com ${diaMes(inicio)}` : `Cruza com ${diaMes(inicio)} a ${diaMes(fim)}`;
}

/**
 * O que acontece, no envio, com o dia (ou os dias) em que a ausência foi
 * informada. É a mesma regra de `absenteismo_confirmar_e_separar`:
 *
 * - "dentro": o período inclui pelo menos um dos dias;
 * - "coberto": estão fora, mas já constam em outro registro, e acompanham o período;
 * - "correcao": o reprovado de um dia só também acompanha a correção;
 * - "descoberto": ninguém cobre, então o envio é recusado para a falta não sumir.
 */
export function destinoDoDiaInformado(p: {
  reprovado: boolean;
  informado: Faixa;
  /** o período que cobre ausência (sem o primeiro dia, se ele foi trabalhado) */
  periodo: Faixa;
  jaLancados: ConferenciaDePeriodo["jaLancados"];
}): "dentro" | "coberto" | "correcao" | "descoberto" {
  const [de, ate] = p.informado;
  const [inicio, fim] = p.periodo;
  if (de <= fim && ate >= inicio) return "dentro";
  if (semJaLancados([p.informado], p.jaLancados).length === 0) return "coberto";
  return p.reprovado && de === ate ? "correcao" : "descoberto";
}
