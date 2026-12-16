/**
 * Entrevista de absenteísmo (LUIZ, 09/12/2026): tipos e contas puras da aba
 * Absenteísmos > Entrevistas. O banco devolve só o que a pessoa alcança.
 */

/** Um dos lançamentos de uma ausência que veio em mais de um, seguidos. */
export type PeriodoDaEntrevista = { inicio: string; fim: string; tipo: string | null };

/**
 * A ausência em texto: "07/12 a 11/12" ou, quando veio em lançamentos
 * seguidos (16/12/2026), "07/12 a 11/12 e 12/12 a 14/12". `fmt` formata a data.
 */
export function textoDaAusencia(
  e: { inicio: string; fim: string; periodos?: PeriodoDaEntrevista[] | null },
  fmt: (d: string) => string,
): string {
  const um = (i: string, f: string) => (i === f ? fmt(i) : `${fmt(i)} a ${fmt(f)}`);
  const ps = e.periodos && e.periodos.length > 1 ? e.periodos : [{ inicio: e.inicio, fim: e.fim }];
  const partes = ps.map((p) => um(p.inicio, p.fim));
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
}

export type EntrevistaRow = {
  id: string;
  lancamentoId: string;
  colaboradorId: string;
  nome: string | null;
  matricula: string | null;
  setor: string | null;
  unidadeId: string | null;
  unidade: string | null;
  tipo: string | null;
  /** a ausência (AAAA-MM-DD); na que veio em lançamentos seguidos, do início do primeiro ao fim do último */
  inicio: string;
  fim: string;
  /** cada lançamento, quando foram mais de um seguidos; nulo quando foi um só */
  periodos?: PeriodoDaEntrevista[] | null;
  retorno: string;
  prazo: string;
  status: "pendente" | "realizada" | "dispensada";
  atrasada: boolean;
  realizadaEm: string | null;
  marcadaEm: string | null;
  marcadaPor: string | null;
  noPrazo: boolean;
  motivoDispensa: string | null;
  gestorId: string | null;
  gestor: string | null;
  souGestor: boolean;
  podeMarcar: boolean;
  podeDesfazer: boolean;
  podeDispensar: boolean;
};

export type ListaDeEntrevistas = {
  /** o formulário da AMBEV (Configurações > Absenteísmos > Entrevista) */
  link: string | null;
  /** a cobrança já começou (data de início definida na publicação) */
  ligado: boolean;
  itens: EntrevistaRow[];
};

export type Indicadores = {
  devidas: number;
  realizadas: number;
  pendentes: number;
  atrasadas: number;
  dispensadas: number;
  /** realizadas ÷ devidas (sem as dispensadas), 0 a 100; nulo sem devidas */
  aderencia: number | null;
  /** realizadas até o prazo ÷ devidas */
  noPrazo: number | null;
  /** dias corridos, em média, do retorno à entrevista */
  tempoMedio: number | null;
};

const dias = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);

/** As contas do período, sobre as entrevistas cujo retorno caiu nele. */
export function indicadores(itens: EntrevistaRow[]): Indicadores {
  const dispensadas = itens.filter((e) => e.status === "dispensada").length;
  const validas = itens.filter((e) => e.status !== "dispensada");
  const realizadas = validas.filter((e) => e.status === "realizada");
  const pendentes = validas.filter((e) => e.status === "pendente");
  const devidas = validas.length;
  const tempos = realizadas.filter((e) => e.realizadaEm).map((e) => Math.max(0, dias(e.retorno, e.realizadaEm!)));
  return {
    devidas,
    realizadas: realizadas.length,
    pendentes: pendentes.filter((e) => !e.atrasada).length,
    atrasadas: pendentes.filter((e) => e.atrasada).length,
    dispensadas,
    aderencia: devidas ? Math.round((realizadas.length / devidas) * 100) : null,
    noPrazo: devidas ? Math.round((realizadas.filter((e) => e.noPrazo).length / devidas) * 100) : null,
    tempoMedio: tempos.length ? Math.round((tempos.reduce((a, b) => a + b, 0) / tempos.length) * 10) / 10 : null,
  };
}

/** Agrupa as entrevistas do período (por gestor, por setor) com as mesmas contas. */
export function porGrupo(itens: EntrevistaRow[], chave: (e: EntrevistaRow) => string): { grupo: string; ind: Indicadores }[] {
  const mapa = new Map<string, EntrevistaRow[]>();
  for (const e of itens) mapa.set(chave(e), [...(mapa.get(chave(e)) ?? []), e]);
  return [...mapa].map(([grupo, lista]) => ({ grupo, ind: indicadores(lista) }))
    .sort((a, b) => (b.ind.atrasadas - a.ind.atrasadas) || (b.ind.devidas - a.ind.devidas) || a.grupo.localeCompare(b.grupo, "pt-BR"));
}

/** O mês (AAAA-MM) → primeiro e último dia. */
export function limitesDoMes(mes: string): { de: string; ate: string } {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { de: `${mes}-01`, ate: `${mes}-${String(ultimo).padStart(2, "0")}` };
}
