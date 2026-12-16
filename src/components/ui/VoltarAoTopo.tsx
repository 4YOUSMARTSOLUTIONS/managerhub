"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

/**
 * "Voltar ao topo" (LUIZ, 16/12/2026): a pílula que aparece depois de a pessoa
 * rolar mais de uma tela e meia, presa ao rodapé da coluna (sticky), no mesmo
 * estilo do aviso de publicações novas, que fica preso no alto. Fica no fim
 * da coluna de um container flex em coluna; o canto da direita é do chat.
 */
export function VoltarAoTopo() {
  const [ver, setVer] = useState(false);

  useEffect(() => {
    const conferir = () => setVer(window.scrollY > window.innerHeight * 1.5);
    conferir();
    window.addEventListener("scroll", conferir, { passive: true });
    window.addEventListener("resize", conferir);
    return () => {
      window.removeEventListener("scroll", conferir);
      window.removeEventListener("resize", conferir);
    };
  }, []);

  if (!ver) return null;

  function subir() {
    const semAnimacao = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: semAnimacao ? "auto" : "smooth" });
  }

  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={subir}
      style={{ position: "sticky", bottom: "1rem", alignSelf: "center", zIndex: 20, borderRadius: 999, gap: "0.35rem", boxShadow: "var(--mh-shadow-e3)" }}>
      <ArrowUp size={14} aria-hidden /> Voltar ao topo
    </button>
  );
}
