/**
 * CNH e toxicológico (LUIZ, 11/12/2026): as regras que a tela e o servidor
 * dividem. O banco tem as mesmas (seg_funcao_base, cnh_categoria_atende,
 * seg_docs_marco), e é ele que decide acesso e avisos; aqui é só a leitura.
 */
import type { Tone } from "@/lib/constants";

export const CATEGORIAS_CNH = ["A", "B", "AB", "C", "AC", "D", "AD", "E", "AE"] as const;
export const CATEGORIAS_MINIMAS = ["A", "B", "C", "D", "E"] as const;
export type CategoriaMinima = (typeof CATEGORIAS_MINIMAS)[number];

export type CnhRegistro = {
  numero?: string | null;
  categoria: string | null;
  expedicao: string | null;
  vencimento: string | null;
  origem: Origem;
  atualizado_em: string;
  tem_arquivo?: boolean;
};
export type ToxicologicoRegistro = {
  data_exame: string | null;
  vencimento: string;
  origem: Origem;
  atualizado_em: string;
};
export type Origem = "importacao" | "inventario" | "manual" | "colaborador";

export const ROTULO_ORIGEM: Record<Origem, string> = {
  importacao: "Importação do DP",
  inventario: "Inventário da Segurança",
  manual: "Registrado no sistema",
  colaborador: "Enviado pelo colaborador",
};

export type LinhaDoPainel = {
  user_id: string;
  nome: string;
  matricula: string | null;
  unidades: string | null;
  setor: string | null;
  funcao: string | null;
  funcao_base: string | null;
  gestor: string | null;
  exige_cnh: boolean;
  categoria_minima: CategoriaMinima | null;
  exige_toxicologico: boolean;
  cnh: CnhRegistro | null;
  toxicologico: ToxicologicoRegistro | null;
  envio_conferir: boolean;
};

export type Painel = {
  pode_gerir: boolean;
  hoje: string;
  avisos_desde: string | null;
  linhas: LinhaDoPainel[];
};

export type Situacao = "vencido" | "vence30" | "vence60" | "valido" | "sem";

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  vencido: "Vencido",
  vence30: "Vence em até 30 dias",
  vence60: "Vence em até 60 dias",
  valido: "Em dia",
  sem: "Sem cadastro",
};
/** cores por criticidade (LUIZ, 11/12/2026): cartões, pílulas da tabela e Minha CNH */
export const TOM_SITUACAO: Record<Situacao, Tone> = {
  vencido: "purple",
  vence30: "red",
  vence60: "amber",
  valido: "green",
  sem: "blue",
};
export const TOM_CATEGORIA_ABAIXO: Tone = "purple";

/** dias entre duas datas AAAA-MM-DD (b - a), sem fuso */
export function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/**
 * A validade da CNH fecha com a emissão (18/12/2026): depois dela e no máximo
 * 10 anos depois, que é o prazo máximo da lei, com folga de 60 dias. A mesma
 * conta está em `seg_cnh_envio_confirmar`, no banco. Datas AAAA-MM-DD.
 */
export function validadeCoerente(emissao: string, validade: string): boolean {
  if (validade <= emissao) return false;
  const [y, m, d] = emissao.split("-").map(Number);
  const limite = new Date(Date.UTC(y + 10, m - 1, d + 60)).toISOString().slice(0, 10);
  return validade <= limite;
}

/**
 * O vencimento do toxicológico: 2 anos e 6 meses depois da coleta (CTB, art.
 * 148-A). É também o MÁXIMO que o banco aceita (`seg_toxicologico_gravar`), com a
 * mesma conta: o dia que não existe no mês de chegada vira o último dele (31/08
 * vence em 28/02, e não em 03/03).
 */
export function vencimentoDoToxicologico(exame: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exame)) return "";
  const [y, m, dia] = exame.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m + 30, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + 30, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

