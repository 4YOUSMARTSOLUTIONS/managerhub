import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

/**
 * Fora do proxy: estáticos e as três peças do aplicativo instalável. O
 * manifesto e o service worker são buscados pelo navegador sem sessão; passando
 * por aqui, viravam redirect para /login e a instalação falhava. A página
 * offline é guardada pelo worker na instalação, e com o redirect ele guardaria
 * a tela de login no lugar dela. `/api/push`, `/api/reunioes-convites`,
 * `/api/avisos-email`, `/api/absenteismo-resumo`, `/api/absenteismo-entrevistas` e `/api/seg-documentos` são chamadas pelo banco, sem
 * sessão, e se autenticam pelo segredo do Vault.
 */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js$|manifest\\.webmanifest$|offline\\.html$|api/push$|api/reunioes-convites$|api/avisos-email$|api/absenteismo-resumo$|api/absenteismo-entrevistas$|api/seg-documentos$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
