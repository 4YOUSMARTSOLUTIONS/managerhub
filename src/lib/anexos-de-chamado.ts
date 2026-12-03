import { unstable_rethrow } from "next/navigation";
import { registrarAnexosDoChamado, type EnvioDeAnexo } from "@/lib/actions/tickets";
import { createClient } from "@/lib/supabase/client";
import { reduzirImagem } from "@/lib/reduzir-imagem";
import { BUCKET_CHAMADOS, TAMANHO_ANEXO, ehPdf, recusaDeAnexoDeChamado } from "@/lib/uploads";

/**
 * Sobe os anexos do navegador direto para o Storage e os liga ao chamado (ou ao
 * comentário, com `commentId`), que já está gravado. Devolve quantos ficaram de
 * fora; nada aqui pode virar erro de tela.
 */
export async function enviarAnexosDoChamado(
  ticketId: string, files: File[], envios: EnvioDeAnexo[], commentId: string | null = null,
): Promise<number> {
  if (files.length === 0) return 0;
  try {
    const bucket = createClient().storage.from(BUCKET_CHAMADOS);
    const subidos = await Promise.all(files.map(async (f, i) => {
      const envio = envios[i];
      if (!envio) return null;
      // o Storage lê o tipo do próprio arquivo, e há navegador que não informa o
      // do PDF: sem ele, o bucket recusaria
      const corpo = !f.type && ehPdf(f.name) ? new Blob([f], { type: "application/pdf" }) : f;
      const { error } = await bucket.uploadToSignedUrl(envio.path, envio.token, corpo);
      return error ? null : { path: envio.path, nome: f.name };
    }));
    const prontos = subidos.filter((s) => s !== null);
    return files.length - (prontos.length ? await registrarAnexosDoChamado(ticketId, prontos, commentId) : 0);
  } catch (e) {
    unstable_rethrow(e);
    return files.length;
  }
}

/**
 * Prepara os arquivos do comentário do chamado: a foto que passa do limite é
 * reduzida (o print pequeno fica como está) e o que não é imagem nem PDF é
 * recusado com a mensagem de cada um.
 */
export async function prepararAnexosDeChamado(lista: File[]): Promise<{ aceitos: File[]; recusas: string[] }> {
  const aceitos: File[] = [];
  const recusas: string[] = [];
  // um de cada vez: várias fotos grandes abertas juntas estouram a memória do celular
  for (const original of lista) {
    const arquivo = original.size > TAMANHO_ANEXO ? await reduzirImagem(original) : original;
    const recusa = recusaDeAnexoDeChamado(arquivo);
    if (recusa) recusas.push(recusa);
    else aceitos.push(arquivo);
  }
  return { aceitos, recusas };
}
