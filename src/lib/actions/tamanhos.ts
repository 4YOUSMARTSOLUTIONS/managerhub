"use server";

import { revalidatePath } from "next/cache";
import { actionContext } from "@/lib/actions/context";
import { createServiceClient } from "@/lib/supabase/admin";
import { alcanca, alcanceDeTamanhos } from "@/lib/tamanhos-alcance";
import { lerOpcoes, ordenarPecas, type MudancaDeTamanho, type TamanhoAtual, type TamanhosDaPessoa } from "@/lib/tamanhos";
import type { ActionState } from "@/lib/actions/types";

/**
 * Tamanhos de uniforme e EPI (LUIZ, 04/12/2026).
 *
 * A escrita é sempre pelas RPCs (`tamanhos_salvar`, `tamanho_peca_salvar`,
 * `tamanho_pecas_ordenar`), com a guarda no banco. A leitura de OUTRA pessoa
 * passa antes por `alcanceDeTamanhos`, a mesma regra da tela Tamanhos, e só
 * então usa o service client (a RLS abre só os da própria pessoa).
 */

const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

type Valores = Record<string, string | null>;

/** Peças, tamanhos atuais e histórico de uma pessoa (o alcance já foi conferido). */
async function lerDaPessoa(tenantId: string, userId: string): Promise<TamanhosDaPessoa> {
  const db = createServiceClient();
  const [{ data: pecas, error: e1 }, { data: atuais, error: e2 }, { data: hist, error: e3 }] = await Promise.all([
    db.from("tamanho_pecas").select("id, nome, opcoes, ordem, ativo").eq("tenant_id", tenantId).eq("ativo", true),
    db.from("colaborador_tamanhos").select("peca_id, tamanho, atualizado_em, atualizado_por")
      .eq("tenant_id", tenantId).eq("user_id", userId),
    db.from("colaborador_tamanhos_historico").select("id, peca_nome, de, para, alterado_em, alterado_por")
      .eq("tenant_id", tenantId).eq("user_id", userId)
      .order("alterado_em", { ascending: false }).order("id").limit(200),
  ]);
  const falha = e1 ?? e2 ?? e3;
  if (falha) throw new Error("Não foi possível carregar os tamanhos.");

  // nomes de quem alterou no lugar da pessoa (o DP)
  const autores = [...new Set([
    ...(atuais ?? []).map((a) => a.atualizado_por),
    ...(hist ?? []).map((h) => h.alterado_por),
  ].filter((id): id is string => !!id && id !== userId))];
  const nomes = new Map<string, string>();
  if (autores.length > 0) {
    const { data: perfis } = await db.from("profiles").select("id, full_name").in("id", autores);
    for (const p of perfis ?? []) nomes.set(p.id, p.full_name ?? "");
  }

  const porPeca: Record<string, TamanhoAtual> = {};
  for (const a of atuais ?? []) {
    porPeca[a.peca_id] = {
      tamanho: a.tamanho,
      em: a.atualizado_em,
      porOutro: a.atualizado_por && a.atualizado_por !== userId ? nomes.get(a.atualizado_por) || "Departamento pessoal" : null,
    };
  }
  const historico: MudancaDeTamanho[] = (hist ?? []).map((h) => {
    const peloDp = !!h.alterado_por && h.alterado_por !== userId;
    return {
      id: h.id, pecaNome: h.peca_nome, de: h.de, para: h.para, em: h.alterado_em,
      porNome: peloDp ? nomes.get(h.alterado_por as string) || "Departamento pessoal" : null,
      peloDp,
    };
  });
  return { pecas: ordenarPecas(pecas ?? []), atuais: porPeca, historico };
}

/** "Meus tamanhos": o que a própria pessoa vê no menu do usuário. */
export async function meusTamanhos(): Promise<TamanhosDaPessoa | { error: string }> {
  try {
    const { tenantId, userId } = await actionContext();
    return await lerDaPessoa(tenantId, userId);
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** A própria pessoa grava. Só vão as peças que ela mudou. */
export async function salvarMeusTamanhos(valores: Valores): Promise<{ ok: true; alterados: number } | { error: string }> {
  try {
    const { supabase, tenantId, userId } = await actionContext();
    const { data, error } = await supabase.rpc("tamanhos_salvar", { p_tenant: tenantId, p_user: userId, p_tamanhos: valores });
    if (error) return { error: error.message };
    revalidatePath("/tamanhos");
    return { ok: true, alterados: data ?? 0 };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** A ficha de outra pessoa na tela Tamanhos: só dentro do alcance de quem pede. */
export async function tamanhosDe(userId: string): Promise<TamanhosDaPessoa | { error: string }> {
  try {
    const ctx = await actionContext();
    const { data: daSeguranca } = await ctx.supabase.rpc("is_safety_member", { p_tenant: ctx.tenantId });
    const alcance = await alcanceDeTamanhos(ctx.supabase, ctx.tenantId, {
      userId: ctx.userId, role: ctx.role, isDp: ctx.isDp, isSeguranca: daSeguranca === true,
    });
    if (!alcanca(alcance, userId)) return { error: "Você não tem acesso aos tamanhos desta pessoa." };
    return await lerDaPessoa(ctx.tenantId, userId);
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** O DP preenche ou corrige no lugar da pessoa; o histórico guarda quem foi. */
export async function salvarTamanhosDe(userId: string, valores: Valores): Promise<{ ok: true; alterados: number } | { error: string }> {
  try {
    const { supabase, tenantId, isDp } = await actionContext();
    if (!isDp) return { error: "Só o departamento pessoal altera os tamanhos de outra pessoa." };
    const { data, error } = await supabase.rpc("tamanhos_salvar", { p_tenant: tenantId, p_user: userId, p_tamanhos: valores });
    if (error) return { error: error.message };
    revalidatePath("/tamanhos");
    return { ok: true, alterados: data ?? 0 };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** Catálogo (Configurações > Colaboradores > Tamanhos de uniforme): criar ou alterar uma peça. */
export async function salvarPecaDeTamanho(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { supabase, tenantId, isDp } = await actionContext();
    if (!isDp) return { error: "Só o departamento pessoal altera as peças e os tamanhos." };
    const id = String(formData.get("id") ?? "").trim() || null;
    const nome = String(formData.get("nome") ?? "").trim();
    const opcoes = lerOpcoes(String(formData.get("opcoes") ?? ""));
    // a caixa "Em uso" só existe na edição; peça nova nasce em uso
    const ativo = id ? formData.get("ativo") === "on" : true;
    if (!nome) return { error: "Informe o nome da peça." };
    if (opcoes.length === 0) return { error: "Informe ao menos um tamanho." };
    const { error } = await supabase.rpc("tamanho_peca_salvar", {
      p_tenant: tenantId, p_id: id, p_nome: nome, p_opcoes: opcoes, p_ativo: ativo,
    });
    if (error) return { error: error.message };
    revalidatePath("/configuracoes");
    revalidatePath("/tamanhos");
    return { ok: true, message: id ? "Peça atualizada." : "Peça criada." };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** Catálogo: a nova ordem de exibição (lista completa de ids). */
export async function ordenarPecasDeTamanho(ids: string[]): Promise<{ ok: true } | { error: string }> {
  try {
    const { supabase, tenantId, isDp } = await actionContext();
    if (!isDp) return { error: "Só o departamento pessoal altera as peças e os tamanhos." };
    const { error } = await supabase.rpc("tamanho_pecas_ordenar", { p_tenant: tenantId, p_ids: ids });
    if (error) return { error: error.message };
    revalidatePath("/configuracoes");
    revalidatePath("/tamanhos");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}
