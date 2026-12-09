/**
 * Rede social do Início (LUIZ, 07/12/2026): tipos e regras puras, usados pela
 * página (servidor), pelas actions e pelas telas.
 */

import { shortName } from "@/lib/format";

export type PessoaDoFeed = { id: string; nome: string; avatar: string | null };

/** Quem foi mencionado com @ no texto (da publicação ou do comentário). */
export type Mencionado = { id: string; nome: string };

export type Publicacao = {
  id: string;
  tipo: "post" | "reconhecimento";
  texto: string;
  fixado: boolean;
  criadoEm: string;
  editadoEm: string | null;
  autor: PessoaDoFeed & { setor: string | null };
  /** links assinados das fotos (1 h), na ordem */
  fotos: string[];
  reconhecidos: { id: string; nome: string }[];
  /** "com Ana, Pedro e mais 3" (09/12/2026) */
  marcados: PessoaDoFeed[];
  /** mencionados com @ no texto da publicação */
  mencionados: Mencionado[];
  /** eu fui marcado ou mencionado (e não sou o autor): posso me desmarcar */
  souMarcado: boolean;
  curtidas: number;
  curtidoPorMim: boolean;
  comentarios: number;
  /** os 3 últimos, do mais antigo ao mais novo: aparecem sem clicar em Comentar */
  ultimosComentarios: ComentarioDoFeed[];
  podeEditar: boolean;
  podeExcluir: boolean;
  podeFixar: boolean;
};

export type PaginaDoFeed = {
  fixadas: Publicacao[];
  itens: Publicacao[];
  /** data da última publicação da página: a próxima começa antes dela */
  cursor: string | null;
  haMais: boolean;
};

export type ComentarioDoFeed = {
  id: string;
  texto: string;
  criadoEm: string;
  autor: PessoaDoFeed;
  mencionados: Mencionado[];
  podeExcluir: boolean;
};

/** Quantos comentários a publicação mostra antes de "Ver todos". */
export const COMENTARIOS_VISIVEIS = 3;

/** O parâmetro que abre uma publicação no Início (`/dashboard?publicacao=<id>`), como o aviso do sino. */
export const ABRIR_PUBLICACAO = "publicacao";

export const MAX_FOTOS = 4;
export const MAX_TEXTO = 5000;
export const MAX_COMENTARIO = 2000;
export const MAX_MARCADOS = 20;
export const MAX_MENCOES = 20;

/**
 * Como o "@Nome" pode aparecer no texto: o nome reduzido (o que a lista de
 * sugestões insere) ou o inteiro (quando há homônimo reduzido). O mais longo
 * primeiro, para "@ANA MARIA SILVA" não virar "@ANA SILVA" + resto.
 */
export function rotulosDaMencao(nome: string): string[] {
  const inteiro = nome.trim().replace(/\s+/g, " ");
  return [...new Set([inteiro, shortName(inteiro)])].filter((r) => r && r !== "—").sort((a, b) => b.length - a.length);
}

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "@Nome" seguido de algo que não continua o nome (fim, espaço, pontuação). */
const FIM_DO_NOME = "(?![\\p{L}\\p{N}])";

/** Os escolhidos cujo "@Nome" ainda está no texto: o que vai para o banco ao publicar. */
export function mencoesNoTexto(texto: string, escolhidos: Mencionado[]): Mencionado[] {
  const vistos = new Set<string>();
  return escolhidos.filter((p) => {
    if (vistos.has(p.id)) return false;
    const achou = rotulosDaMencao(p.nome).some((r) => new RegExp(`@${escaparRegex(r)}${FIM_DO_NOME}`, "iu").test(texto));
    if (achou) vistos.add(p.id);
    return achou;
  });
}

export type ParteComMencao = { tipo: "texto"; texto: string } | { tipo: "mencao"; texto: string; pessoa: Mencionado };

/** Quebra o texto nos "@Nome" de quem foi mencionado, para a tela destacar. */
export function quebrarEmMencoes(texto: string, mencionados: Mencionado[]): ParteComMencao[] {
  if (mencionados.length === 0 || !texto.includes("@")) return [{ tipo: "texto", texto }];
  const porRotulo = new Map<string, Mencionado>();
  for (const p of mencionados) for (const r of rotulosDaMencao(p.nome)) if (!porRotulo.has(r.toLowerCase())) porRotulo.set(r.toLowerCase(), p);
  const rotulos = [...porRotulo.keys()].sort((a, b) => b.length - a.length);
  if (rotulos.length === 0) return [{ tipo: "texto", texto }];
  const re = new RegExp(`@(${rotulos.map(escaparRegex).join("|")})${FIM_DO_NOME}`, "giu");
  const partes: ParteComMencao[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > ultimo) partes.push({ tipo: "texto", texto: texto.slice(ultimo, i) });
    partes.push({ tipo: "mencao", texto: m[0], pessoa: porRotulo.get(m[1].toLowerCase())! });
    ultimo = i + m[0].length;
  }
  if (ultimo < texto.length) partes.push({ tipo: "texto", texto: texto.slice(ultimo) });
  return partes;
}

/** "há 5 min", "há 3 h", "ontem", "12/11" — o tempo de uma publicação, como nas redes. */
export function tempoRelativo(iso: string, agora: Date = new Date()): string {
  const d = new Date(iso);
  const s = Math.max(0, Math.round((agora.getTime() - d.getTime()) / 1000));
  if (s < 60) return "agora";
  const min = Math.round(s / 60);
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const dias = Math.round(h / 24);
  if (dias === 1) return "ontem";
  if (dias < 7) return `há ${dias} dias`;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "2-digit", ...(d.getFullYear() !== agora.getFullYear() ? { year: "numeric" } : {}),
    timeZone: "America/Sao_Paulo",
  }).format(d);
}

/** "1 curtida", "3 curtidas". */
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Bom dia / Boa tarde / Boa noite, no fuso da empresa. */
export function saudacao(agora: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(agora));
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}
