import { unstable_rethrow } from "next/navigation";
import { autorizarEnvios } from "@/lib/actions/envios";
import { createClient } from "@/lib/supabase/client";
import { BUCKET_ENVIOS, LIMITE_JUNTO, type ArquivoEnviado } from "@/lib/uploads";

const FALHA = "Não foi possível enviar o arquivo. Confira a sua conexão e tente de novo.";

/**
 * Põe os arquivos no formulário que vai para a action. Use no lugar de
 * `fd.append(campo, arquivo)`, e leia do outro lado com `arquivosDoFormulario`.
 *
 * Somando pouco, eles vão junto, como sempre foram. Acima de `LIMITE_JUNTO` a
 * Vercel recusaria o envio inteiro (413) antes de chegar ao sistema; então eles
 * sobem direto para o bucket temporário, e no formulário vai só onde estão.
 *
 * @returns a mensagem para mostrar à pessoa, ou null quando deu certo. Com
 * mensagem, não chame a action: o formulário ficou sem os arquivos.
 */
export async function juntarArquivos(
  fd: FormData, grupos: { campo: string; arquivos: File[] }[],
): Promise<string | null> {
  const todos = grupos.flatMap(({ campo, arquivos }) => arquivos.map((arquivo) => ({ campo, arquivo })));
  const total = todos.reduce((soma, { arquivo }) => soma + arquivo.size, 0);
  if (total <= LIMITE_JUNTO) {
    for (const { campo, arquivo } of todos) fd.append(campo, arquivo);
    return null;
  }

  try {
    const { envios, error } = await autorizarEnvios(todos.map(({ arquivo }) => arquivo.size));
    if (!envios) return error ?? FALHA;
    const bucket = createClient().storage.from(BUCKET_ENVIOS);
    const subidas = await Promise.all(todos.map(({ arquivo }, i) =>
      bucket.uploadToSignedUrl(envios[i].path, envios[i].token, arquivo)));
    if (subidas.some((s) => s.error)) return FALHA;
    todos.forEach(({ campo, arquivo }, i) => {
      const enviado: ArquivoEnviado = { envio: envios[i].path, nome: arquivo.name, tipo: arquivo.type };
      fd.append(campo, JSON.stringify(enviado));
    });
    return null;
  } catch (e) {
    unstable_rethrow(e);
    return FALHA;
  }
}
