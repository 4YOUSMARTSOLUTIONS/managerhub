/**
 * Resultados da equipe (LUIZ, 03/12/2026): atingimento das metas individuais e
 * RV, somados por pessoa, mês e equipe.
 *
 * A conta é a MESMA da tela de metas individuais (IndividualGoalsFarol), para
 * o total da equipe bater com a soma das pessoas:
 *   - o farol de cada lançamento sai de `farolAttainment`, e o crédito (1,
 *     o % do parcial ou 0) de `attainmentCredit`;
 *   - o pote do mês é o retrato da competência fechada ou, aberta, o valor da
 *     função pesado pelos dias × proporcional × redutores;
 *   - a RV paga é pote × peso × crédito, e só sai quando os pesos do mês somam
 *     100%.
 *
 * Diferença de propósito: o atingimento aqui conta só o que tem realizado
 * lançado. Lançamento sem realizado é PENDÊNCIA (aparece à parte) e não vira 0%,
 * senão o mês corrente puxaria a equipe para baixo antes da apuração.
 *
 * Módulo puro (sem banco, sem React): a página calcula no servidor e manda à
 * tela só os números.
 */
import { attainmentCredit, farolAttainment, type FarolStatus } from "@/lib/goals-farol";
import type { Enums } from "@/types/database";

export type EntradaDaMeta = {
  period: string;
  target: number;
  actual: number | null;
  partial: number | null;
  weight: number;
  status: Enums<"goal_entry_status">;
};

export type MetaParaResultado = {
  nome: string;
  direction: Enums<"goal_direction">;
  partialPct: number | null;
  entries: EntradaDaMeta[];
};

/** Os três números do dinheiro do mês, já resolvidos (retrato fechado ou ao vivo). */
export type MoedaDoMes = { cheio: number | null; fator: number; fatorRedutor: number };

/**
 * Somas de um mês de uma pessoa. São somas, e não médias, para poderem ser
 * juntadas em qualquer recorte (equipe, ano, gestor) sem erro de média de média.
 */
export type Somas = {
  metas: number;
  lancadas: number;
  /** sem realizado lançado */
  pendentes: number;
  /** com realizado, ainda em apuração (não aprovada) */
  emApuracao: number;
  atingidas: number;
  parciais: number;
  naoAtingidas: number;
  /** Σ peso × crédito e Σ peso, das lançadas */
  pesoCredito: number;
  peso: number;
  /** Σ crédito das lançadas e quantas lançadas estão sem peso */
  credito: number;
  semPeso: number;
  /** meses-pessoa com pesos que não somam 100% (a RV não é calculada) */
  pesosIncompletos: number;
  /** R$: valor cheio, possível (depois de ausências e punições), pago */
  cheio: number;
  possivel: number;
  pago: number;
  /** R$ que ainda depende de realizado a lançar */
  aApurar: number;
  /** R$ sem cálculo porque os pesos não somam 100% */
  semCalculo: number;
};

export const SOMAS_VAZIAS: Somas = {
  metas: 0, lancadas: 0, pendentes: 0, emApuracao: 0, atingidas: 0, parciais: 0, naoAtingidas: 0,
  pesoCredito: 0, peso: 0, credito: 0, semPeso: 0, pesosIncompletos: 0,
  cheio: 0, possivel: 0, pago: 0, aApurar: 0, semCalculo: 0,
};

export function somar(a: Somas, b: Somas): Somas {
  const r = { ...a };
  for (const k of Object.keys(b) as (keyof Somas)[]) r[k] = a[k] + b[k];
  return r;
}

/**
 * O atingimento de um recorte, de 0 a 100. Ponderado pelos pesos quando todas
 * as lançadas têm peso (o cartão Acumulado de metas faz igual); senão, a média
 * simples dos créditos. Sem lançada, null.
 */
export function atingimento(s: Somas): number | null {
  if (s.lancadas === 0) return null;
  if (s.semPeso === 0 && s.peso > 0) return Math.round((s.pesoCredito / s.peso) * 100);
  return Math.round((s.credito / s.lancadas) * 100);
}

/**
 * O farol de um recorte: todas atingidas = atingida; nenhum crédito =
 * não atingida; o resto = parcial. Sem lançada = pendente. É a regra da linha
 * do ano na tela de metas.
 */
export function farolDe(s: Somas): FarolStatus {
  if (s.lancadas === 0) return "pendente";
  if (s.atingidas === s.lancadas) return "atingida";
  if (s.credito === 0) return "nao_atingida";
  return "parcial";
}

/** Como cada meta foi no mês: para o quadro dos indicadores que mais pesam. */
export type MetaNoMes = { nome: string; status: FarolStatus };

/**
 * O mês de UMA pessoa: as metas com lançamento naquele mês e o dinheiro dele.
 * Sem lançamento no mês, null (a pessoa não tinha meta).
 */
export function mesDaPessoa(
  metas: MetaParaResultado[], period: string, moeda: MoedaDoMes,
): { somas: Somas; metas: MetaNoMes[] } | null {
  const itens: { meta: MetaParaResultado; e: EntradaDaMeta; status: FarolStatus; credito: number }[] = [];
  for (const meta of metas) {
    const e = meta.entries.find((x) => x.period === period);
    if (!e) continue;
    const { status } = farolAttainment(meta.direction, e.target, e.actual, e.partial);
    itens.push({ meta, e, status, credito: attainmentCredit(status, meta.partialPct ?? 0) });
  }
  if (itens.length === 0) return null;

  const s: Somas = { ...SOMAS_VAZIAS, metas: itens.length };
  for (const x of itens) {
    if (x.e.actual == null) { s.pendentes += 1; continue; }
    s.lancadas += 1;
    if (x.e.status === "aberta") s.emApuracao += 1;
    if (x.status === "atingida") s.atingidas += 1;
    else if (x.status === "parcial") s.parciais += 1;
    else s.naoAtingidas += 1;
    s.credito += x.credito;
    if (x.e.weight > 0) { s.peso += x.e.weight; s.pesoCredito += x.e.weight * x.credito; }
    else s.semPeso += 1;
  }

  // o dinheiro, como a tela de metas: pote × peso × crédito, só com pesos = 100%
  if (moeda.cheio != null && moeda.cheio > 0) {
    const pote = moeda.cheio * moeda.fator * moeda.fatorRedutor;
    s.cheio = moeda.cheio;
    s.possivel = pote;
    const somaPesos = Math.round(itens.reduce((t, x) => t + x.e.weight, 0));
    if (somaPesos !== 100) {
      s.pesosIncompletos = 1;
      s.semCalculo = pote;
    } else {
      for (const x of itens) {
        const parte = pote * (x.e.weight / 100);
        if (x.e.actual == null) s.aApurar += parte;
        else s.pago += parte * x.credito;
      }
    }
  }

  return { somas: s, metas: itens.map((x) => ({ nome: x.meta.nome, status: x.status })) };
}
