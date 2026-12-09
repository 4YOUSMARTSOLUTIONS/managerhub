"use server";

import { verComoAtivo } from "@/lib/auth-cache";
import { actionContext, actionContextLeitura } from "./context";

export type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  demandaId: string | null;
  plannerBoardId: string | null;
  ticketId: string | null;
  /** comunicado: o sino abre a janela no lugar, sem trocar de tela */
  comunicadoId: string | null;
  /** publicação do Início: o sino leva ao feed com ela aberta no topo */
  feedPostId: string | null;
  isRead: boolean;
  createdAt: string;
};

export async function getNotifications(): Promise<{ items: NotificationRow[]; unread: number }> {
  const { supabase, userId } = await actionContextLeitura();
  const { data } = await supabase
    .from("notifications")
    .select("id, type, title, body, demanda_id, planner_board_id, ticket_id, comunicado_id, feed_post_id, is_read, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  const items = (data ?? []).map((n) => ({
    id: n.id, type: n.type, title: n.title, body: n.body, demandaId: n.demanda_id, plannerBoardId: n.planner_board_id, ticketId: n.ticket_id, comunicadoId: n.comunicado_id, feedPostId: n.feed_post_id, isRead: n.is_read, createdAt: n.created_at,
  }));
  return { items, unread: items.filter((n) => !n.isRead).length };
}

export async function markNotificationsRead(ids?: string[]): Promise<void> {
  // no "Ver como" abrir o sino não marca nada como lido (é só leitura)
  if (await verComoAtivo()) return;
  const { supabase, userId } = await actionContext();
  let q = supabase.from("notifications").update({ is_read: true }).eq("user_id", userId).eq("is_read", false);
  if (ids && ids.length) q = q.in("id", ids);
  await q;
}
