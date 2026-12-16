import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getAuthUser, getIsSuperAdmin, trocaDeSenhaPendente, verComoAtivo } from "@/lib/auth-cache";
import type { Enums } from "@/types/database";

/**
 * Contexto para uso dentro de Server Actions (não redireciona, lança erro).
 * Retorna o cliente, o usuário e o tenant ativo.
 *
 * Owner de plataforma (super admin): opera na EMPRESA SELECIONADA no topo
 * (`my_active_tenant`), como papel "owner" — mesmo sem membership. Assim as
 * actions gravam/leem na empresa certa, igual ao `requireContext`.
 *
 * `cache()`: várias actions chamam isto mais de uma vez no mesmo request, e cada
 * chamada custava de 3 a 4 idas ao banco ANTES de qualquer trabalho útil. É o custo
 * que o usuário sente ao clicar em salvar.
 */
const contextoDaAcao = cache(async function contextoDaAcao() {
  const supabase = await createClient();
  const [user, isSuper] = await Promise.all([getAuthUser(), getIsSuperAdmin()]);
  if (!user) throw new Error("Sessão expirada. Faça login novamente.");

  /**
   * Senha ainda é a que a administração cadastrou: nenhuma escrita antes da troca.
   *
   * O redirect do proxy não serve para isto. Ele responde 307, que preserva o
   * método, e o Next despacha server action por id e não por rota: a action
   * rodaria no destino do redirect. A trava de escrita precisa estar aqui.
   *
   * Custo zero no caminho comum: a resposta veio dentro do token que o
   * `getAuthUser` já leu. Só quando o token não carrega a informação (`null`) é
   * que se paga uma ida ao banco.
   */
  const pendente = user.trocaPendente ?? (await trocaDeSenhaPendente());
  if (pendente) {
    throw new Error("Defina uma senha própria antes de usar o sistema.");
  }

  if (isSuper) {
    const { data: activeId } = await supabase.rpc("my_active_tenant");
    if (activeId) {
      return {
        supabase, userId: user.id, tenantId: activeId as string, role: "owner" as Enums<"member_role">,
        isHr: false, isGente: false, isDp: true,
      };
    }
  }

  const { data } = await supabase
    .from("memberships")
    .select("tenant_id, role, is_active, is_hr, is_gente, tenants(status)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1);

  const membership = data?.[0];
  if (!membership) throw new Error("Nenhuma empresa associada.");

  // O requireContext das PÁGINAS já recusava usuário desativado e empresa
  // suspensa, mas as server actions não: um funcionário desligado continuava
  // gravando até o token dele expirar, porque o proxy valida a assinatura do JWT
  // localmente e não sabe do desligamento.
  if (membership.is_active === false) {
    throw new Error("Seu acesso foi desativado. Procure a administração.");
  }
  const status = (membership.tenants as unknown as { status: string } | null)?.status;
  if (status && status !== "active") {
    throw new Error("O acesso da empresa está suspenso.");
  }

  return {
    supabase,
    userId: user.id,
    tenantId: membership.tenant_id,
    role: membership.role,
    /** Departamento Pessoal (`memberships.is_hr`, que a tela chamava de RH): atribuição, não perfil */
    isHr: membership.is_hr,
    /** Área de Gente: só LÊ o pessoal da empresa; nenhuma action de escrita a aceita */
    isGente: membership.is_gente === true,
    /** departamento pessoal: proprietário, administrador ou quem tem a marca DP */
    isDp: membership.role === "owner" || membership.role === "admin" || membership.is_hr,
  };
});

/** O que a tela mostra quando uma ação tenta gravar no "Ver como". */
export const MSG_VER_COMO = "No Ver como é só leitura. Saia do Ver como para fazer alterações.";

/**
 * O contexto das actions. No "Ver como" (LUIZ, 09/12/2026) ele RECUSA: toda
 * action grava até prova em contrário, e quem não grava usa
 * `actionContextLeitura`. O banco também trava a consulta em somente leitura;
 * esta é a segunda camada, que segura o que não passa pelo banco (arquivos,
 * e-mails e o cliente de serviço).
 */
export const actionContext = cache(async function actionContext() {
  if (await verComoAtivo()) throw new Error(MSG_VER_COMO);
  return contextoDaAcao();
});

/**
 * A mesma recusa, para as actions que não passam pelo `actionContext`
 * (cadastro de usuário, plataforma, módulos, RV, troca de senha).
 */
export async function recusarNoVerComo(): Promise<void> {
  if (await verComoAtivo()) throw new Error(MSG_VER_COMO);
}

/**
 * Para actions que SÓ LEEM (carregar o Feed, os comentários, um documento): no
 * "Ver como" elas respondem com o acesso da pessoa vista. Nunca usar numa
 * action que grava, envia e-mail ou mexe em arquivo.
 */
export const actionContextLeitura = contextoDaAcao;

/**
 * Mesmo contexto, com uma trava: só passa owner ou admin.
 *
 * Existe desde que o Gerencial passou a ENTRAR em /configuracoes. A RLS já
 * recusa a escrita dele em todas aquelas tabelas, mas recusa em silêncio: um
 * `update` que não casa com a policy afeta zero linha e volta sem erro, e as
 * actions de catálogo não olham o retorno. O usuário clicaria em "Excluir" e
 * veria a tela recarregar com o item intacto, sem entender o motivo.
 *
 * Aqui a recusa vira erro com nome. E é a segunda camada que o AGENTS.md pede:
 * a guarda no corpo não confia só no grant, porque um afrouxamento futuro de
 * policy não pode virar edição sem que ninguém perceba.
 */
export async function adminActionContext() {
  const ctx = await actionContext();
  if (ctx.role !== "owner" && ctx.role !== "admin") {
    throw new Error("Apenas proprietário e administrador podem alterar as configurações.");
  }
  return ctx;
}

/**
 * A mesma trava, um degrau mais larga: passa também o DP.
 *
 * Vale só no departamento pessoal (cadastro de colaborador, férias e
 * afastamentos, punições e remuneração variável). Todo o resto de
 * /configuracoes continua no `adminActionContext`, e a divisão precisa ser feita
 * action por action: trocar uma pela outra por engano é o tipo de erro que a RLS
 * não denuncia, porque lá o DP também está autorizado nessas tabelas.
 *
 * O que esta função NÃO cobre, de propósito: `removeUser`. A `setUserPassword`
 * não passa por ela: usa o `actionContext`, e quem pode redefinir a senha de
 * quem (DP, marca "Redefine senha") é decidido no banco (`redefinir_senha_bloqueio`).
 * E a troca de perfil de acesso é barrada no banco, pelo trigger
 * `memberships_rh_nao_define_papel`, não aqui.
 */
export async function dpActionContext() {
  const ctx = await actionContext();
  if (!ctx.isDp) {
    throw new Error("Apenas proprietário, administrador e DP podem alterar o departamento pessoal.");
  }
  return ctx;
}
