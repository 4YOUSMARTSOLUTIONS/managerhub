"use server";

import { revalidatePath } from "next/cache";
import { actionContext } from "./context";
import { createServiceClient } from "@/lib/supabase/admin";
import { emLotes, fetchAll } from "@/lib/supabase/fetch-all";
import { arquivoDoFormulario } from "@/lib/receber-arquivos";
import { recusaDeUpload } from "@/lib/uploads";
import { getPlatformResend } from "@/lib/platform-integrations";
import { sendMailBatch } from "@/lib/mailer";
import { appUrl } from "@/lib/app-url";
import { ABRIR_COMUNICADO, emailValido, type ComunicadoAberto, type DadosDoComunicado, type StatusComunicado } from "@/lib/comunicados";
import type { Json } from "@/types/database";

/**
 * Comunicados (LUIZ, 04/12/2026). A escrita é sempre pelas RPCs, com a guarda
 * no banco (só proprietário e administrador); aqui fica o que o banco não faz:
 * o arquivo do banner, o link assinado e o e-mail.
 */

const BUCKET = "comunicados";
const MIMES_BANNER = ["image/jpeg", "image/png", "image/webp"];
const TAMANHO_BANNER = 5 * 1024 * 1024;

const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");
/** owner, admin ou a marca "Envia comunicados" (10/12/2026); a mesma regra do banco */
async function gere(supabase: Awaited<ReturnType<typeof actionContext>>["supabase"], tenantId: string): Promise<boolean> {
  const { data } = await supabase.rpc("comunicados_pode_gerir", { p_tenant: tenantId });
  return data === true;
}

