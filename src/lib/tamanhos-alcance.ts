/**
 * Do lado do servidor (página Tamanhos e actions). Sem "use server": não é endpoint.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

/**
 * Quem vê os tamanhos de quem (LUIZ, 04/12/2026).
 *
 *   - DP (proprietário, administrador e a marca DP), Equipe de Segurança e
 *     Gerencial: a empresa toda;
 *   - gestor: a própria cadeia (`my_managed_memberships`);
 *   - os demais: só os próprios, pela janela "Meus tamanhos" do menu do usuário.
 *
 * A RLS das tabelas abre só o que é da própria pessoa. A tela Tamanhos e a ficha
 * de outra pessoa leem com o service client DEPOIS desta decisão, que por isso
 * mora num lugar só (página e actions usam a mesma).
 */
export type AlcanceDeTamanhos =
  | { empresa: true }
  | { empresa: false; ids: Set<string> };

export async function alcanceDeTamanhos(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  quem: { userId: string; role: string; isDp: boolean; isSeguranca: boolean },
): Promise<AlcanceDeTamanhos> {
  if (quem.role === "owner" || quem.role === "admin" || quem.role === "manager" || quem.isDp || quem.isSeguranca) {
    return { empresa: true };
  }
  if (quem.role !== "team_lead") return { empresa: false, ids: new Set() };
  const { data } = await supabase.rpc("my_managed_memberships").eq("tenant_id", tenantId);
  const ids = new Set(((data ?? []) as { user_id: string }[]).map((c) => c.user_id));
  ids.delete(quem.userId);
  return { empresa: false, ids };
}

export function alcanca(a: AlcanceDeTamanhos, userId: string): boolean {
  return a.empresa || a.ids.has(userId);
}
