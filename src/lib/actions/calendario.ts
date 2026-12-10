"use server";

import { revalidatePath } from "next/cache";
import { actionContext, actionContextLeitura } from "./context";
import type { CategoriaEvento, DadosDoPeriodo } from "@/lib/calendario";

/**
 * Calendário da empresa (LUIZ, 10/12/2026). Tudo pelas RPCs calendario_*, que
 * conferem quem cadastra (Supervisão para cima, owner e admin) e quem edita
 * (quem cadastrou, owner e admin). Todos leem.
 */

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;
const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

export async function carregarPeriodo(de: string, ate: string): Promise<DadosDoPeriodo | { error: string }> {
  try {
    if (!DATA.test(de) || !DATA.test(ate)) return { error: "Período inválido." };
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("calendario_periodo", { p_tenant: tenantId, p_de: de, p_ate: ate });
    if (error) return { error: error.message };
    return data as unknown as DadosDoPeriodo;
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export type DadosDoEvento = {
  titulo: string;
  categoria: CategoriaEvento;
  inicio: string;
  fim: string;
  /** vazio = dia inteiro */
  horaInicio: string;
  horaFim: string;
  unidades: string[];
  local: string;
  descricao: string;
  responsavelId: string;
  anual: boolean;
  avisarVespera: boolean;
};

export async function salvarEvento(id: string | null, d: DadosDoEvento): Promise<{ ok?: true; id?: string; error?: string }> {
  try {
    if (!d.titulo.trim()) return { error: "Informe o título do evento." };
    if (!DATA.test(d.inicio)) return { error: "Informe a data do evento." };
    if (d.fim && !DATA.test(d.fim)) return { error: "Data de término inválida." };
    if (d.horaInicio && !HORA.test(d.horaInicio)) return { error: "Horário de início inválido." };
    if (d.horaFim && !HORA.test(d.horaFim)) return { error: "Horário de término inválido." };
    const { supabase, tenantId } = await actionContext();
    const { data, error } = await supabase.rpc("calendario_salvar", {
      p_tenant: tenantId,
      p_id: id,
      p_dados: {
        titulo: d.titulo, categoria: d.categoria, inicio: d.inicio, fim: d.fim || d.inicio,
        hora_inicio: d.horaInicio || null, hora_fim: d.horaInicio ? d.horaFim || null : null,
        unidades: d.unidades, local: d.local, descricao: d.descricao,
        responsavel_id: d.responsavelId || null, anual: d.anual, avisar_vespera: d.avisarVespera,
      },
    });
    if (error) return { error: error.message };
    revalidatePath("/calendario");
    revalidatePath("/dashboard");
    return { ok: true, id: data as string };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function excluirEvento(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("calendario_excluir", { p_id: id });
    if (error) return { error: error.message };
    revalidatePath("/calendario");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}
