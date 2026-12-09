"use server";

import { revalidatePath } from "next/cache";
import { actionContext } from "./context";
import { MAX_RAMAL, MAX_SOBRE_MIM, RAMAL_VALIDO } from "@/lib/pessoas";

/**
 * Perfil do colaborador (LUIZ, 09/12/2026): o próprio colaborador grava o
 * ramal e o "Sobre mim". A RPC confere de novo e grava só para auth.uid().
 */
export async function salvarPerfilPublico(ramal: string, sobreMim: string): Promise<{ ok?: true; error?: string }> {
  try {
    const r = ramal.trim();
    const s = sobreMim.trim();
    if (r && (r.length > MAX_RAMAL || !RAMAL_VALIDO.test(r))) return { error: "O ramal leva só números (até 20 caracteres)." };
    if (s.length > MAX_SOBRE_MIM) return { error: `O "Sobre mim" passou de ${MAX_SOBRE_MIM} caracteres.` };
    const { supabase, tenantId, userId } = await actionContext();
    const { error } = await supabase.rpc("perfil_publico_salvar", { p_tenant: tenantId, p_ramal: r, p_sobre: s });
    if (error) return { error: error.message };
    revalidatePath("/pessoas");
    revalidatePath(`/pessoas/${userId}`);
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Algo deu errado. Tente de novo." };
  }
}
