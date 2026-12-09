"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { salvarPerfilPublico } from "@/lib/actions/pessoas";
import { MAX_RAMAL, MAX_SOBRE_MIM } from "@/lib/pessoas";

/**
 * Ramal e "Sobre mim", preenchidos pelo próprio colaborador (LUIZ,
 * 09/12/2026). Em Meu perfil e no próprio perfil em /pessoas.
 */
export function EditorDoPerfilPublico({
  ramal: ramalInicial, sobreMim: sobreInicial, onSalvo, onCancelar,
}: {
  ramal: string | null;
  sobreMim: string | null;
  onSalvo?: (v: { ramal: string | null; sobreMim: string | null }) => void;
  onCancelar?: () => void;
}) {
  const [ramal, setRamal] = useState(ramalInicial ?? "");
  const [sobre, setSobre] = useState(sobreInicial ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, start] = useTransition();
  const mudou = ramal.trim() !== (ramalInicial ?? "") || sobre.trim() !== (sobreInicial ?? "");

  function salvar() {
    setErro(null);
    start(async () => {
      const r = await salvarPerfilPublico(ramal, sobre);
      if (r.error) { setErro(r.error); return; }
      toast.success("Perfil atualizado.");
      onSalvo?.({ ramal: ramal.trim() || null, sobreMim: sobre.trim() || null });
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
      <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", maxWidth: 220 }}>
        <span className="label">Ramal</span>
        <input className="input" inputMode="tel" maxLength={MAX_RAMAL} value={ramal} placeholder="Ex.: 2045"
          onChange={(e) => setRamal(e.target.value)} disabled={salvando} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
        <span className="label">Sobre mim</span>
        <textarea className="input" rows={3} maxLength={MAX_SOBRE_MIM} value={sobre} disabled={salvando}
          placeholder="Em uma frase, o que você faz e quando falar com você. Ex.: Cuido das rotas da Filial, fale comigo sobre entregas."
          onChange={(e) => setSobre(e.target.value)} style={{ resize: "vertical" }} />
        <span className="soft" style={{ fontSize: "0.72rem", alignSelf: "flex-end" }}>{sobre.length}/{MAX_SOBRE_MIM}</span>
      </label>
      {erro && <p role="alert" style={{ margin: 0, fontSize: "0.8rem", color: "var(--mh-danger)" }}>{erro}</p>}
      <div style={{ display: "flex", gap: "0.4rem", justifyContent: "flex-end" }}>
        {onCancelar && <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelar} disabled={salvando}>Cancelar</button>}
        <button type="button" className="btn btn-primary btn-sm" onClick={salvar} disabled={salvando || !mudou}>
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
      <p className="soft" style={{ margin: 0, fontSize: "0.74rem" }}>
        O ramal e o &quot;Sobre mim&quot; aparecem no seu perfil e no diretório Pessoas, para a empresa toda.
      </p>
    </div>
  );
}
