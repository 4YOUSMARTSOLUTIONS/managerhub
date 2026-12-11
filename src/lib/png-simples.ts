import { deflateSync } from "node:zlib";

/**
 * PNG a partir de pixels crus (RGB ou RGBA, 8 bits), só com o zlib do Node.
 * Existe porque o `sharp` não carrega na Vercel (ver a memória "módulo nativo
 * derruba as actions"); aqui não há nada nativo. Uso: as imagens tiradas de
 * dentro do PDF da CNH digital (cnh-ia.ts).
 */

const TABELA = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = TABELA[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function bloco(tipo: string, dados: Buffer): Buffer {
  const t = Buffer.from(tipo, "ascii");
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
  return Buffer.concat([tamanho, t, dados, crc]);
}

export function pngDePixels(largura: number, altura: number, pixels: Uint8Array | Uint8ClampedArray, canais: 3 | 4): Buffer {
  const cabecalho = Buffer.alloc(13);
  cabecalho.writeUInt32BE(largura, 0);
  cabecalho.writeUInt32BE(altura, 4);
  cabecalho[8] = 8; // bits por canal
  cabecalho[9] = canais === 4 ? 6 : 2; // RGBA ou RGB
  const linha = largura * canais;
  const cru = Buffer.alloc((linha + 1) * altura);
  for (let y = 0; y < altura; y++) {
    cru[y * (linha + 1)] = 0; // sem filtro na linha
    Buffer.from(pixels.buffer, pixels.byteOffset + y * linha, linha).copy(cru, y * (linha + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bloco("IHDR", cabecalho),
    bloco("IDAT", deflateSync(cru)),
    bloco("IEND", Buffer.alloc(0)),
  ]);
}
