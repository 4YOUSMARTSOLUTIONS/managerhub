"use client";

import { useEffect, useState } from "react";
import { Eye, LogOut } from "lucide-react";
import { sairDoVerComo } from "@/lib/actions/ver-como";
import { linkDoPerfil } from "@/lib/pessoas";

/**
 * A faixa do "Ver como" (LUIZ, 09/12/2026), no topo de toda tela enquanto ele
 * está aberto: de quem é o acesso, que é somente leitura, quanto falta e o
 * botão de sair.
 */
export function FaixaVerComo({ alvoId, nome, expira }: { alvoId: string; nome: string; expira: string }) {
  const [agora, setAgora] = useState(() => Date.now());
  const [saindo, setSaindo] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setAgora(Date.now()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  const fim = Date.parse(expira);
  const minutos = Number.isFinite(fim) ? Math.max(0, Math.ceil((fim - agora) / 60_000)) : null;
  const acabou = minutos === 0;

  async function sair() {
    setSaindo(true);
    const r = await sairDoVerComo();
    window.location.assign(r.alvo ? linkDoPerfil(r.alvo) : linkDoPerfil(alvoId));
  }

  return (
    <div role="status" style={{
      position: "sticky", top: 0, zIndex: 35, display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap",
      background: "var(--mh-warning-soft)", border: "1px solid var(--mh-warning)", borderRadius: 10,
      padding: "0.5rem 0.8rem", marginBottom: "0.9rem", fontSize: "0.86rem",
    }}>
      <Eye size={16} style={{ color: "var(--mh-warning)", flexShrink: 0 }} aria-hidden />
      <span style={{ flex: 1, minWidth: 200 }}>
        {acabou ? (
          <>O Ver como de <strong>{nome}</strong> terminou. Volte ao seu acesso.</>
        ) : (
          <>Vendo como <strong>{nome}</strong> · somente leitura{minutos !== null && <> · termina em {minutos} min</>}</>
        )}
      </span>
      <button type="button" className="btn btn-sm btn-primary" onClick={() => void sair()} disabled={saindo} style={{ gap: "0.35rem" }}>
        <LogOut size={14} /> {saindo ? "Saindo…" : acabou ? "Voltar ao meu acesso" : "Sair do Ver como"}
      </button>
    </div>
  );
}
