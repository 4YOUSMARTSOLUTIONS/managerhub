import { createClient } from "@/lib/supabase/client";
import { autorizarArquivoFormulario } from "@/lib/actions/formularios";
import { reduzirImagem } from "@/lib/reduzir-imagem";
import { BUCKET_FORMULARIOS, TAMANHO_ARQUIVO_FORMULARIO, type Arquivo } from "@/lib/formularios";

/** Sobe direto para o Storage com endereço assinado pelo servidor. */
export async function subirArquivo(formId: string, entrada: File | Blob, nomeOriginal?: string): Promise<{ arquivo?: Arquivo; error?: string }> {
  const file = entrada instanceof File ? entrada : new File([entrada], nomeOriginal ?? "arquivo", { type: entrada.type });
  const pronto = await reduzirImagem(file);
  const { name: nome, type: tipo, size: tamanho } = pronto;
  if (tamanho > TAMANHO_ARQUIVO_FORMULARIO) return { error: `"${nome}" passa de 20 MB.` };
  const auth = await autorizarArquivoFormulario({ formId, tipo, tamanho });
  if (auth.error || !auth.path || !auth.token) return { error: auth.error ?? "Não foi possível enviar o arquivo." };
  const { error } = await createClient().storage.from(BUCKET_FORMULARIOS)
    .uploadToSignedUrl(auth.path, auth.token, pronto, { contentType: tipo || undefined });
  if (error) return { error: error.message };
  return { arquivo: { path: auth.path, nome, tipo, tamanho } };
}
