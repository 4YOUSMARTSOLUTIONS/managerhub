import { cookies } from "next/headers";

export const THEME_COOKIE = "mh_theme";
export type Theme = "light" | "dark";

/**
 * Tema padrão do produto: claro desde 08/12/2026 (antes, escuro). Só muda se o
 * usuário escolher outro no menu; quem já escolheu tem o cookie e fica como está.
 */
export const DEFAULT_THEME: Theme = "light";

/** Tema ativo, lido no servidor — evita flash de tema errado (FOUC). */
export async function getTheme(): Promise<Theme> {
  const cookieStore = await cookies();
  const escolhido = cookieStore.get(THEME_COOKIE)?.value;
  return escolhido === "light" || escolhido === "dark" ? escolhido : DEFAULT_THEME;
}
