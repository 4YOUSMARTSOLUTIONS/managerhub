"use client";

import { useState } from "react";
import { formatDate, shortName } from "@/lib/format";

/**
 * Quem está no público mas fica ausente o período inteiro (LUIZ, 12/12/2026).
 * Comunicados e Formulários mostram igual, antes do envio. Diz só até quando a
 * ausência vai, nunca o motivo.
 */
export function QuemNaoRecebe({ pessoas, ausentes, motivo }: {
  pessoas: { id: string; nome: string }[];
  /** até quando cada uma fica ausente; null = sem retorno previsto */
  ausentes: Map<string, string | null> | null;
  /** depois de "N pessoas não recebem: " */
  motivo: string;
}) {
  const [aberto, setAberto] = useState(false);
  if (pessoas.length === 0) return null;
  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: "0.6rem", paddingTop: "0.6rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.84rem" }}>
        <span>{pessoas.length === 1 ? "1 pessoa não recebe" : `${pessoas.length} pessoas não recebem`}: {motivo}.</span>
        <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setAberto((v) => !v)}>
          {aberto ? "Esconder" : "Ver quem"}
        </button>
      </div>
      {aberto && (
        <div style={{ marginTop: "0.5rem", columns: "2 240px", fontSize: "0.8rem", lineHeight: 1.6 }}>
          {pessoas.map((p) => {
            const ate = ausentes?.get(p.id);
            return (
              <div key={p.id} title={p.nome}>
                {shortName(p.nome)} <span className="soft">{ate ? `até ${formatDate(ate)}` : "sem retorno previsto"}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
