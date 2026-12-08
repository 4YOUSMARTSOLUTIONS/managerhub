/**
 * Quebra um texto em partes de texto e de link, para o link colado numa
 * publicação ou comentário ficar clicável. Só reconhece endereços que começam
 * com http://, https:// ou www. (www. vira https://www.); qualquer outro
 * esquema (javascript:, data:...) continua texto. Pontuação no fim não entra no
 * link, e o ")" final só entra quando fecha um "(" do próprio endereço.
 *
 * Adaptado da extranet Berry's (gestaoberrys-4you, lib/texto/links.ts).
 */

export type ParteTexto =
  | { tipo: "texto"; texto: string }
  | { tipo: "link"; texto: string; href: string };

const CANDIDATO = /(?:https?:\/\/|www\.)[^\s<>"–—]+/gi;
const PONTUACAO_FINAL = new Set([".", ",", ";", ":", "!", "?", "'", "“", "”", "‘", "’", "»", "…"]);
const PREFIXO_COM_HOST = /^(?:https?:\/\/|www\.)[\p{L}\p{N}]/iu;

const contar = (texto: string, ch: string) => [...texto].filter((c) => c === ch).length;

function aparar(candidato: string): string {
  let url = candidato;
  for (;;) {
    const ultimo = url.slice(-1);
    if (PONTUACAO_FINAL.has(ultimo)) url = url.slice(0, -1);
    else if (ultimo === ")" && contar(url, ")") > contar(url, "(")) url = url.slice(0, -1);
    else if (ultimo === "]" && contar(url, "]") > contar(url, "[")) url = url.slice(0, -1);
    else return url;
  }
}

function hrefDe(url: string): string | null {
  if (!PREFIXO_COM_HOST.test(url)) return null;
  const href = /^www\./i.test(url) ? `https://${url}` : url;
  try {
    const u = new URL(href);
    return u.protocol === "http:" || u.protocol === "https:" ? href : null;
  } catch {
    return null;
  }
}

export function quebrarTextoEmLinks(texto: string): ParteTexto[] {
  const partes: ParteTexto[] = [];
  let buffer = "";
  let pos = 0;
  for (const m of texto.matchAll(CANDIDATO)) {
    const inicio = m.index ?? 0;
    const anterior = inicio > 0 ? texto[inicio - 1] : "";
    // grudado em letra, número, "@", "/" ou "." não é início de endereço (e-mail, "xhttp://")
    if (anterior && /[\p{L}\p{N}@/.]/u.test(anterior)) continue;
    const url = aparar(m[0]);
    const href = hrefDe(url);
    if (!href) continue;
    buffer += texto.slice(pos, inicio);
    if (buffer) partes.push({ tipo: "texto", texto: buffer });
    buffer = "";
    partes.push({ tipo: "link", texto: url, href });
    pos = inicio + url.length;
  }
  buffer += texto.slice(pos);
  if (buffer) partes.push({ tipo: "texto", texto: buffer });
  return partes;
}
