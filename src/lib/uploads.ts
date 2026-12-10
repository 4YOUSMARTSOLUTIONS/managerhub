/**
 * Regras de upload, num lugar só.
 *
 * A camada que realmente vale é o limite declarado no bucket do Storage: ele é
 * imposto pelo Supabase e não tem como ser contornado, nem chamando a API direto,
 * sem passar pelo app. O que está aqui existe para dois motivos menores mas reais:
 * recusar cedo (sem gastar a subida inteira) e dar uma mensagem em português, em
 * vez de deixar o erro cru do Storage chegar ao usuário.
 *
 * Cuidado ao ler `file.type`: quem declara o tipo é o cliente, então ele mente se
 * quiser. Por isso a lista aqui é conveniência, não a defesa.
 */

export const TAMANHO_ANEXO = 10 * 1024 * 1024; // 10 MB
export const TAMANHO_FOTO = 5 * 1024 * 1024; // 5 MB
export const TAMANHO_AUDIO = 25 * 1024 * 1024; // 25 MB, ~70 min a 48 kbps

/**
 * Até aqui, somando os arquivos do formulário, eles vão junto com ele para a
 * action. Acima disso passam pelo bucket temporário, porque a Vercel recusa (413)
 * todo envio maior que 4,5 MB antes de chegar ao sistema. A folga é dos outros
 * campos. Ver `juntarArquivos` (src/lib/enviar-arquivos.ts).
 */
export const LIMITE_JUNTO = 3.5 * 1024 * 1024;
export const BUCKET_ENVIOS = "envios";
/** O maior arquivo que alguma tela aceita; o bucket temporário usa o mesmo número. */
export const TAMANHO_ENVIO = TAMANHO_AUDIO;
/** O que vai no formulário no lugar do arquivo que passou pelo bucket temporário. */
export type ArquivoEnviado = { envio: string; nome: string; tipo: string };

export const MIMES_ANEXO = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain", "text/csv",
];

/** O seletor de arquivo dos anexos de ação: os tipos de `MIMES_ANEXO`, com as extensões
 *  para o navegador que não reconhece o tipo (HEIC do iPhone, Office). */
export const ACCEPT_ANEXO = [
  ...MIMES_ANEXO, ".heic", ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".csv",
].join(",");
/** Quantos arquivos um comentário de ação leva (o banco confere o mesmo número). */
export const MAX_ANEXOS_COMENTARIO = 10;

export const MIMES_FOTO = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/** O que a regra precisa saber do arquivo: serve o próprio `File` ou só os dados dele. */
export type DadosDoArquivo = Pick<File, "name" | "size" | "type">;

export const BUCKET_CHAMADOS = "ticket-attachments";
/**
 * Anexos de chamado: imagens e PDF (LUIZ, 23/11/2026); desde 10/12/2026 também
 * Word, Excel, PowerPoint, TXT e CSV, os mesmos das ações (o bucket já aceitava).
 */
export const MIMES_CHAMADO = MIMES_ANEXO;
export const ACCEPT_CHAMADO = ACCEPT_ANEXO;

export function ehPdf(nome: string, tipo?: string | null): boolean {
  return tipo === "application/pdf" || (!tipo && /\.pdf$/i.test(nome));
}

/** O anexo é imagem (miniatura) ou documento (ícone e nome)? */
export function ehImagemDeAnexo(nome: string, tipo?: string | null): boolean {
  return tipo ? tipo.startsWith("image/") : /\.(jpe?g|png|webp|gif|heic)$/i.test(nome);
}

/** O tipo pela extensão, para o navegador que não informa o do arquivo (o bucket exige). */
export function tipoPelaExtensao(nome: string): string | null {
  const ext = nome.split(".").pop()?.toLowerCase() ?? "";
  return ({
    pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    txt: "text/plain", csv: "text/csv",
  } as Record<string, string>)[ext] ?? null;
}

export const MIMES_AUDIO = [
  "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4",
  "audio/wav", "audio/x-m4a", "audio/aac", "video/webm",
];

function mb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/** Devolve a mensagem de recusa, ou null quando o arquivo passa. */
export function recusaDeUpload(
  file: DadosDoArquivo,
  limiteBytes: number,
  mimesAceitos: string[],
): string | null {
  if (file.size === 0) return `"${file.name}" está vazio.`;
  if (file.size > limiteBytes) {
    return `"${file.name}" tem ${mb(file.size)} e o limite é ${mb(limiteBytes)}.`;
  }
  // o tipo pode vir vazio em alguns navegadores; nesse caso o bucket decide
  const tipo = (file.type || "").split(";")[0].trim().toLowerCase();
  if (tipo && !mimesAceitos.includes(tipo)) {
    return `"${file.name}" é de um tipo não aceito aqui (${tipo}).`;
  }
  return null;
}

/** Como `recusaDeUpload`, mas sem tipo informado pelo navegador vale a extensão. */
export function recusaDeAnexoDeChamado(file: DadosDoArquivo): string | null {
  const tipo = (file.type || "").split(";")[0].trim().toLowerCase();
  const aceito = tipo ? MIMES_CHAMADO.includes(tipo) : tipoPelaExtensao(file.name) !== null;
  if (!aceito) return `"${file.name}" não é um tipo aceito. Envie imagem, PDF, Word, Excel, PowerPoint, TXT ou CSV.`;
  return recusaDeUpload(file, TAMANHO_ANEXO, MIMES_CHAMADO);
}
