import { recusaDeUpload } from "@/lib/uploads";

const LADO_MAXIMO = 1920;
/** abaixo disto, e já dentro do lado máximo, não compensa mexer */
const JA_E_LEVE = 1.5 * 1024 * 1024;

/**
 * Foto de celular sai com 3 a 8 MB. Reduzida a 1920 px em JPEG ela fica com
 * algumas centenas de KB, sobe rápido no 4G e continua legível para inspeção.
 * HEIC e GIF passam como vieram (o canvas não abre HEIC fora do Safari, e GIF
 * perderia a animação), e o que não é imagem também. Só no navegador.
 */
export async function reduzirImagem(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes((file.type || "").toLowerCase())) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const fator = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
    if (fator === 1 && file.size < JA_E_LEVE) { bitmap.close(); return file; }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * fator);
    canvas.height = Math.round(bitmap.height * fator);
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close(); return file; }
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/**
 * Prepara os arquivos que a pessoa acabou de escolher: reduz as fotos e separa
 * o que a regra recusa, com a mensagem de cada um. Conferir na escolha evita
 * que a recusa só apareça depois de tudo preenchido (LUIZ, 01/12/2026).
 *
 * Leva um instante: enquanto isso, a tela não pode deixar enviar, senão o
 * formulário sai sem os arquivos.
 *
 * @param soSeNaoCouber reduz apenas a foto que passa do limite, para não perder
 * definição num documento fotografado
 */
export async function prepararArquivos(
  arquivos: File[], limiteBytes: number, mimesAceitos: string[], soSeNaoCouber = false,
): Promise<{ aceitos: File[]; recusas: string[] }> {
  const aceitos: File[] = [];
  const recusas: string[] = [];
  // um de cada vez: várias fotos grandes abertas juntas estouram a memória do celular
  for (const original of arquivos) {
    const arquivo = soSeNaoCouber && original.size <= limiteBytes ? original : await reduzirImagem(original);
    const recusa = recusaDeUpload(arquivo, limiteBytes, mimesAceitos);
    if (recusa) recusas.push(recusa);
    else aceitos.push(arquivo);
  }
  return { aceitos, recusas };
}
