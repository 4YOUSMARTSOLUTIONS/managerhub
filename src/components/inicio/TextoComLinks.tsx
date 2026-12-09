import { Fragment } from "react";
import Link from "next/link";
import { linkDoPerfil } from "@/lib/pessoas";
import { quebrarTextoEmLinks } from "@/lib/texto-links";
import { quebrarEmMencoes, type Mencionado } from "@/lib/feed";

/**
 * O texto de uma publicação ou comentário: quebras de linha mantidas, links
 * clicáveis (abrem em outra aba) e o "@Nome" de quem foi mencionado em
 * destaque (09/12/2026).
 */
export function TextoComLinks({ texto, mencionados = [] }: { texto: string; mencionados?: Mencionado[] }) {
  return (
    <span style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
      {quebrarEmMencoes(texto, mencionados).map((m, i) => m.tipo === "mencao"
        ? <Link key={i} href={linkDoPerfil(m.pessoa.id)} className="link-pessoa" title={`Ver o perfil de ${m.pessoa.nome}`} style={{ color: "var(--mh-primary-500)", fontWeight: 600 }}>{m.texto}</Link>
        : (
          <Fragment key={i}>
            {quebrarTextoEmLinks(m.texto).map((p, j) => p.tipo === "link"
              ? <a key={j} href={p.href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--mh-primary-500)" }}>{p.texto}</a>
              : <Fragment key={j}>{p.texto}</Fragment>)}
          </Fragment>
        ))}
    </span>
  );
}
