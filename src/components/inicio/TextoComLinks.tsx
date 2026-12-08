import { Fragment } from "react";
import { quebrarTextoEmLinks } from "@/lib/texto-links";

/** O texto de uma publicação ou comentário: quebras de linha mantidas e links clicáveis (abrem em outra aba). */
export function TextoComLinks({ texto }: { texto: string }) {
  return (
    <span style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
      {quebrarTextoEmLinks(texto).map((p, i) => p.tipo === "link"
        ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--mh-primary-500)" }}>{p.texto}</a>
        : <Fragment key={i}>{p.texto}</Fragment>)}
    </span>
  );
}
