"use client";

import { useState } from "react";
import { Ruler } from "lucide-react";
import { DetailModal } from "@/components/ui/DetailModal";
import type { TabelaDeMedidas, TipoComMedidas } from "@/lib/tamanhos-medidas";

/**
 * "Ver medidas" (LUIZ, 10/12/2026): a tabela de referência da peça, com o
 * tamanho escolhido em destaque e o desenho de como medir. Abre por cima de
 * Meus tamanhos (z 80) e fecha pelo X.
 */
export function MedidasDoTamanho({ tabela, escolhido }: { tabela: TabelaDeMedidas; escolhido: string | null }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button
        type="button" onClick={() => setAberto(true)}
        style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: 0, border: "none", background: "none", cursor: "pointer", fontSize: "0.74rem", color: "var(--mh-primary-500)", fontWeight: 600 }}
      >
        <Ruler size={12} aria-hidden /> Ver medidas
      </button>
      {aberto && (
        <DetailModal open zIndex={80} width="sm" title={`Medidas: ${tabela.titulo}`} onClose={() => setAberto(false)}>
          <div style={{ display: "flex", gap: "0.9rem", alignItems: "center" }}>
            <div style={{ flexShrink: 0, color: "var(--mh-text-2)" }}><ComoMedir tipo={tabela.tipo} /></div>
            <p style={{ margin: 0, fontSize: "0.84rem" }}>{tabela.comoMedir}</p>
          </div>
          <table className="table table-linha" style={{ fontSize: "0.84rem" }}>
            <thead>
              <tr>
                <th>Tamanho</th>
                {tabela.colunas.map((c) => <th key={c} style={{ textAlign: "right" }}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {tabela.linhas.map((l) => {
                const meu = l.tamanho === escolhido;
                return (
                  <tr key={l.tamanho} style={meu ? { background: "color-mix(in srgb, var(--mh-primary-500) 12%, transparent)", fontWeight: 700 } : undefined}>
                    <td>{l.tamanho}{meu && <span className="soft" style={{ fontWeight: 500, marginLeft: 6 }}>o seu</span>}</td>
                    {l.valores.map((v, i) => <td key={i} style={{ textAlign: "right" }} className="tabular">{v}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>
            Medidas de referência: podem variar um pouco conforme o fornecedor. Entre dois tamanhos, prefira o maior.
          </p>
        </DetailModal>
      )}
    </>
  );
}

/** O desenho de como medir: a peça e a seta da medida. */
function ComoMedir({ tipo }: { tipo: TipoComMedidas }) {
  const seta = { stroke: "var(--mh-primary-500)", strokeWidth: 2.2, fill: "none", strokeLinecap: "round" as const };
  const peca = { stroke: "currentColor", strokeWidth: 2, fill: "none", strokeLinejoin: "round" as const };
  if (tipo === "camisa") {
    return (
      <svg width="92" height="84" viewBox="0 0 92 84" aria-hidden>
        <path d="M30 6 L18 10 L4 24 L14 34 L22 27 L22 78 L70 78 L70 27 L78 34 L88 24 L74 10 L62 6 Q46 16 30 6 Z" {...peca} />
        {/* largura, de uma axila à outra */}
        <path d="M24 32 L68 32 M28 28 L24 32 L28 36 M64 28 L68 32 L64 36" {...seta} />
        {/* comprimento, do ombro à barra */}
        <path d="M58 12 L58 74 M54 16 L58 12 L62 16 M54 70 L58 74 L62 70" {...seta} />
      </svg>
    );
  }
  if (tipo === "calca") {
    return (
      <svg width="92" height="84" viewBox="0 0 92 84" aria-hidden>
        <path d="M22 18 L70 18 L74 80 L52 80 L46 38 L40 80 L18 80 Z" {...peca} />
        <path d="M22 18 L22 10 L70 10 L70 18" {...peca} />
        {/* cintura */}
        <path d="M24 14 L68 14 M28 10.5 L24 14 L28 17.5 M64 10.5 L68 14 L64 17.5" {...seta} />
      </svg>
    );
  }
  return (
    <svg width="92" height="84" viewBox="0 0 92 84" aria-hidden>
      {/* o pé visto de cima, do calcanhar (embaixo) aos dedos (em cima) */}
      <path d="M40 78 C28 78 26 66 28 54 C30 42 26 34 28 24 C30 14 38 8 48 10 C58 12 62 20 60 32 C58 44 60 56 58 66 C56 76 50 78 40 78 Z" {...peca} />
      <path d="M72 12 L72 78 M68 16 L72 12 L76 16 M68 74 L72 78 L76 74" {...seta} />
      <path d="M44 10 L72 10 M40 78 L72 78" stroke="var(--mh-text-3)" strokeWidth={1} strokeDasharray="3 3" fill="none" />
    </svg>
  );
}
