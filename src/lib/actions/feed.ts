"use server";

import { actionContext, actionContextLeitura } from "./context";
import { createServiceClient } from "@/lib/supabase/admin";
import { arquivosDoFormulario } from "@/lib/receber-arquivos";
import { recusaDeUpload } from "@/lib/uploads";
import { MAX_FOTOS, type ComentarioDoFeed, type PaginaDoFeed, type PessoaDoFeed, type Publicacao } from "@/lib/feed";

/**
 * Rede social do Início (LUIZ, 07/12/2026). A escrita é sempre pelas RPCs
 * feed_* (guarda no banco); aqui ficam as fotos (subida e link assinado) e o
 * transporte.
 */

const BUCKET = "feed";
const MIMES_FOTO = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const TAMANHO_FOTO = 10 * 1024 * 1024;

/** Lista de ids vinda do formulário (JSON); qualquer coisa estranha vira lista vazia. */
function ids(valor: FormDataEntryValue | null): string[] {
  try {
    const v = JSON.parse(String(valor ?? "[]"));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)) : [];
  } catch {
    return [];
  }
}

const soIds = (lista: string[]) => lista.filter((x) => /^[0-9a-f-]{36}$/i.test(x));

const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

type PublicacaoDb = Omit<Publicacao, "fotos"> & { midias: string[] | null };

/** Troca os caminhos das fotos por links assinados (1 h), todos de uma vez. */
async function comFotos(lista: PublicacaoDb[]): Promise<Publicacao[]> {
  const caminhos = [...new Set(lista.flatMap((p) => p.midias ?? []))];
  const link = new Map<string, string>();
  if (caminhos.length > 0) {
    const { data } = await createServiceClient().storage.from(BUCKET).createSignedUrls(caminhos, 60 * 60);
    for (const s of data ?? []) if (s.path && s.signedUrl) link.set(s.path, s.signedUrl);
  }
  return lista.map(({ midias, ...p }) => ({
    ...p,
    curtidas: Number(p.curtidas ?? 0),
    comentarios: Number(p.comentarios ?? 0),
    ultimosComentarios: (p.ultimosComentarios ?? []).map((c) => ({ ...c, mencionados: c.mencionados ?? [] })),
    marcados: p.marcados ?? [],
    mencionados: p.mencionados ?? [],
    souMarcado: !!p.souMarcado,
    fotos: (midias ?? []).map((m) => link.get(m)).filter((u): u is string => !!u),
  }));
}

/** Uma página do feed. `antes` nulo = a primeira (com as fixadas). */
export async function paginaDoFeed(antes: string | null): Promise<PaginaDoFeed | { error: string }> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("feed_pagina", { p_tenant: tenantId, p_antes: antes, p_limite: 10 });
    if (error) return { error: error.message };
    const r = data as unknown as { fixadas: PublicacaoDb[]; itens: PublicacaoDb[]; cursor: string | null; haMais: boolean };
    const [fixadas, itens] = await Promise.all([comFotos(r.fixadas ?? []), comFotos(r.itens ?? [])]);
    return { fixadas, itens, cursor: r.cursor, haMais: !!r.haMais };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * As publicações de uma pessoa, para o perfil dela (09/12/2026): as que ela
 * publicou ("autor") ou as que a reconhecem ("reconhecido").
 */
export async function paginaDaPessoaNoFeed(
  userId: string, filtro: "autor" | "reconhecido", antes: string | null,
): Promise<PaginaDoFeed | { error: string }> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return { error: "Pessoa inválida." };
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("feed_pagina_da_pessoa", {
      p_tenant: tenantId, p_user: userId, p_filtro: filtro, p_antes: antes, p_limite: 10,
    });
    if (error) return { error: error.message };
    const r = data as unknown as { itens: PublicacaoDb[]; cursor: string | null; haMais: boolean };
    return { fixadas: [], itens: await comFotos(r.itens ?? []), cursor: r.cursor, haMais: !!r.haMais };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** Uma publicação só (o aviso do sino abre ela no topo do Início). */
export async function publicacaoDoFeed(id: string): Promise<Publicacao | null> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const { supabase } = await actionContextLeitura();
    const { data } = await supabase.rpc("feed_publicacao", { p_post: id });
    if (!data) return null;
    return (await comFotos([data as unknown as PublicacaoDb]))[0] ?? null;
  } catch {
    return null;
  }
}

