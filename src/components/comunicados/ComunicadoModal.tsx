"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Megaphone } from "lucide-react";
import { Markdown } from "@/components/conhecimento/Markdown";
import { ProfileDialog } from "@/components/ProfileDialog";
import { TamanhosDialog } from "@/components/TamanhosDialog";
import { abrirComunicado } from "@/lib/actions/comunicados";
import { formatDate } from "@/lib/format";
import type { ComunicadoAberto } from "@/lib/comunicados";

const semInscricao = () => () => {};

/**
 * O comunicado aberto no meio da tela (LUIZ, 04/12/2026): banner, título,
 * texto e o botão de ação. Vem do sininho, da lista de Comunicados, do aviso
 * no celular ou sozinho ao entrar (destaque).
 *
 * Abrir marca como visto (é o que o acompanhamento conta). Com `previa`, desenha
 * o que o editor mandou, sem ler nem marcar nada.
 *
 * Desenhado num portal no <body>: aberto de dentro de outro elemento com
 * backdrop-filter (o menu, o perfil), o position: fixed ficaria preso a ele.
 * Fecha pelo X ou por Fechar, nunca por clique no fundo.
 */
export function ComunicadoModal({
  id, previa, onClose, zIndex = 75,
}: {
  id?: string;
  previa?: ComunicadoAberto;
  onClose: () => void;
  zIndex?: number;
}) {
  const router = useRouter();
  const [lido, setLido] = useState<ComunicadoAberto | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tamanhos, setTamanhos] = useState(false);
  const [perfil, setPerfil] = useState(false);
  // só no navegador (o portal precisa do <body>); no servidor e na hidratação, nada
  const noNavegador = useSyncExternalStore(semInscricao, () => true, () => false);

  useEffect(() => {
    if (previa || !id) return;
    let vivo = true;
    abrirComunicado(id).then((r) => {
      if (!vivo) return;
      if ("error" in r) setErro(r.error);
      else setLido(r);
    });
    return () => { vivo = false; };
  }, [id, previa]);

  const c = previa ?? lido;

  function acionar() {
    if (!c?.botaoDestino) return;
    if (c.botaoDestino === "acao:meus_tamanhos") { setTamanhos(true); return; }
    if (c.botaoDestino === "acao:meu_perfil") { setPerfil(true); return; }
    if (c.botaoDestino.startsWith("/")) { onClose(); router.push(c.botaoDestino); }
  }

  if (!noNavegador) return null;

  return createPortal(
    <>
      <div
        className="mh-folha-fundo"
        style={{
          position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
          display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "6vh 1rem", zIndex, overflowY: "auto",
        }}
      >
        <div className="card mh-folha" style={{ width: "100%", maxWidth: 620, boxShadow: "var(--mh-shadow-e3)", overflow: "hidden", position: "relative" }}>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            style={{
              position: "absolute", top: 10, right: 10, zIndex: 3, width: 32, height: 32, borderRadius: 999,
              border: "none", cursor: "pointer", fontSize: "1.2rem", lineHeight: 1,
              background: c?.bannerUrl ? "rgba(3, 6, 14, 0.55)" : "transparent",
              color: c?.bannerUrl ? "#fff" : "var(--text-muted)",
            }}
          >
            ×
          </button>

          {erro ? (
            <div className="mh-folha-corpo" style={{ padding: "2rem 1.5rem" }}>
              <p style={{ margin: 0, fontSize: "0.9rem" }}>{erro}</p>
            </div>
          ) : !c ? (
            <div className="mh-folha-corpo" style={{ padding: "2rem 1.5rem" }}>
              <p className="soft" style={{ margin: 0, fontSize: "0.9rem" }}>Carregando…</p>
            </div>
          ) : (
            <div className="mh-folha-corpo">
              {c.bannerUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- link assinado do bucket privado, que expira; o otimizador do Next não serve aqui
                <img src={c.bannerUrl} alt="" style={{ display: "block", width: "100%", maxHeight: 300, objectFit: "cover" }} />
              )}
              <div style={{ padding: "1.3rem 1.5rem 0.4rem" }}>
                <div className="soft" style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.74rem", marginBottom: "0.4rem" }}>
                  <Megaphone size={13} />
                  <span>
                    Comunicado{c.enviadoEm ? ` · ${formatDate(c.enviadoEm)}` : " · prévia"}
                    {c.editadoEm ? ` · corrigido em ${formatDate(c.editadoEm)}` : ""}
                  </span>
                </div>
                <h2 style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 0.8rem", lineHeight: 1.3, paddingRight: c.bannerUrl ? 0 : "2rem" }}>{c.titulo}</h2>
                {c.texto.trim() && (
                  <div style={{ fontSize: "0.92rem" }}>
                    <Markdown conteudo={c.texto} imagens={{}} />
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="mh-folha-rodape" style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", padding: "0.9rem 1.5rem", borderTop: c ? "1px solid var(--border)" : undefined }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
            {c?.botaoRotulo && c.botaoDestino && (
              <button type="button" className="btn btn-primary largo-no-celular" onClick={acionar} disabled={!!previa}>
                {c.botaoRotulo}
              </button>
            )}
          </div>
        </div>
      </div>
      {tamanhos && <TamanhosDialog zIndex={zIndex + 10} onClose={() => setTamanhos(false)} />}
      {perfil && <ProfileDialog zIndex={zIndex + 10} onClose={() => setPerfil(false)} onNavegar={() => { setPerfil(false); onClose(); }} />}
    </>,
    document.body,
  );
}
