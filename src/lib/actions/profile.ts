"use server";

import { revalidatePath } from "next/cache";
import { actionContext, actionContextLeitura, recusarNoVerComo } from "./context";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getAuthUser } from "@/lib/auth-cache";
import { redirect } from "next/navigation";
import { verifyOwnPassword } from "./verify-password";
import type { ActionState } from "./types";
import { AVATAR_BUCKET, AVATAR_MAX_BYTES, AVATAR_SIZE, cabecalhoDaImagem } from "@/lib/avatar";

/** Mesmo mínimo do setUserPassword (caminho administrativo): uma regra só no sistema. */
const MIN_SENHA = 8;

export type OwnProfile = {
  fullName: string | null;
  email: string | null;
  cpf: string | null;
  phone: string | null;
  birthDate: string | null;
  gender: string | null;
  avatarPath: string | null;
  role: string;
  company: string | null;
  employeeCode: string | null;
  admissionDate: string | null;
  department: string | null;
  subdepartment: string | null;
  position: string | null;
  manager: string | null;
  /** o link do próprio perfil em /pessoas */
  userId: string;
  /** preenchidos pelo próprio colaborador (09/12/2026) */
  ramal: string | null;
  sobreMim: string | null;
};

/** Ficha do próprio usuário. Só leitura: quem mantém esses dados é a administração. */
export async function getOwnProfile(): Promise<OwnProfile | null> {
  const { supabase, userId, tenantId, role } = await actionContextLeitura();

  const [{ data: p }, { data: pessoais }, { data: m }, { data: t }, { data: publico }] = await Promise.all([
    supabase.from("profiles").select("full_name, avatar_url").eq("id", userId).maybeSingle(),
    // CPF, telefone, nascimento, sexo e e-mail não são mais legíveis pela chave pública:
    // a RLS libera a LINHA do colega e não tem granularidade de coluna, então
    // qualquer funcionário lia a base inteira pelo PostgREST. Vêm por RPC, que
    // filtra por auth.uid() e não aceita parâmetro.
    supabase.rpc("meu_perfil_pessoal").maybeSingle(),
    supabase
      .from("memberships")
      .select("employee_code, admission_date, manager_id, departments(name), subdepartments(name), positions(name)")
      .eq("user_id", userId).eq("tenant_id", tenantId).maybeSingle(),
    supabase.from("tenants").select("name").eq("id", tenantId).maybeSingle(),
    // ramal e "Sobre mim" (o que os colegas veem no perfil)
    supabase.rpc("pessoa_perfil", { p_tenant: tenantId, p_user: userId }),
  ]);
  const pub = (publico ?? null) as { ramal?: string | null; sobreMim?: string | null } | null;
  if (!p) return null;

  // o gestor é outra pessoa: busca à parte para não depender de embed ambíguo
  let manager: string | null = null;
  if (m?.manager_id) {
    const { data: g } = await supabase.from("profiles").select("full_name").eq("id", m.manager_id).maybeSingle();
    manager = g?.full_name ?? null;
  }

  const nome = (x: unknown) => (x as { name: string } | null)?.name ?? null;
  return {
    fullName: p.full_name, email: pessoais?.email ?? null,
    cpf: pessoais?.cpf ?? null, phone: pessoais?.phone ?? null,
    birthDate: pessoais?.birth_date ?? null, gender: pessoais?.gender ?? null,
    avatarPath: p.avatar_url,
    role, company: t?.name ?? null,
    employeeCode: m?.employee_code ?? null,
    admissionDate: m?.admission_date ?? null,
    department: nome(m?.departments), subdepartment: nome(m?.subdepartments),
    position: nome(m?.positions), manager,
    userId, ramal: pub?.ramal ?? null, sobreMim: pub?.sobreMim ?? null,
  };
}

/**
 * Troca a senha do próprio usuário.
 *
 * Precisa rodar em Server Action, não em Server Component: o updateUser rotaciona a
 * sessão e o cliente grava os cookies novos. Em Server Component essa escrita cai no
 * catch silencioso de src/lib/supabase/server.ts e o usuário ficaria com token velho.
 *
 * Não usa a RPC admin_set_password: ela é restrita a owner, admin e DP e pularia justamente
 * a exigência da senha atual.
 *
 * `createClient` direto, e NÃO `actionContext`: quem está com a senha padrão
 * pendente é barrado lá dentro, e trocar a senha é exatamente o que essa pessoa
 * precisa fazer para sair da pendência. A troca perde as guardas de vínculo
 * inativo e empresa suspensa que o `actionContext` dá, o que é aceitável: nenhum
 * dano vem de um desligado definir a própria senha, e o `requireContext` continua
 * mandando ele para /suspenso em toda tela.
 */
