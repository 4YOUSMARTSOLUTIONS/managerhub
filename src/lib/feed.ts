/**
 * Rede social do Início (LUIZ, 07/12/2026): tipos e regras puras, usados pela
 * página (servidor), pelas actions e pelas telas.
 */

export type PessoaDoFeed = { id: string; nome: string; avatar: string | null };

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
  podeExcluir: boolean;
};

/** Quantos comentários a publicação mostra antes de "Ver todos". */
export const COMENTARIOS_VISIVEIS = 3;

/** O parâmetro que abre uma publicação no Início (`/dashboard?publicacao=<id>`), como o aviso do sino. */
export const ABRIR_PUBLICACAO = "publicacao";

export const MAX_FOTOS = 4;
export const MAX_TEXTO = 5000;
export const MAX_COMENTARIO = 2000;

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
