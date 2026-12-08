/**
 * Foto de perfil: bucket, limites e montagem da URL.
 *
 * O bucket `avatars` é o único PÚBLICO do projeto. Os outros 6 são privados com
 * signed URL de 10 minutos, o que não serve aqui: a foto aparece em toda tela que
 * mostra avatar, então seria uma chamada de assinatura por linha de lista, sem
 * cache e com a inicial piscando antes de cada foto.
 *
 * A URL é montada aqui e em nenhum outro lugar. Se um dia a foto precisar voltar a
 * ser privada, troca-se o corpo de `avatarSrc` por um proxy autenticado e nenhum
 * dos pontos de renderização muda.
 */

export const AVATAR_BUCKET = "avatars";

/** Mesmo limite declarado no bucket; validado também no servidor. */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Lado do quadrado gravado. O avatar é exibido no máximo a 34px, então 256 cobre retina com folga. */
export const AVATAR_SIZE = 256;

/**
 * Formato e tamanho de uma imagem pelo cabeçalho, sem decodificar (08/12/2026).
 *
 * A foto de perfil já sai recortada do navegador (AvatarCropper, canvas em
 * AVATAR_SIZE). O servidor antes a reprocessava com o sharp, mas o sharp não
 * carrega no runtime da Vercel (falta o libvips) e TODO envio falhava desde
 * agosto. Agora o servidor só confere o que chegou: PNG ou WebP, quadrado de
 * AVATAR_SIZE. É o que o canvas produz (WebP; no Safari do iPhone, que não gera
 * WebP, PNG). Null = não é PNG nem WebP reconhecível.
 */
export function cabecalhoDaImagem(b: Uint8Array): { formato: "png" | "webp"; largura: number; altura: number } | null {
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];

  // PNG: assinatura de 8 bytes e o IHDR logo depois (largura e altura em big-endian)
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && ascii(12, 4) === "IHDR") {
    return { formato: "png", largura: u32be(16), altura: u32be(20) };
  }
  // WebP: RIFF....WEBP e o primeiro bloco diz o tipo (com perda, sem perda ou estendido)
  if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const bloco = ascii(12, 4);
    if (bloco === "VP8X") return { formato: "webp", largura: u24le(24) + 1, altura: u24le(27) + 1 };
    if (bloco === "VP8 ") return { formato: "webp", largura: u16le(26) & 0x3fff, altura: u16le(28) & 0x3fff };
    if (bloco === "VP8L" && b[20] === 0x2f) {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { formato: "webp", largura: (v & 0x3fff) + 1, altura: ((v >>> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** `path` é o caminho dentro do bucket (`{user_id}/{token}.webp`), não uma URL. */
export function avatarSrc(path: string | null | undefined): string | null {
  const p = path?.trim();
  if (!p) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/${AVATAR_BUCKET}/${p}`;
}

/** Foto de GRUPO do chat: segundo bucket público, mesma régua do avatar. */
export const GRUPO_FOTO_BUCKET = "chat-grupo-fotos";

export function grupoFotoSrc(path: string | null | undefined): string | null {
  const p = path?.trim();
  if (!p) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/${GRUPO_FOTO_BUCKET}/${p}`;
}

/**
 * Figura dos catálogos de Segurança (tipo de relato, local, área): terceiro
 * bucket público. É ilustração de botão numa grade, então vale o mesmo racional
 * do avatar: signed URL daria uma assinatura por ícone da tela.
 */
export const SEG_ICONE_BUCKET = "seg-icones";

export function segIconeSrc(path: string | null | undefined): string | null {
  const p = path?.trim();
  if (!p) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/${SEG_ICONE_BUCKET}/${p}`;
}