export async function changeOwnPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await recusarNoVerComo();
  try {
    const supabase = await createClient();
    const atual = String(formData.get("current_password") ?? "");
    const nova = String(formData.get("new_password") ?? "");
    const confirmacao = String(formData.get("confirm_password") ?? "");

    if (nova.length < MIN_SENHA) return { error: `A senha deve ter ao menos ${MIN_SENHA} caracteres.` };
    if (nova !== confirmacao) return { error: "A confirmação não confere com a nova senha." };
    if (nova === atual) return { error: "A nova senha precisa ser diferente da atual." };
    if (!(await verifyOwnPassword(atual))) return { error: "Senha atual incorreta." };

    const { error } = await supabase.auth.updateUser({ password: nova });
    if (error) {
      // as mensagens do Supabase vêm em inglês; não devolver o texto cru ao usuário
      const raw = error.message.toLowerCase();
      if (raw.includes("different from the old password")) {
        return { error: "A nova senha precisa ser diferente da atual." };
      }
      if (raw.includes("should be at least")) {
        return { error: `A senha deve ter ao menos ${MIN_SENHA} caracteres.` };
      }
      if (raw.includes("reauthentication")) {
        return { error: "Por segurança, entre novamente no sistema antes de trocar a senha." };
      }
      return { error: "Não foi possível trocar a senha. Tente novamente." };
    }

    return { ok: true, message: "Senha alterada." };
  } catch (e) { return { error: (e as Error).message }; }
}

/**
 * Troca obrigatória no primeiro acesso.
 *
 * Reusa a troca voluntária inteira (validações, senha atual e updateUser) e só
 * acrescenta as duas pontas que o caso obrigatório precisa. A ORDEM importa:
 *
 * 1. Trocar a senha primeiro. Se limpasse a pendência antes e o updateUser
 *    falhasse, a pessoa sairia da obrigação sem ter trocado senha nenhuma.
 * 2. Limpar a pendência com SERVICE ROLE. A RPC é revogada de `authenticated`
 *    justamente para não existir caminho em que alguém limpe a própria
 *    pendência pelo PostgREST sem trocar coisa alguma.
 * 3. Renovar o token, e isto não é cosmético: o updateUser rotaciona a sessão,
 *    mas o token que ele devolve foi cunhado ANTES do passo 2 e ainda carrega a
 *    pendência. Sem este passo a pessoa troca a senha e continua presa na tela.
 */
export async function trocarSenhaObrigatoria(prev: ActionState, formData: FormData): Promise<ActionState> {
  await recusarNoVerComo();
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const r = await changeOwnPassword(prev, formData);
  if (!r.ok) return r;

  await createServiceClient().rpc("concluir_troca_de_senha", { p_user: user.id });

  // `signInWithPassword` e não `refreshSession`: a senha nova está aqui, e ele
  // não depende de o refresh token ter sobrevivido à rotação do updateUser.
  // Não passa pelo throttle de login de propósito: não é tentativa de adivinhar
  // senha, é a senha que esta mesma requisição acabou de definir.
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: user.email ?? "",
    password: String(formData.get("new_password") ?? ""),
  });
  if (error) {
    // a senha JÁ foi trocada; só o token não renovou. Entrar de novo resolve.
    await supabase.auth.signOut();
    redirect("/login");
  }

  // entrada com carga completa (useEntrarNoPortal), ver signIn
  return { destino: "/dashboard" };
}

/**
 * Envia a foto de perfil.
 *
 * A foto chega PRONTA do navegador: o AvatarCropper recorta o quadrado de
 * AVATAR_SIZE num canvas, o que já padroniza o enquadramento, derruba o peso e
 * descarta o EXIF (coordenadas de GPS de foto de celular).
 *
 * Até 08/12/2026 o servidor reprocessava com o sharp "por garantia", mas o sharp
 * não carrega no runtime da Vercel (falta o libvips) e TODO envio de foto falhava
 * desde agosto. Agora o servidor só confere o arquivo pelo cabeçalho (PNG ou
 * WebP, quadrado de AVATAR_SIZE), sem módulo nativo.
 */
