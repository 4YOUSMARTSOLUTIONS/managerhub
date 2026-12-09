"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Eye } from "lucide-react";
import { confirmDialog } from "@/components/ui/confirm";
import { iniciarVerComo } from "@/lib/actions/ver-como";
import { shortName } from "@/lib/format";

/** "Ver como" (LUIZ, 09/12/2026): só aparece para o Proprietário. */
export function BotaoVerComo({ alvoId, nome }: { alvoId: string; nome: string }) {
  const [abrindo, setAbrindo] = useState(false);

  async function abrir() {
    const ok = await confirmDialog({
      title: `Ver como ${shortName(nome)}`,
      message: "Por 30 minutos você navega pelo sistema com o acesso dessa pessoa, só para ver: nada pode ser gravado. Ela não é avisada, e o uso fica registrado em Logs do sistema.",
      confirmLabel: "Ver como",
      tone: "primary",
    });
    if (!ok) return;
    setAbrindo(true);
    const r = await iniciarVerComo(alvoId);
    if (r.error) { setAbrindo(false); toast.error(r.error); return; }
    // recarga inteira: menu, telas e permissões passam a ser os da pessoa
    window.location.assign("/dashboard");
  }

  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void abrir()} disabled={abrindo} style={{ gap: "0.35rem" }}
      title="Ver o sistema com o acesso desta pessoa (somente leitura)">
      <Eye size={14} /> {abrindo ? "Abrindo…" : "Ver como"}
    </button>
  );
}
