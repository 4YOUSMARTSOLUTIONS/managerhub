/**
 * Tamanhos de uniforme e EPI (LUIZ, 04/12/2026): tipos e regras puras, usados
 * pela página (servidor), pelas actions e pelas telas (cliente).
 *
 * O tamanho é guardado como TEXTO. Se o DP tirar uma opção da lista, quem já a
 * escolheu continua com ela até trocar; a tela marca o valor como "fora da lista".
 */

export type PecaDeTamanho = {
  id: string;
  nome: string;
  /** na ordem em que aparecem para escolher */
  opcoes: string[];
  ordem: number;
  ativo: boolean;
};

/** O tamanho atual de uma peça para uma pessoa. */
export type TamanhoAtual = {
  tamanho: string;
  /** ISO */
  em: string;
  /** quem gravou, quando não foi a própria pessoa (o DP) */
  porOutro: string | null;
};

/** Uma linha do histórico: de quem para quem, quando e por quem. */
export type MudancaDeTamanho = {
  id: string;
  pecaNome: string;
  de: string | null;
  para: string | null;
  /** ISO */
  em: string;
  porNome: string | null;
  /** foi o DP (outra pessoa) quem alterou */
  peloDp: boolean;
};

/** O que a janela "Meus tamanhos" e a edição pelo DP precisam. */
export type TamanhosDaPessoa = {
  pecas: PecaDeTamanho[];
  atuais: Record<string, TamanhoAtual>;
  historico: MudancaDeTamanho[];
};

/** Peças da empresa na ordem de exibição (a ordem do DP, depois o nome). */
export function ordenarPecas<T extends { ordem: number; nome: string }>(pecas: T[]): T[] {
  return [...pecas].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR"));
}

/** O valor escolhido saiu da lista atual de opções da peça? */
export function foraDaLista(peca: PecaDeTamanho, tamanho: string | null | undefined): boolean {
  return !!tamanho && !peca.opcoes.includes(tamanho);
}

/** Texto de uma mudança para o histórico: "M → G", "Sem tamanho → M", "M → sem tamanho". */
export function textoDaMudanca(m: Pick<MudancaDeTamanho, "de" | "para">): string {
  return `${m.de ?? "Sem tamanho"} → ${m.para ?? "sem tamanho"}`;
}

/**
 * Só o que mudou, no formato da RPC (`{ peca_id: "M" | null }`). As peças que
 * a pessoa não tocou não vão, para não gerar histórico nem esbarrar numa opção
 * que saiu da lista.
 */
export function diferencas(
  escolhidos: Record<string, string | null>,
  atuais: Record<string, TamanhoAtual>,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [pecaId, valor] of Object.entries(escolhidos)) {
    const antes = atuais[pecaId]?.tamanho ?? null;
    if ((valor ?? null) !== antes) out[pecaId] = valor ?? null;
  }
  return out;
}

/** "Opções" digitadas pelo DP: uma por vírgula ou por linha, sem vazias nem repetidas. */
export function lerOpcoes(texto: string): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const parte of texto.split(/[,;\n]/)) {
    const o = parte.trim();
    if (!o || vistos.has(o.toLowerCase())) continue;
    vistos.add(o.toLowerCase());
    out.push(o);
  }
  return out;
}

/**
 * Dia de um carimbo (ISO) no fuso de São Paulo. O `formatDate` comum usa o fuso
 * de quem roda, e a tela é desenhada no servidor (UTC) e no navegador: perto da
 * meia-noite, os dois discordariam do dia.
 */
export function diaDe(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}
