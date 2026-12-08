"use server";

import { revalidatePath } from "next/cache";
import { actionContext } from "./context";
import type { ActionState } from "./types";
import type { Enums } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { souGestorDe } from "@/lib/team";

function isAdminRole(role: Enums<"member_role">) {
  return role === "owner" || role === "admin";
}

type Ctx = { supabase: SupabaseClient<Database>; tenantId: string; userId: string; role: Enums<"member_role"> };

/** true se o usuário atual gerencia o colaborador (admin ou gestor direto). */
async function canManageOwner(ctx: Ctx, ownerId: string): Promise<boolean> {
  if (isAdminRole(ctx.role)) return true;
  if (!ownerId || ownerId === ctx.userId) return false;
  return souGestorDe(ctx.supabase, ownerId, ctx.tenantId);
}

/**
 * Uma ação do feedback (check de ações, LUIZ, 08/12/2026): de PDI avulsa, de um
 * feedback pontual ou de uma sessão. `responsavel`: o colaborador (padrão) ou o
 * gestor que registra.
 */
export async function createPdiAction(input: {
  subject_user_id: string; title: string; description?: string | null; due_date?: string | null;
  source_feedback_id?: string | null; source_session_id?: string | null; responsavel?: "colaborador" | "gestor";
}): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const title = (input.title ?? "").trim();
    if (!input.subject_user_id) return { error: "Selecione o colaborador." };
    if (!title) return { error: "Informe o título da ação." };
    if (!(await canManageOwner(ctx, input.subject_user_id))) {
      return { error: "Apenas o gestor do colaborador pode criar ações de PDI." };
    }
    const { error } = await ctx.supabase.from("pdi_actions").insert({
      tenant_id: ctx.tenantId,
      subject_user_id: input.subject_user_id,
      created_by: ctx.userId,
      source_feedback_id: input.source_feedback_id || null,
      source_session_id: input.source_session_id || null,
      responsavel_id: input.responsavel === "gestor" ? ctx.userId : null,
      title,
      description: (input.description ?? "").trim() || null,
      due_date: input.due_date || null,
    });
    if (error) return { error: error.message };
    revalidatePath("/feedbacks");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * `responsavel_id`: nulo = o colaborador; senão quem já era o responsável ou quem
 * edita (o gestor assume a ação).
 */
export async function updatePdiAction(input: {
  id: string; title: string; description?: string | null; due_date?: string | null; responsavel_id?: string | null;
}): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const title = (input.title ?? "").trim();
    if (!title) return { error: "Informe o título da ação." };
    const patch: Database["public"]["Tables"]["pdi_actions"]["Update"] = {
      title, description: (input.description ?? "").trim() || null, due_date: input.due_date || null, updated_at: new Date().toISOString(),
    };
    if (input.responsavel_id !== undefined) {
      const { data: atual } = await ctx.supabase.from("pdi_actions").select("responsavel_id").eq("id", input.id).maybeSingle();
      if (!atual) return { error: "Ação não encontrada." };
      const pedido = input.responsavel_id || null;
      if (pedido !== null && pedido !== ctx.userId && pedido !== atual.responsavel_id) {
        return { error: "O responsável é o colaborador ou o gestor." };
      }
      patch.responsavel_id = pedido;
    }
    const { error } = await ctx.supabase.from("pdi_actions").update(patch).eq("id", input.id);
    if (error) return { error: error.message };
    revalidatePath("/feedbacks");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function deletePdiAction(id: string): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { error } = await ctx.supabase.from("pdi_actions").delete().eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/feedbacks");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Muda o andamento. Concluir e cancelar exigem o gestor (reforçado no banco);
 * o responsável move para "em andamento" e pede a confirmação. `nota` vira um
 * comentário na ação, e é obrigatória para devolver ou cancelar (LUIZ, 08/12/2026).
 */
export async function setPdiStatus(input: { id: string; status: Enums<"pdi_action_status">; nota?: string }): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { data: action } = await ctx.supabase
      .from("pdi_actions").select("subject_user_id, status, responsavel_id").eq("id", input.id).maybeSingle();
    if (!action) return { error: "Ação não encontrada." };
    const isManager = await canManageOwner(ctx, action.subject_user_id);
    const isResponsavel = (action.responsavel_id ?? action.subject_user_id) === ctx.userId;
    const nota = (input.nota ?? "").trim();
    const devolvendo = action.status === "conclusao_solicitada" && (input.status === "em_andamento" || input.status === "pendente");

    if (input.status === "concluida" || input.status === "cancelada") {
      if (!isManager) return { error: "Apenas o gestor pode concluir ou cancelar. Peça a confirmação." };
    } else if (!isManager && !isResponsavel) {
      return { error: "Esta ação está sob a responsabilidade de outra pessoa." };
    }
    if ((input.status === "cancelada" || (devolvendo && isManager)) && !nota) {
      return { error: input.status === "cancelada" ? "Informe o motivo do cancelamento." : "Diga o que falta para concluir." };
    }
    if (nota) {
      const prefixo = input.status === "cancelada" ? "Cancelada: " : devolvendo && isManager ? "Devolvida: " : "";
      const { error: erroNota } = await ctx.supabase.from("pdi_action_comments").insert({
        tenant_id: ctx.tenantId, action_id: input.id, author_id: ctx.userId, body: `${prefixo}${nota}`.slice(0, 2000),
      });
      if (erroNota) return { error: erroNota.message };
    }
    const patch: Database["public"]["Tables"]["pdi_actions"]["Update"] = { status: input.status, updated_at: new Date().toISOString() };
    if (input.status === "concluida") { patch.completed_at = new Date().toISOString(); patch.completed_by = ctx.userId; }
    else { patch.completed_at = null; patch.completed_by = null; }
    const { error } = await ctx.supabase.from("pdi_actions").update(patch).eq("id", input.id);
    if (error) return { error: error.message };
    revalidatePath("/feedbacks");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function addPdiComment(input: { action_id: string; body: string }): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const body = (input.body ?? "").trim();
    if (!body) return { error: "Escreva um comentário." };
    const { error } = await ctx.supabase.from("pdi_action_comments").insert({
      tenant_id: ctx.tenantId, action_id: input.action_id, author_id: ctx.userId, body,
    });
    if (error) return { error: error.message };
    revalidatePath("/feedbacks");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function deletePdiComment(id: string): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { error } = await ctx.supabase.from("pdi_action_comments").delete().eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/feedbacks");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
