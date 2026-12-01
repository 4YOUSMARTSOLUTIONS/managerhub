import { createServiceClient } from "@/lib/supabase/admin";
import { BUCKET_ENVIOS, type ArquivoEnviado } from "@/lib/uploads";

/**
 * Os arquivos de um campo do formulário, tanto os que vieram junto quanto os que
 * passaram pelo bucket temporário (ver `juntarArquivos`). Só no servidor, dentro
 * de actions, e nunca num arquivo "use server": `userId` vem do `actionContext`.
 *
 * Chame ANTES de gravar qualquer coisa. Se um arquivo não puder ser lido, isto
 * lança erro, e o registro não pode ficar criado pela metade.
 */
export async function arquivosDoFormulario(formData: FormData, campo: string, userId: string): Promise<File[]> {
  const lidos = await Promise.all(formData.getAll(campo).map((valor) =>
    valor instanceof File ? valor : buscarEnviado(valor, userId)));
  return lidos.filter((f) => f !== null);
}

/** O mesmo, para campo de um arquivo só. */
export async function arquivoDoFormulario(formData: FormData, campo: string, userId: string): Promise<File | null> {
  return (await arquivosDoFormulario(formData, campo, userId))[0] ?? null;
}

async function buscarEnviado(valor: string, userId: string): Promise<File | null> {
  let dados: Partial<ArquivoEnviado>;
  try {
    dados = JSON.parse(valor) as Partial<ArquivoEnviado>;
  } catch {
    return null;
  }
  const { envio, nome, tipo } = dados ?? {};
  if (typeof envio !== "string" || typeof nome !== "string") return null;

  // O service role lê qualquer arquivo do bucket, então o caminho precisa ser
  // exatamente um envio da própria pessoa: só conferir o começo deixaria passar
  // "<meu id>/../<id de outra pessoa>/...".
  const [dono, id, ...resto] = envio.split("/");
  if (dono !== userId || resto.length > 0 || !/^[0-9a-f-]{36}$/.test(id ?? "")) throw new Error("Arquivo inválido.");

  const bucket = createServiceClient().storage.from(BUCKET_ENVIOS);
  const { data, error } = await bucket.download(envio);
  if (error) throw new Error(`Não foi possível ler "${nome}". Escolha o arquivo e tente de novo.`);
  await bucket.remove([envio]);
  // sem tipo, o navegador também mandaria este quando o arquivo vai junto
  return new File([data], nome, { type: tipo || "application/octet-stream" });
}
