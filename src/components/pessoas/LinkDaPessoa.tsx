import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { linkDoPerfil } from "@/lib/pessoas";

/**
 * O nome (ou a foto) de alguém que leva ao perfil dela (LUIZ, 09/12/2026).
 * Herda a cor do texto em volta; sublinha ao passar o mouse.
 */
export function LinkDaPessoa({ id, children, title, style }: { id: string; children: ReactNode; title?: string; style?: CSSProperties }) {
  return (
    <Link href={linkDoPerfil(id)} className="link-pessoa" title={title} style={style}>
      {children}
    </Link>
  );
}
