"use server";

import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { BUCKET_ENVIOS, TAMANHO_ENVIO } from "@/lib/uploads";
import { actionContext } from "./context";

const MAXIMO_DE_ARQUIVOS = 100;

/**
 * Endereços assinados para o navegador subir arquivos grandes para o bucket
 * temporário, um por arquivo, na ordem recebida. Quem usa é `juntarArquivos`
 * (src/lib/enviar-arquivos.ts).
 *
 * Não diz nada sobre o destino: a permissão e as regras de cada módulo continuam
 * na action que recebe o formulário. O id da pessoa no caminho é o que garante,
 * na leitura, que cada um só use o que enviou.
 */
export async function autorizarEnvios(
  tamanhos: number[],
): Promise<{ envios?: { path: string; token: string }[]; error?: string }> {
  try {
    const { userId } = await actionContext();
    if (tamanhos.length === 0 || tamanhos.length > MAXIMO_DE_ARQUIVOS) {
      return { error: `Envie até ${MAXIMO_DE_ARQUIVOS} arquivos por vez.` };
    }
    if (tamanhos.some((t) => t > TAMANHO_ENVIO)) {
      return { error: `Cada arquivo pode ter no máximo ${TAMANHO_ENVIO / (1024 * 1024)} MB.` };
    }

    const admin = createServiceClient();
    const bucket = admin.storage.from(BUCKET_ENVIOS);
    const envios = await Promise.all(tamanhos.map(async () => {
      const { data, error } = await bucket.createSignedUploadUrl(`${userId}/${crypto.randomUUID()}`);
      if (error) throw error;
      return { path: data.path, token: data.token };
    }));

    // aproveita para apagar o que alguém subiu e não usou (ver a migração)
    after(async () => {
      const { data: vencidos } = await admin.rpc("envios_vencidos");
      if (vencidos?.length) await bucket.remove(vencidos);
    });
    return { envios };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
