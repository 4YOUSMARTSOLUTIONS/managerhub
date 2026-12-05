"use client";

import { useCallback, useEffect, useState } from "react";
import { ComunicadoModal } from "@/components/comunicados/ComunicadoModal";
import { comunicadoEmDestaque } from "@/lib/actions/comunicados";

/**
 * Comunicado em destaque (LUIZ, 04/12/2026): abre sozinho quando a pessoa
 * entra no sistema, uma vez. Abrir marca como visto; ao fechar, procura o
 * próximo em destaque que ela ainda não abriu.
 *
 * Mora no AppShell, que não remonta na troca de tela: a pergunta ao servidor
 * acontece ao entrar (ou recarregar), não a cada clique no menu.
 */
export function ComunicadoDestaque() {
  const [id, setId] = useState<string | null>(null);
  const buscar = useCallback(() => { comunicadoEmDestaque().then(setId); }, []);
  useEffect(() => { buscar(); }, [buscar]);
  if (!id) return null;
  return <ComunicadoModal key={id} id={id} onClose={() => { setId(null); buscar(); }} />;
}
