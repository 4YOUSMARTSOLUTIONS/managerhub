"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ComunicadoModal } from "@/components/comunicados/ComunicadoModal";
import type { BannerDoInicio } from "@/lib/inicio";

const TROCA_A_CADA = 7_000;

/**
 * O banner do Feed (LUIZ, 07/12/2026): os comunicados que a pessoa recebeu,
 * com imagem e dentro da data escolhida por quem enviou, passando sozinhos.
 * Clicar abre o comunicado no meio da tela (e conta como visto). Para de passar
 * com o mouse em cima. O comunicado que "sai de quem já abriu" sai daqui ao
 * fechar a janela.
 */
export function BannerComunicados({ banners: iniciais }: { banners: BannerDoInicio[] }) {
  const [banners, setBanners] = useState(iniciais);
  const [atual, setAtual] = useState(0);
  const [parado, setParado] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const n = banners.length;

  useEffect(() => {
    if (n < 2 || parado || aberto) return;
    const id = window.setInterval(() => setAtual((i) => (i + 1) % n), TROCA_A_CADA);
    return () => window.clearInterval(id);
  }, [n, parado, aberto]);

  if (n === 0) return null;
  const b = banners[Math.min(atual, n - 1)];
  const seta = {
    position: "absolute" as const, top: "50%", transform: "translateY(-50%)", width: 32, height: 32, borderRadius: 999,
    border: "none", background: "rgba(3, 6, 14, 0.45)", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
  };

  return (
    <div className="inicio-banner" onMouseEnter={() => setParado(true)} onMouseLeave={() => setParado(false)}>
      <button type="button" onClick={() => setAberto(b.id)} aria-label={`Abrir o comunicado: ${b.titulo}`} title={b.titulo}
        style={{ display: "block", width: "100%", height: "100%", padding: 0, border: "none", background: "none", cursor: "pointer" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- link assinado do bucket privado, que expira */}
        <img src={b.url} alt={b.titulo} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
      </button>
      {n > 1 && (
        <>
          <button type="button" aria-label="Comunicado anterior" onClick={() => setAtual((i) => (i - 1 + n) % n)} style={{ ...seta, left: 10 }}><ChevronLeft size={18} /></button>
          <button type="button" aria-label="Próximo comunicado" onClick={() => setAtual((i) => (i + 1) % n)} style={{ ...seta, right: 10 }}><ChevronRight size={18} /></button>
          <div style={{ position: "absolute", bottom: 8, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 6 }}>
            {banners.map((x, i) => (
              <button key={x.id} type="button" aria-label={`Ir para o comunicado ${i + 1}`} aria-current={i === atual}
                onClick={() => setAtual(i)}
                style={{ width: i === atual ? 18 : 7, height: 7, borderRadius: 999, border: "none", padding: 0, cursor: "pointer", background: i === atual ? "#fff" : "rgba(255,255,255,0.55)", transition: "width 0.2s" }} />
            ))}
          </div>
        </>
      )}
      {aberto && (
        <ComunicadoModal
          id={aberto}
          onClose={() => {
            if (banners.find((x) => x.id === aberto)?.someAoAbrir) {
              setBanners((xs) => xs.filter((x) => x.id !== aberto));
              setAtual(0);
            }
            setAberto(null);
          }}
        />
      )}
    </div>
  );
}
