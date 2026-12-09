"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ExternalLink } from "lucide-react";
import { salvarLinkDaEntrevista } from "@/lib/actions/entrevistas";

/**
 * Configurações > Absenteísmos > Entrevista (LUIZ, 09/12/2026): o link do
 * formulário de Entrevista de absenteísmo da AMBEV, que aparece para o gestor
 * na pendência e no e-mail. Os tipos que exigem a entrevista ficam marcados
 * em "Tipos de absenteísmo".
 */
export function EntrevistaConfig({ link: inicial, canEdit }: { link: string | null; canEdit: boolean }) {
  const [link, setLink] = useState(inicial ?? "");
  const [salvo, setSalvo] = useState(inicial ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, start] = useTransition();

  function salvar() {
    setErro(null);
    start(async () => {
      const r = await salvarLinkDaEntrevista(link);
      if (r.error) { setErro(r.error); return; }
      setSalvo(link.trim());
      toast.success("Link salvo.");
    });
  }

  return (
    <div className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.8rem", maxWidth: 760 }}>
      <div>
        <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700 }}>Entrevista de absenteísmo</h3>
        <p className="soft" style={{ margin: "0.3rem 0 0", fontSize: "0.82rem", lineHeight: 1.5 }}>
          No retorno do colaborador de uma ausência cujo tipo exige entrevista (marcado em <strong>Tipos de absenteísmo</strong>),
          o gestor recebe a pendência no sininho, no celular e por e-mail, com o link abaixo. Ele faz a entrevista no sistema
          da AMBEV e marca como realizada em Absenteísmos &gt; Entrevistas. O prazo é de 2 dias úteis depois do retorno;
          atrasada, o gestor é lembrado todo dia, o gestor dele é avisado e ela entra no resumo diário.
        </p>
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
        <span className="label">Link do formulário da AMBEV</span>
        <input className="input" type="url" value={link} onChange={(e) => setLink(e.target.value)} disabled={!canEdit || salvando}
          placeholder="https://..." />
      </label>
      {erro && <p role="alert" style={{ margin: 0, fontSize: "0.8rem", color: "var(--mh-danger)" }}>{erro}</p>}
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        {salvo && (
          <a href={salvo} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm" style={{ gap: "0.35rem" }}>
            <ExternalLink size={14} /> Testar o link
          </a>
        )}
        <span style={{ flex: 1 }} />
        {canEdit && (
          <button type="button" className="btn btn-primary btn-sm" onClick={salvar} disabled={salvando || link.trim() === salvo}>
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        )}
      </div>
    </div>
  );
}
