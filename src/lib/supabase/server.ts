import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";

/** O cookie do "Ver como" (ver src/lib/ver-como.ts e a migração 20261209150000). */
export const COOKIE_VER_COMO = "mh_ver_como";

/**
 * Cliente do banco com a sessão de quem está logado.
 *
 * Com o "Ver como" aberto (LUIZ, 09/12/2026), toda consulta leva o código no
 * cabeçalho `x-ver-como`, e o banco a responde com o acesso da pessoa vista,
 * em somente leitura. `semVerComo` é para o que precisa agir como o próprio
 * Proprietário (abrir e encerrar o Ver como).
 */
export async function createClient(opts?: { semVerComo?: boolean }) {
  const cookieStore = await cookies();
  const verComo = opts?.semVerComo ? undefined : cookieStore.get(COOKIE_VER_COMO)?.value;

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(verComo && /^[0-9a-f]{64}$/.test(verComo) ? { global: { headers: { "x-ver-como": verComo } } } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // chamado de um Server Component — pode ser ignorado se houver middleware
          }
        },
      },
    },
  );
}