/** O banner sobe antes de salvar; o salvar confere que o arquivo chegou. */
export async function enviarBannerDoComunicado(formData: FormData): Promise<{ path?: string; url?: string; error?: string }> {
  try {
    const { supabase, tenantId, userId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados escrevem comunicados." };
    const arquivo = await arquivoDoFormulario(formData, "banner", userId);
    if (!arquivo || arquivo.size === 0) return { error: "Escolha a imagem do banner." };
    const recusa = recusaDeUpload(arquivo, TAMANHO_BANNER, MIMES_BANNER);
    if (recusa) return { error: recusa };
    const safe = arquivo.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const path = `${tenantId}/${crypto.randomUUID()}_${safe}`;
    const db = createServiceClient();
    const { error } = await db.storage.from(BUCKET).upload(path, arquivo, { contentType: arquivo.type || undefined, upsert: false });
    if (error) return { error: "Não foi possível enviar a imagem. Confira o arquivo e tente de novo." };
    const { data: assinado } = await db.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
    return { path, url: assinado?.signedUrl };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** Salva o rascunho (ou corrige o conteúdo de um já enviado). Troca de banner apaga o antigo. */
export async function salvarComunicado(
  id: string | null,
  dados: DadosDoComunicado,
  bannerAnterior: string | null,
): Promise<{ id?: string; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados escrevem comunicados." };
    const { data, error } = await supabase.rpc("comunicado_salvar", {
      p_tenant: tenantId, p_id: id, p_dados: dados as unknown as Json,
    });
    if (error) return { error: error.message };
    if (bannerAnterior && bannerAnterior !== dados.banner_path && bannerAnterior.startsWith(`${tenantId}/`)) {
      await createServiceClient().storage.from(BUCKET).remove([bannerAnterior]);
    }
    revalidatePath("/comunicados");
    return { id: data as string };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

const escaparHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** O texto do comunicado em HTML simples para o e-mail: parágrafos, quebras e negrito. */
function textoEmHtml(texto: string): string {
  return texto
    .split(/\n{2,}/)
    .map((par) => escaparHtml(par.trim())
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\n/g, "<br>"))
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.55">${p}</p>`)
    .join("");
}

type ClienteDaAction = Awaited<ReturnType<typeof actionContext>>["supabase"];

/**
 * Manda o comunicado por e-mail a quem está na lista (um por pessoa) e registra
 * no banco quem recebeu. Endereço fora do formato não vai (derrubaria o lote
 * inteiro) e volta contado em `invalidos`.
 */
async function mandarEmails(
  supabase: ClienteDaAction, tenantId: string, id: string,
  destinos: { user_id: string; email: string }[], chave: string,
): Promise<{ enviados: number; invalidos: number; error?: string }> {
  const { data: c } = await supabase.from("comunicados").select("titulo, texto, banner_path").eq("id", id).eq("tenant_id", tenantId).maybeSingle();
  const { apiKey } = await getPlatformResend();
  const link = `${appUrl()}/comunicados?${ABRIR_COMUNICADO}=${id}`;
  const titulo = c?.titulo ?? "Comunicado";
  // o banner vai no topo do e-mail (LUIZ, 11/12/2026). O bucket é privado e o
  // link de sempre vale 1 h: no e-mail aberto no dia seguinte a imagem sumiria,
  // então aqui o link vale 1 ano. É só a arte do comunicado, nada pessoal.
  let bannerUrl: string | null = null;
  if (c?.banner_path && c.banner_path.startsWith(`${tenantId}/`)) {
    const { data: assinado } = await createServiceClient().storage.from(BUCKET).createSignedUrl(c.banner_path, 60 * 60 * 24 * 365);
    bannerUrl = assinado?.signedUrl ?? null;
  }
  const banner = bannerUrl
    ? `<a href="${link}" style="display:block;margin:0 0 20px"><img src="${escaparHtml(bannerUrl)}" alt="${escaparHtml(titulo)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:12px"></a>\n`
    : "";
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2430;max-width:600px;margin:0 auto;padding:24px">
${banner}<p style="margin:0 0 6px;color:#6b7280;font-size:13px">Comunicado · Manager HUB</p>
<h1 style="margin:0 0 18px;font-size:21px">${escaparHtml(titulo)}</h1>
${textoEmHtml(c?.texto ?? "")}
<p style="margin:22px 0 0"><a href="${link}" style="background:#7c5cff;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block;font-weight:bold">Abrir no Manager HUB</a></p>
</div>`;
  const texto = `${titulo}\n\n${c?.texto ?? ""}\n\nAbrir no Manager HUB: ${link}`;
  const envio = await sendMailBatch({
    apiKey, to: destinos.map((e) => e.email), subject: titulo, html, text: texto, idempotencyKey: chave,
  });
  const saiu = new Set(envio.enviados);
  const quem = destinos.filter((e) => saiu.has(e.email.trim().toLowerCase())).map((e) => e.user_id);
  if (quem.length > 0) await supabase.rpc("comunicado_registrar_emails", { p_id: id, p_users: quem });
  return { enviados: quem.length, invalidos: envio.invalidos.length, error: envio.error };
}

/**
 * O e-mail de cada pessoa, pelo service role. `profiles.email` saiu do alcance da
 * chave pública em 09/12/2026 (ver AGENTS.md), então a sessão não lê mais. Quem
 * chama já conferiu que é proprietário ou administrador, e os ids vêm da leitura
 * de `comunicado_destinatarios` pela RLS: só sai o endereço de quem recebeu ESTE
 * comunicado, e ele nunca vai para o navegador.
 */
async function emailsDosDestinatarios(ids: string[]): Promise<Map<string, string>> {
  const admin = createServiceClient();
  const { data, error } = await emLotes(ids, (lote) => admin.from("profiles").select("id, email").in("id", lote));
  if (error) throw new Error("Não foi possível ler os e-mails de quem recebeu.");
  return new Map((data ?? []).map((p) => [p.id, (p.email ?? "").trim()]));
}

/** O aviso de e-mail que não saiu, para quem enviou. */
function avisoDosEmails(r: { enviados: number; invalidos: number; error?: string }, total: number): string | undefined {
  const partes: string[] = [];
  if (r.invalidos > 0) partes.push(`${r.invalidos} endereço(s) fora do formato no cadastro (veja em Acompanhar)`);
  const falhou = total - r.enviados - r.invalidos;
  if (falhou > 0) partes.push(`${falhou} não saíram${r.error ? `: ${r.error}` : ""}`);
  return partes.length ? `Alguns e-mails não foram: ${partes.join("; ")}.` : undefined;
}

/**
 * Quem fica ausente o período inteiro do comunicado e por isso não recebe (LUIZ,
 * 12/12/2026). É só para o editor mostrar antes do envio: quem tira essas pessoas
 * do público é o banco. Vem até quando, sem o motivo da ausência.
 */
export async function ausentesNoPeriodo(ate: string | null): Promise<{ ausentes: { id: string; ate: string | null }[] } | { error: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { data, error } = await supabase.rpc("comunicado_ausentes", { p_tenant: tenantId, p_ate: ate });
    if (error) return { error: error.message };
    return { ausentes: (data ?? []).map((a) => ({ id: a.user_id, ate: a.ate })) };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * Envia: o banco fotografa o público e cria os avisos; se o comunicado vai por
 * e-mail, o e-mail sai daqui, um por pessoa, e o banco registra quem recebeu.
 */
export async function enviarComunicado(id: string): Promise<{ destinatarios?: number; emails?: number; avisoEmail?: string; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados enviam comunicados." };
    const { data, error } = await supabase.rpc("comunicado_enviar", { p_id: id });
    if (error) return { error: error.message };
    const r = data as { destinatarios: number; emails: { user_id: string; email: string }[] };
    revalidatePath("/comunicados");
    if (!r.emails?.length) return { destinatarios: r.destinatarios, emails: 0 };
    const envio = await mandarEmails(supabase, tenantId, id, r.emails, `comunicado-${id}`);
    return { destinatarios: r.destinatarios, emails: envio.enviados, avisoEmail: avisoDosEmails(envio, r.emails.length) };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * Reenvia o e-mail a quem tem endereço válido e ainda não recebeu (um lote que
 * falhou, um endereço corrigido no cadastro depois do envio). Quem já recebeu
 * não recebe de novo.
 */
export async function reenviarEmailsDoComunicado(id: string): Promise<{ enviados?: number; avisoEmail?: string; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados enviam comunicados." };
    const { data: c } = await supabase.from("comunicados").select("status, por_email").eq("id", id).eq("tenant_id", tenantId).maybeSingle();
    if (!c || c.status !== "enviado") return { error: "Só um comunicado enviado tem e-mail para reenviar." };
    if (!c.por_email) return { error: "Este comunicado não foi enviado por e-mail." };
    const { data } = await fetchAll(() => supabase.from("comunicado_destinatarios")
      .select("user_id")
      .eq("comunicado_id", id).eq("tenant_id", tenantId).is("email_em", null).order("user_id"));
    const ids = (data ?? []).map((d) => d.user_id);
    const emailDe = await emailsDosDestinatarios(ids);
    const destinos = ids
      .map((u) => ({ user_id: u, email: emailDe.get(u) ?? "" }))
      .filter((d) => emailValido(d.email));
    if (destinos.length === 0) return { enviados: 0 };
    const envio = await mandarEmails(supabase, tenantId, id, destinos, `comunicado-${id}-reenvio-${Date.now()}`);
    revalidatePath("/comunicados");
    return { enviados: envio.enviados, avisoEmail: avisoDosEmails(envio, destinos.length) };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function retirarComunicado(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados retiram comunicados." };
    const { error } = await supabase.rpc("comunicado_retirar", { p_id: id });
    if (error) return { error: error.message };
    revalidatePath("/comunicados");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function apagarComunicado(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados apagam comunicados." };
    const { data, error } = await supabase.rpc("comunicado_apagar", { p_id: id });
    if (error) return { error: error.message };
    const banner = data as string | null;
    if (banner && banner.startsWith(`${tenantId}/`)) await createServiceClient().storage.from(BUCKET).remove([banner]);
    revalidatePath("/comunicados");
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * Abre o comunicado: lê pela RLS (quem gere vê todos; quem recebeu, os enviados
 * e não retirados), assina o banner e marca como visto.
 */
export async function abrirComunicado(id: string): Promise<ComunicadoAberto | { error: string }> {
  try {
    const { supabase } = await actionContext();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Comunicado não encontrado." };
    const { data: c } = await supabase.from("comunicados")
      .select("id, titulo, texto, banner_path, botao_rotulo, botao_destino, enviado_em, editado_em, status")
      .eq("id", id).maybeSingle();
    if (!c) return { error: "Este comunicado não está mais disponível." };
    let bannerUrl: string | null = null;
    if (c.banner_path) {
      const { data: assinado } = await createServiceClient().storage.from(BUCKET).createSignedUrl(c.banner_path, 60 * 60);
      bannerUrl = assinado?.signedUrl ?? null;
    }
    if (c.status === "enviado") await supabase.rpc("comunicado_marcar_visto", { p_id: id });
    return {
      id: c.id, titulo: c.titulo, texto: c.texto, bannerUrl,
      botaoRotulo: c.botao_rotulo, botaoDestino: c.botao_destino,
      enviadoEm: c.enviado_em, editadoEm: c.editado_em, status: c.status as StatusComunicado,
    };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** O link (1 h) de um banner ainda no editor, antes de salvar. */
export async function urlDoBannerDoComunicado(path: string): Promise<string | null> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId)) || !path.startsWith(`${tenantId}/`)) return null;
    const { data } = await createServiceClient().storage.from(BUCKET).createSignedUrl(path, 60 * 60);
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

/**
 * O comunicado em destaque que a pessoa ainda não abriu (o mais antigo), para
 * abrir sozinho quando ela entra. Null quando não há nenhum.
 */
export async function comunicadoEmDestaque(): Promise<string | null> {
  try {
    const { supabase, tenantId, userId } = await actionContext();
    const { data } = await supabase.from("comunicado_destinatarios")
      .select("comunicado_id, comunicados!inner(destaque, status, enviado_em)")
      .eq("user_id", userId).eq("tenant_id", tenantId).is("visto_em", null)
      .eq("comunicados.destaque", true).eq("comunicados.status", "enviado");
    const pendentes = ((data ?? []) as unknown as { comunicado_id: string; comunicados: { enviado_em: string | null } }[])
      .sort((a, b) => (a.comunicados.enviado_em ?? "").localeCompare(b.comunicados.enviado_em ?? ""));
    return pendentes[0]?.comunicado_id ?? null;
  } catch {
    return null;
  }
}

/** enviado; valido = tem endereço bom e ainda não recebeu; invalido = endereço fora do formato; sem = sem e-mail */
export type SituacaoDoEmail = "enviado" | "valido" | "invalido" | "sem";
export type DestinatarioDoComunicado = { userId: string; nome: string; vistoEm: string | null; emailEm: string | null; email: SituacaoDoEmail };

/** Quem recebeu um comunicado e quem já viu (só quem gere). */
export async function destinatariosDoComunicado(id: string): Promise<{ pessoas: DestinatarioDoComunicado[] } | { error: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    if (!(await gere(supabase, tenantId))) return { error: "Só o proprietário, o administrador e quem envia comunicados acompanham os comunicados." };
    const { data, error } = await fetchAll(() => supabase.from("comunicado_destinatarios")
      .select("user_id, visto_em, email_em, profiles!comunicado_destinatarios_user_id_fkey(full_name)")
      .eq("comunicado_id", id).eq("tenant_id", tenantId).order("user_id"));
    if (error) return { error: "Não foi possível carregar quem recebeu." };
    const linhas = (data ?? []) as unknown as { user_id: string; visto_em: string | null; email_em: string | null; profiles: { full_name: string | null } | null }[];
    // só a SITUAÇÃO do e-mail vai para a tela, nunca o endereço
    const emailDe = await emailsDosDestinatarios(linhas.map((d) => d.user_id));
    const pessoas = linhas
      .map((d) => {
        const e = emailDe.get(d.user_id) ?? "";
        const email: SituacaoDoEmail = d.email_em ? "enviado" : !e ? "sem" : emailValido(e) ? "valido" : "invalido";
        return { userId: d.user_id, nome: d.profiles?.full_name ?? "Sem nome", vistoEm: d.visto_em, emailEm: d.email_em, email };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return { pessoas };
  } catch (e) {
    return { error: mensagem(e) };
  }
}
