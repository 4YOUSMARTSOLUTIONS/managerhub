/**
 * Ausentes agora (LUIZ, 07/12/2026): tipos e rótulos da aba de Absenteísmos que
 * mostra quem não está disponível numa data. Módulo neutro (servidor e tela).
 *
 * A lista vem de `ausentes_em`, que junta ausências efetivadas, lançamentos
 * ainda não efetivados e férias aprovadas aguardando o DP, uma linha por pessoa.
 * Nunca traz CID, observação nem atestado: só o tipo e a volta.
 */

export type Ausente = {
  userId: string;
  nome: string;
  matricula: string | null;
  setor: string | null;
  funcao: string | null;
  gestor: string | null;
  unidades: string | null;
  /** ferias | atestado | falta | licenca | afastamento | a_definir */
  tipo: string;
  /** AAAA-MM-DD */
  desde: string;
  /** AAAA-MM-DD do último dia fora; null = sem data de retorno */
  ate: string | null;
  /** efetivada | aguardando_dp | lancada | ferias_aprovada */
  situacao: string;
  /** "08:00 às 12:00" quando a ausência é só de algumas horas */
  parcial: string | null;
};

export const TIPO_AUSENCIA: Record<string, string> = {
  ferias: "Férias",
  atestado: "Atestado",
  falta: "Falta",
  licenca: "Licença",
  afastamento: "Afastamento",
  a_definir: "A definir",
};

/** A situação na lista: só a efetivada é fato; o resto ainda pode mudar. */
export const SITUACAO_AUSENCIA: Record<string, { label: string; efetivada: boolean }> = {
  efetivada: { label: "Efetivada", efetivada: true },
  aguardando_dp: { label: "Lançada, aguardando o DP", efetivada: false },
  lancada: { label: "Lançada, em aberto", efetivada: false },
  ferias_aprovada: { label: "Férias aguardando o DP", efetivada: false },
};

export const rotuloDoTipo = (tipo: string) => TIPO_AUSENCIA[tipo] ?? tipo;
export const rotuloDaSituacao = (s: string) => SITUACAO_AUSENCIA[s]?.label ?? s;

/** O dia em que a pessoa volta: o seguinte ao último dia fora (AAAA-MM-DD). */
export function diaDaVolta(ate: string): string {
  const d = new Date(`${ate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** "AAAA-MM-DD" somando dias, sem fuso no meio. */
export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