export function situacaoDoVencimento(vencimento: string | null | undefined, hoje: string): Situacao {
  if (!vencimento) return "sem";
  const d = diasEntre(hoje, vencimento);
  if (d < 0) return "vencido";
  if (d <= 30) return "vence30";
  if (d <= 60) return "vence60";
  return "valido";
}

/** "vence em 12 dias", "venceu há 3 dias", "vence hoje"; longe do vencimento (mais de 90 dias), nada */
export function textoDoPrazo(vencimento: string | null | undefined, hoje: string): string {
  if (!vencimento) return "";
  const d = diasEntre(hoje, vencimento);
  if (d > 90) return "";
  if (d === 0) return "vence hoje";
  if (d > 0) return d === 1 ? "vence amanhã" : `vence em ${d} dias`;
  return d === -1 ? "venceu ontem" : `venceu há ${-d} dias`;
}

/** "30/12/2026 · vence em 19 dias" (o prazo só quando está perto ou já passou) */
export function vencimentoComPrazo(vencimento: string | null | undefined, hoje: string): string {
  if (!vencimento) return "";
  const prazo = textoDoPrazo(vencimento, hoje);
  return prazo ? `${dataBr(vencimento)} · ${prazo}` : dataBr(vencimento);
}

/** A categoria atende a mínima? (C, D e E incluem B; E inclui D e C) */
export function categoriaAtende(categoria: string | null | undefined, minima: string | null | undefined): boolean {
  if (!minima) return true;
  if (!categoria) return false;
  if (minima === "A") return categoria.includes("A");
  const peso: Record<string, number> = { B: 1, C: 2, D: 3, E: 4 };
  const tem = Math.max(0, ...categoria.split("").map((l) => peso[l] ?? 0));
  return tem >= (peso[minima] ?? 99);
}

/** AAAA-MM-DD → DD/MM/AAAA */
export function dataBr(d: string | null | undefined): string {
  if (!d) return "";
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

/** "DD/MM/AAAA" (ou "AAAA-MM-DD", ou Date) → "AAAA-MM-DD"; inválida = null */
export function dataIso(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  }
  const s = String(v ?? "").trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return validaIso(`${m[3]}-${m[2]}-${m[1]}`);
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return validaIso(`${m[1]}-${m[2]}-${m[3]}`);
  return null;
}
function validaIso(iso: string): string | null {
  const [y, mo, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? iso : null;
}

/** 11 dígitos; o Excel come o zero da frente (10 dígitos volta com ele) */
export function numeroDaCnh(v: string | null | undefined): string | null {
  const d = String(v ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length >= 9 && d.length <= 10) return d.padStart(11, "0");
  return d.length === 11 || d.length === 12 ? d : null;
}

/**
 * Dígitos verificadores do número de registro da CNH (11 dígitos). A leitura
 * por IA só entra sozinha quando o número fecha a conta.
 */
export function numeroDaCnhValido(numero: string | null | undefined): boolean {
  const n = String(numero ?? "");
  if (!/^\d{11}$/.test(n) || /^(\d)\1{10}$/.test(n)) return false;
  const d = n.split("").map(Number);
  let soma = 0;
  for (let i = 0, j = 9; i < 9; i++, j--) soma += d[i] * j;
  let dv1 = soma % 11;
  let desconto = 0;
  if (dv1 >= 10) { dv1 = 0; desconto = 2; }
  soma = 0;
  for (let i = 0, j = 1; i < 9; i++, j++) soma += d[i] * j;
  // conferido em 11/12/2026 contra as CNHs da base do DP: 203 de 208 fecham
  // assim (as outras têm dígito trocado já no Domínio)
  const r = (soma % 11 - desconto + 11) % 11;
  const dv2 = r >= 10 ? 0 : r;
  return d[9] === dv1 && d[10] === dv2;
}

/** a CNH do colaborador que o painel pode mostrar: número só para quem gere */
export function numeroMascarado(numero: string | null | undefined): string {
  if (!numero) return "";
  return numero.length > 4 ? `${"•".repeat(numero.length - 4)}${numero.slice(-4)}` : numero;
}
