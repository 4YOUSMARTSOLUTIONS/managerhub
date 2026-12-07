"use server";

import { actionContext } from "./context";
import type { Ausente } from "@/lib/ausentes";

/**
 * Quem está ausente numa data (LUIZ, 07/12/2026), a empresa toda, recortada
 * pelas unidades do seletor do topo. Quem pode ver é decidido no banco
 * (`ausentes_em`): DP, proprietário, administrador, Área de Gente, Gerencial,
 * gestores e quem tem a marca "Vê os ausentes do momento".
 */
export async function ausentesEm(data: string, unidades: string[] | null): Promise<{ lista: Ausente[] } | { error: string }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { error: "Data inválida." };
    const { supabase, tenantId } = await actionContext();
    const { data: linhas, error } = await supabase.rpc("ausentes_em", {
      p_tenant: tenantId, p_data: data, p_unidades: unidades && unidades.length ? unidades : null,
    });
    if (error) return { error: error.message };
    return {
      lista: (linhas ?? []).map((l) => ({
        userId: l.user_id, nome: l.nome ?? "Sem nome", matricula: l.matricula, setor: l.setor, funcao: l.funcao,
        gestor: l.gestor, unidades: l.unidades, tipo: l.tipo, desde: l.desde, ate: l.ate,
        situacao: l.situacao, parcial: l.parcial,
      })),
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Algo deu errado. Tente de novo." };
  }
}
