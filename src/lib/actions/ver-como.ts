"use server";

import { cookies } from "next/headers";
import { COOKIE_VER_COMO, createClient } from "@/lib/supabase/server";
import { getUsuarioReal, verComoAtivo } from "@/lib/auth-cache";

/**
 * Abrir e encerrar o "Ver como" (LUIZ, 09/12/2026). As duas falam com o banco
 * SEM o código no cabeçalho, como o próprio Proprietário: a sessão é aberta e
 * fechada por ele, e é com o login dele que o banco confere tudo.
 */

const TRINTA_MIN = 30 * 60;

export async function iniciarVerComo(alvoId: string): Promise<{ ok?: true; error?: string }> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(alvoId)) return { error: "Pessoa inválida." };
    if (await verComoAtivo()) return { error: "Saia do Ver como antes de abrir outro." };
    const real = await getUsuarioReal();
    if (!real) return { error: "Sessão expirada. Faça login novamente." };
    const supabase = await createClient({ semVerComo: true });
    const { data: vinculo } = await supabase
      .from("memberships").select("tenant_id, role")
      .eq("user_id", real.id).eq("is_active", true)
      .order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (!vinculo || vinculo.role !== "owner") return { error: "Só o Proprietário usa o Ver como." };
    const { data: token, error } = await supabase.rpc("ver_como_iniciar", { p_tenant: vinculo.tenant_id, p_alvo: alvoId });
    if (error || !token) return { error: error?.message ?? "Não foi possível abrir o Ver como." };
    (await cookies()).set(COOKIE_VER_COMO, token, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: TRINTA_MIN,
    });
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Algo deu errado. Tente de novo." };
  }
}

/** Encerra no banco (fica a hora em Logs do sistema) e tira o cookie. Devolve quem foi visto. */
export async function sairDoVerComo(): Promise<{ alvo: string | null }> {
  const loja = await cookies();
  const token = loja.get(COOKIE_VER_COMO)?.value;
  let alvo: string | null = null;
  try {
    alvo = (await verComoAtivo())?.alvo ?? null;
    if (token) {
      const supabase = await createClient({ semVerComo: true });
      await supabase.rpc("ver_como_encerrar", { p_token: token });
    }
  } finally {
    loja.delete(COOKIE_VER_COMO);
  }
  return { alvo };
}
