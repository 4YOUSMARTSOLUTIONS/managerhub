/**
 * Tabela de medidas de referência dos tamanhos (LUIZ, 10/12/2026). Fixa, só
 * para consulta, de propósito: é um "norte" para quem escolhe, e cada
 * fornecedor tem a sua. Mostrada no "Ver medidas" de Meus tamanhos.
 *
 * A peça do catálogo é reconhecida pelo nome (o DP cadastra "Camisa /
 * camiseta", "Calça", "Calçado / botina"); peça sem tabela não mostra o link.
 */

export type TipoComMedidas = "camisa" | "calca" | "calcado";

export type TabelaDeMedidas = {
  tipo: TipoComMedidas;
  titulo: string;
  /** como medir, em uma frase */
  comoMedir: string;
  colunas: string[];
  /** tamanho → valores, na ordem das colunas */
  linhas: { tamanho: string; valores: string[] }[];
};

const cm = (n: number) => n.toFixed(1).replace(".", ",");

const CAMISA: TabelaDeMedidas = {
  tipo: "camisa",
  titulo: "Camisa / camiseta",
  comoMedir: "Pegue uma camiseta que veste bem, estique sobre a mesa e meça a largura de uma axila à outra e o comprimento do ombro até a barra.",
  colunas: ["Largura (cm)", "Comprimento (cm)"],
  linhas: [
    ["PP", 48, 68], ["P", 50, 70], ["M", 53, 72], ["G", 56, 74], ["GG", 59, 76], ["XG", 62, 78], ["XGG", 65, 80],
  ].map(([t, l, c]) => ({ tamanho: String(t), valores: [String(l), String(c)] })),
};

const CALCA: TabelaDeMedidas = {
  tipo: "calca",
  titulo: "Calça",
  comoMedir: "Com uma fita métrica, meça a cintura no corpo, na altura em que você usa a calça, sem apertar.",
  colunas: ["Cintura (cm)"],
  // o número da calça é, grosso modo, metade da cintura
  linhas: [36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56].map((n) => ({
    tamanho: String(n), valores: [`${n * 2} a ${n * 2 + 3}`],
  })),
};

const CALCADO: TabelaDeMedidas = {
  tipo: "calcado",
  titulo: "Calçado / botina",
  comoMedir: "Em pé, descalço, sobre uma folha de papel: marque o calcanhar e a ponta do dedo maior e meça a distância entre as marcas.",
  colunas: ["Comprimento do pé (cm)"],
  // numeração brasileira: o pé mede cerca de 2/3 do número, em centímetros
  linhas: Array.from({ length: 14 }, (_, i) => 33 + i).map((n) => ({
    tamanho: String(n), valores: [cm((n * 2) / 3)],
  })),
};

export const TABELAS_DE_MEDIDAS: Record<TipoComMedidas, TabelaDeMedidas> = { camisa: CAMISA, calca: CALCA, calcado: CALCADO };

const sem = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** A tabela da peça do catálogo, pelo nome; null quando não há. */
export function tabelaDaPeca(nome: string): TabelaDeMedidas | null {
  const n = sem(nome);
  if (/calcado|botina|bota|sapato|tenis/.test(n)) return CALCADO;
  if (/\bcalca\b/.test(n)) return CALCA;
  if (/camis/.test(n)) return CAMISA;
  return null;
}