export async function aceitarRegrasDoFeed(): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { error } = await supabase.rpc("feed_aceitar_regras", { p_tenant: tenantId });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * Publica: as fotos (já reduzidas no navegador) sobem para o bucket e a RPC
 * confere que chegaram. Se a RPC recusar, as fotos que subiram são apagadas.
 */
export async function publicarNoFeed(formData: FormData): Promise<{ id?: string; error?: string }> {
  const subidas: string[] = [];
  const db = createServiceClient();
  try {
    const { supabase, tenantId, userId } = await actionContext();
    const texto = String(formData.get("texto") ?? "");
    const tipo = String(formData.get("tipo") ?? "post");
    const reconhecidos = ids(formData.get("reconhecidos"));
    const marcados = ids(formData.get("marcados"));
    const mencoes = ids(formData.get("mencoes"));
    const fotos = await arquivosDoFormulario(formData, "fotos", userId);
    if (fotos.length > MAX_FOTOS) return { error: `Uma publicação leva no máximo ${MAX_FOTOS} fotos.` };
    for (const f of fotos) {
      const recusa = recusaDeUpload(f, TAMANHO_FOTO, MIMES_FOTO);
      if (recusa) return { error: recusa };
    }
    for (const f of fotos) {
      const ext = (f.type.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
      const path = `${tenantId}/${userId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await db.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined, upsert: false });
      if (error) throw new Error("Não foi possível enviar uma das fotos. Tente de novo.");
      subidas.push(path);
    }
    const { data, error } = await supabase.rpc("feed_publicar", {
      p_tenant: tenantId, p_texto: texto, p_tipo: tipo, p_midias: subidas, p_reconhecidos: reconhecidos,
      p_marcados: marcados, p_mencoes: mencoes,
    });
    if (error) throw new Error(error.message);
    return { id: data as string };
  } catch (e) {
    if (subidas.length > 0) await db.storage.from(BUCKET).remove(subidas);
    return { error: mensagem(e) };
  }
}

export async function curtirPublicacao(id: string, curtir: boolean): Promise<{ total?: number; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { data, error } = await supabase.rpc("feed_curtir", { p_post: id, p_curtir: curtir });
    return error ? { error: error.message } : { total: Number(data ?? 0) };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function comentarPublicacao(id: string, texto: string, mencoes: string[]): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_comentar", { p_post: id, p_texto: texto, p_mencoes: soIds(mencoes) });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function comentariosDaPublicacao(id: string): Promise<ComentarioDoFeed[] | { error: string }> {
  try {
    const { supabase } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("feed_comentarios_do_post", { p_post: id });
    return error ? { error: error.message } : ((data ?? []) as unknown as ComentarioDoFeed[]);
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function curtidasDaPublicacao(id: string): Promise<PessoaDoFeed[] | { error: string }> {
  try {
    const { supabase } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("feed_curtidas_do_post", { p_post: id });
    return error ? { error: error.message } : ((data ?? []) as unknown as PessoaDoFeed[]);
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function editarPublicacao(id: string, texto: string, marcados: string[], mencoes: string[]): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_editar", { p_post: id, p_texto: texto, p_marcados: soIds(marcados), p_mencoes: soIds(mencoes) });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** Quem foi marcado ou mencionado tira a própria marcação da publicação. */
export async function desmarcarDaPublicacao(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_desmarcar", { p_post: id });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function excluirPublicacao(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_excluir", { p_post: id });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function fixarPublicacao(id: string, fixar: boolean): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_fixar", { p_post: id, p_fixar: fixar });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function excluirComentarioDoFeed(id: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_excluir_comentario", { p_comentario: id });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function denunciarNoFeed(postId: string, comentarioId: string | null, motivo: string): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("feed_denunciar", { p_post: postId, p_comentario: comentarioId, p_motivo: motivo });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** Quantas publicações de outras pessoas chegaram desde `desde` (o aviso "N novas"). */
export async function novasNoFeed(desde: string): Promise<number> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data } = await supabase.rpc("feed_novas_desde", { p_tenant: tenantId, p_desde: desde });
    return Number(data ?? 0);
  } catch {
    return 0;
  }
}
