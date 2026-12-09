import { cache } from "react";
import { cookies } from "next/headers";
import { COOKIE_VER_COMO, createClient } from "@/lib/supabase/server";
import { horaDoLogin } from "@/lib/sessao";

/**
 * Identidade do request, resolvida UMA vez.
 *
 * `auth.getUser()` não é uma leitura local: é uma chamada de rede ao serviço de
 * autenticação para validar o token. O app chamava três vezes por navegação (proxy,
 * layout e requireContext) e mais três em toda server action. O `cache()` do React
 * dedupe dentro do mesmo request, sem mudar nenhuma regra de acesso.
 *
 * O proxy continua com a chamada dele: é ela que renova o cookie da sessão, roda em
 * outro contexto e não pode ser dispensada.
 */
export type AuthUser = {
  id: string;
  email: string | null;
  /**
   * Senha ainda é a que a administração cadastrou.
   *
   * `null` quer dizer "o token não carrega essa informação", que é diferente de
   * `false`. Quem precisa de certeza (o layout) chama `trocaDeSenhaPendente`;
   * quem só quer a resposta barata (as server actions) trata `null` como
   * desconhecido e vai ao banco só nesse caso.
   */
  trocaPendente: boolean | null;
  /**
   * Hora do login (segundos, das claims `amr`); 0 quando desconhecida. A
   * contagem de tempo sem uso parte daqui, para o cookie de uma sessão antiga
   * no mesmo aparelho não derrubar quem acabou de entrar.
   */
  entrouEm: number;
};

/** Lê a pendência de troca de dentro do JWT, sem ida ao banco. */
function pendenciaDaClaim(appMetadata: unknown): boolean | null {
  if (!appMetadata || typeof appMetadata !== "object") return null;
  return (appMetadata as { must_change_password?: boolean }).must_change_password === true;
}

/**
 * O "Ver como" aberto nesta consulta (LUIZ, 09/12/2026), conferido pelo banco:
 * o gancho `ver_como_antes_da_consulta` só troca a identidade se o código do
 * cookie for de uma sessão válida do MESMO Proprietário logado. Sem cookie, nem
 * pergunta (o caminho de todo mundo).
 */
export type VerComo = { sessao: string; por: string; alvo: string; alvoNome: string | null; alvoEmail: string | null; expira: string };

export const verComoAtivo = cache(async (): Promise<VerComo | null> => {
  const token = (await cookies()).get(COOKIE_VER_COMO)?.value;
  if (!token) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("ver_como_atual");
  const v = data as unknown as VerComo | null;
  return v?.sessao && v.alvo && v.por ? v : null;
});

/** O usuário do login, sem o "Ver como": abrir e encerrar o Ver como usam este. */
export const getUsuarioReal = cache(async (): Promise<AuthUser | null> => {
  const supabase = await createClient();
  // getClaims valida a assinatura localmente (o projeto assina com ES256 e publica o
  // JWKS); o getUser faria uma ida à rede ao servidor de autenticação a cada request
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (sub) {
    return {
      id: sub,
      email: (data.claims.email as string | undefined) ?? null,
      trocaPendente: pendenciaDaClaim(data.claims.app_metadata),
      entrouEm: horaDoLogin(data.claims as Record<string, unknown>),
    };
  }

  // mesma rede de segurança do middleware: se a validação local não reconheceu,
  // confirma no servidor antes de tratar como deslogado
  const { data: { user } } = await supabase.auth.getUser();
  return user
    ? { id: user.id, email: user.email ?? null, trocaPendente: pendenciaDaClaim(user.app_metadata), entrouEm: 0 }
    : null;
});

/**
 * Quem o sistema considera o usuário desta consulta. No "Ver como", é a pessoa
 * vista (o banco já responde com o acesso dela); a troca de senha e o tempo de
 * login continuam sendo os do Proprietário.
 */
export const getAuthUser = cache(async (): Promise<AuthUser | null> => {
  const real = await getUsuarioReal();
  if (!real) return null;
  const vc = await verComoAtivo();
  if (vc && vc.por === real.id) {
    return { id: vc.alvo, email: vc.alvoEmail, trocaPendente: false, entrouEm: real.entrouEm };
  }
  return real;
});

/**
 * Pendência de troca de senha, versão AUTORITATIVA.
 *
 * A claim do token é uma cópia com validade de um TTL: depois de um reset por
 * administrador, o token que o usuário já tem na mão continua limpo por até uma
 * hora. Esta leitura fecha essa janela na navegação seguinte, e é a que o layout
 * usa. Não recebe parâmetro: a RPC responde só por `auth.uid()`.
 */
export const trocaDeSenhaPendente = cache(async (): Promise<boolean> => {
  // no Ver como, a pendência que importa é a do Proprietário, e ele já passou por ela
  if (await verComoAtivo()) return false;
  const supabase = await createClient();
  const { data } = await supabase.rpc("minha_troca_pendente");
  return Boolean(data);
});

/** Mesma ideia para o super admin, que era verificado duas vezes por navegação. */
export const getIsSuperAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_super_admin");
  return Boolean(data);
});

/** Nome e foto do próprio usuário: uma linha por chave primária, reusada no shell. */
export const getOwnIdentity = cache(async (userId: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("full_name, avatar_url")
    .eq("id", userId)
    .maybeSingle();
  return data;
});