export async function updateOwnAvatar(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { supabase, userId } = await actionContext();
    const file = formData.get("avatar");
    if (!(file instanceof File) || file.size === 0) return { error: "Selecione uma imagem." };
    if (file.size > AVATAR_MAX_BYTES) return { error: "A imagem deve ter no máximo 2 MB." };

    // o tipo declarado é dica, não garantia: quem posta direto manda o que quiser.
    // Vale o cabeçalho do próprio arquivo.
    const bytes = new Uint8Array(await file.arrayBuffer());
    const img = cabecalhoDaImagem(bytes);
    if (!img) return { error: "Formato não aceito. Escolha a foto de novo." };
    if (img.largura !== AVATAR_SIZE || img.altura !== AVATAR_SIZE) {
      console.error("[avatar] tamanho fora do recorte", { formato: img.formato, largura: img.largura, altura: img.altura });
      return { error: "A foto não veio recortada. Escolha a foto de novo e confirme o enquadramento." };
    }
    const contentType = img.formato === "png" ? "image/png" : "image/webp";

    // Blob, e não Buffer: dentro da Server Action o corpo binário chegou a ir ao
    // storage decodificado como texto, cada byte inválido virando U+FFFD.
    const corpo = new Blob([bytes], { type: contentType });

    // o user_id como primeiro segmento é o que a policy do bucket exige
    const path = `${userId}/${Date.now()}_${crypto.randomUUID()}.${img.formato}`;
    const up = await supabase.storage.from(AVATAR_BUCKET).upload(path, corpo, {
      contentType,
      upsert: false,
      cacheControl: "31536000", // a URL muda a cada envio, então pode cachear para sempre
    });
    if (up.error) {
      console.error("[avatar] falha no upload", up.error.message);
      return { error: "Não foi possível enviar a imagem." };
    }

    // Relê o que foi gravado antes de apontar o perfil para lá: já aconteceu de o
    // arquivo chegar ao storage decodificado como texto. Byte a byte igual ao
    // enviado, ou falha aqui, com mensagem, em vez de a inicial voltar na tela.
    const conferencia = await supabase.storage.from(AVATAR_BUCKET).download(path);
    const gravado = conferencia.data ? new Uint8Array(await conferencia.data.arrayBuffer()) : null;
    const igual = !!gravado && gravado.length === bytes.length && gravado.every((v, i) => v === bytes[i]);
    if (!igual) {
      console.error("[avatar] arquivo gravado saiu diferente", { enviado: bytes.length, gravado: gravado?.length ?? 0 });
      await supabase.storage.from(AVATAR_BUCKET).remove([path]);
      return { error: "A imagem chegou corrompida ao servidor. Tente novamente." };
    }

    const { data: antes } = await supabase.from("profiles").select("avatar_url").eq("id", userId).maybeSingle();
    const anterior = antes?.avatar_url ?? null;

    const { error: upErr } = await supabase.from("profiles").update({ avatar_url: path }).eq("id", userId);
    if (upErr) {
      await supabase.storage.from(AVATAR_BUCKET).remove([path]); // não deixa órfão
      return { error: "Não foi possível salvar a foto." };
    }

    // só depois de a nova estar gravada: se apagasse antes e o upload falhasse, o
    // usuário ficaria sem foto nenhuma
    if (anterior) await supabase.storage.from(AVATAR_BUCKET).remove([anterior]);

    // sem "layout": revalidar a raiz inteira derruba o cache de rotas do navegador,
    // e a navegação seguinte volta a pagar o carregamento do zero em toda tela.
    // O avatar chega pelo mapa do layout, que o router.refresh do diálogo já renova.
    revalidatePath("/dashboard");
    return { ok: true, message: "Foto atualizada." };
  } catch (e) { return { error: (e as Error).message }; }
}

/** Remove a foto: zera a coluna e apaga o objeto, para o bucket não acumular lixo. */
export async function removeOwnAvatar(): Promise<ActionState> {
  try {
    const { supabase, userId } = await actionContext();
    const { data: antes } = await supabase.from("profiles").select("avatar_url").eq("id", userId).maybeSingle();
    const anterior = antes?.avatar_url ?? null;

    const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", userId);
    if (error) return { error: "Não foi possível remover a foto." };
    if (anterior) await supabase.storage.from(AVATAR_BUCKET).remove([anterior]);

    // sem "layout": revalidar a raiz inteira derruba o cache de rotas do navegador,
    // e a navegação seguinte volta a pagar o carregamento do zero em toda tela.
    // O avatar chega pelo mapa do layout, que o router.refresh do diálogo já renova.
    revalidatePath("/dashboard");
    return { ok: true, message: "Foto removida." };
  } catch (e) { return { error: (e as Error).message }; }
}
