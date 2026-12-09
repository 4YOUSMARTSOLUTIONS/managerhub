"use server";

import { revalidatePath } from "next/cache";
import { actionContext, actionContextLeitura } from "./context";
import type { ListaDeEntrevistas } from "@/lib/entrevistas";

/**
 * Entrevista de absenteísmo (LUIZ, 09/12/2026). Tudo pelas RPCs
 * absenteismo_entrevista*, que conferem quem alcança e quem pode marcar.
 */

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

export async function listarEntrevistas(de: string, ate: string): Promise<ListaDeEntrevistas | { error: string }> {
  try {
    if (!DATA.test(de) || !DATA.test(ate)) return { error: "Período inválido." };
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("absenteismo_entrevistas_lista", { p_tenant: tenantId, p_de: de, p_ate: ate });
    if (error) return { error: error.message };
    const r = data as unknown as ListaDeEntrevistas;
    return { link: r?.link ?? null, ligado: !!r?.ligado, itens: r?.itens ?? [] };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function registrarEntrevista(id: string, data: string): Promise<{ ok?: true; error?: string }> {
  try {
    if (!DATA.test(data)) return { error: "Informe a data da entrevista." };
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("absenteismo_entrevista_registrar", { p_id: id, p_data: data });
    if (error) return { error: error.message };
    revalidatePath("/absenteismos");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function desfazerEntrevista(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("absenteismo_entrevista_desfazer", { p_id: id });
    if (error) return { error: error.message };
    revalidatePath("/absenteismos");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function dispensarEntrevista(id: string, motivo: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("absenteismo_entrevista_dispensar", { p_id: id, p_motivo: motivo });
    if (error) return { error: error.message };
    revalidatePath("/absenteismos");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function salvarLinkDaEntrevista(link: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { error } = await supabase.rpc("absenteismo_entrevista_link_salvar", { p_tenant: tenantId, p_link: link });
    if (error) return { error: error.message };
    revalidatePath("/configuracoes");
    revalidatePath("/absenteismos");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}
