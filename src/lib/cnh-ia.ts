import { getPlatformOpenAI } from "@/lib/platform-integrations";
import { CATEGORIAS_CNH, dataIso, numeroDaCnh } from "@/lib/seg-documentos";

/*
 * Leitura da CNH com IA (LUIZ, 11/12/2026). Módulo de servidor sem "use
 * server": quem chama é a action `enviarMinhaCnh`, que confere quem pede e o
 * CPF. A chave da OpenAI é a da plataforma e não sai daqui.
 *
 * O mesmo cuidado da leitura do atestado (atestado-ia.ts): três modelos leem o
 * mesmo arquivo em paralelo, e um campo só entra quando os três leram igual,
 * sem nenhum com certeza baixa. O que não fecha vai para a conferência da
 * Segurança, nunca é "completado".
 */

export type CnhLidaPorIA = {
  /** o arquivo é uma CNH? (null = os leitores não concordaram) */
  ehCnh: boolean | null;
  nome: string | null;
  /** só dígitos */
  cpf: string | null;
  numero: string | null;
  categoria: string | null;
  validade: string | null;
  emissao: string | null;
  /** rótulos dos campos que ficaram em branco por falta de certeza */
  incertos: string[];
};

export const MIMES_LEITURA_CNH = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

const conferentes = (principal: string) =>
  ["gpt-4o", "gpt-4.1-mini", "gpt-4.1"].filter((m) => m !== principal).slice(0, 2);

const SISTEMA =
  "Você lê a Carteira Nacional de Habilitação (CNH) brasileira: a CNH digital exportada em PDF pelo aplicativo " +
  "CNH do Brasil (antiga Carteira Digital de Trânsito) ou a foto da CNH física. Devolva SOMENTE um JSON com as " +
  "chaves abaixo, e cada uma é um objeto {\"valor\": ..., \"certeza\": \"alta\" | \"media\" | \"baixa\"}:\n" +
  "- \"eh_cnh\": true se o documento é uma CNH brasileira, false se é outro documento;\n" +
  "- \"nome\": o nome do condutor, como está escrito;\n" +
  "- \"cpf\": o CPF do condutor, só os 11 dígitos;\n" +
  "- \"numero_registro\": o Nº REGISTRO da CNH, só os dígitos (11 dígitos); não confunda com o número do espelho " +
  "nem com o RENACH;\n" +
  "- \"categoria\": a CAT. HAB. (ex.: \"AB\", \"D\", \"AE\");\n" +
  "- \"validade\": a data de VALIDADE no formato AAAA-MM-DD;\n" +
  "- \"emissao\": a DATA EMISSÃO do documento no formato AAAA-MM-DD.\n" +
  "Regras de certeza, seja rigoroso:\n" +
  "- \"alta\" SÓ quando cada letra e cada dígito do valor está nítido no documento e você não precisou adivinhar nada.\n" +
  "- Foto borrada, cortada, com reflexo ou dígito parcialmente visível: \"media\" ou \"baixa\".\n" +
  "- NUNCA complete ou corrija um número ou uma data por outro parecido: se um dígito não está legível, a certeza é \"baixa\".\n" +
  "- Campo que não consta no documento: {\"valor\": null, \"certeza\": \"alta\"}.\n" +
  "Não inclua nada além do JSON.";

type Leitura = Record<string, unknown>;

async function lerCom(model: string, apiKey: string, documento: unknown): Promise<{ lido?: Leitura; error?: string }> {
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      ...(/^gpt-4/.test(model) ? { temperature: 0 } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SISTEMA },
        { role: "user", content: [{ type: "text", text: "Leia esta CNH e devolva o JSON." }, documento] },
      ],
    }),
  });
  if (!resp.ok) {
    const corpo = await resp.text();
    let msg = `A leitura falhou (OpenAI, HTTP ${resp.status}).`;
    try {
      const j = JSON.parse(corpo);
      if (j?.error?.message) msg = `A leitura falhou: ${j.error.message}`;
    } catch { /* mantém a mensagem padrão */ }
    return { error: msg };
  }
  const resposta = await resp.json();
  const texto: string = resposta?.choices?.[0]?.message?.content ?? "";
  try {
    return { lido: JSON.parse(texto.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim()) };
  } catch {
    return { error: "A IA não devolveu uma leitura válida." };
  }
}

const texto = (v: unknown) => {
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  return typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim() : null;
};

function campoDe(lido: Leitura, chave: string): { valor: string | null; alta: boolean; baixa: boolean } {
  const bruto = lido[chave];
  if (bruto && typeof bruto === "object") {
    const o = bruto as { valor?: unknown; certeza?: unknown };
    const c = typeof o.certeza === "string" ? o.certeza.trim().toLowerCase() : "";
    return { valor: texto(o.valor), alta: c === "alta", baixa: c !== "alta" && c !== "media" && c !== "média" };
  }
  return { valor: texto(bruto), alta: false, baixa: true };
}

const comparavel = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Manda a CNH à OpenAI e devolve o que os três leitores leram igual, com certeza. */
export async function lerCnhNaOpenAI(arquivo: { bytes: ArrayBuffer; tipo: string; nome: string }): Promise<{ data?: CnhLidaPorIA; error?: string }> {
  const { bytes, tipo, nome } = arquivo;
  const { apiKey, visionModel } = await getPlatformOpenAI();
  if (!apiKey) return { error: "A leitura automática não está configurada. Fale com a Segurança." };

  const base64 = Buffer.from(bytes).toString("base64");
  const documento = tipo === "application/pdf"
    ? { type: "file", file: { filename: nome, file_data: `data:application/pdf;base64,${base64}` } }
    : { type: "image_url", image_url: { url: `data:${tipo};base64,${base64}`, detail: "high" } };

  const [a, ...outras] = await Promise.all([visionModel, ...conferentes(visionModel)].map((m) => lerCom(m, apiKey, documento)));
  if (!a.lido) return { error: a.error ?? "A leitura falhou." };
  for (const o of outras) if (!o.lido) console.error("[cnh-ia] conferência falhou:", o.error);
  const leituras = [a.lido, ...outras.flatMap((o) => (o.lido ? [o.lido] : []))];

  const incertos: string[] = [];
  const certo = (chave: string, rotulo: string, normalizar: (v: string) => string = comparavel): string | null => {
    const campos = leituras.map((l) => campoDe(l, chave));
    const viram = campos.filter((c) => c.valor).length;
    if (viram === 0) return null;
    const principal = campos[0].valor;
    const iguais = viram === campos.length && Boolean(principal)
      && campos.every((c) => normalizar(c.valor!) === normalizar(principal!));
    const altas = campos.filter((c) => c.alta).length;
    const confirmado = iguais && !campos.some((c) => c.baixa) && altas >= (campos.length >= 3 ? 2 : campos.length);
    if (confirmado) return principal;
    if (viram >= 2) incertos.push(rotulo);
    return null;
  };
  const digitos = (v: string) => v.replace(/\D/g, "");

  const eh = certo("eh_cnh", "Tipo do documento");
  const cpf = certo("cpf", "CPF", digitos);
  const numero = certo("numero_registro", "Número de registro", digitos);
  const categoria = certo("categoria", "Categoria", (v) => v.toUpperCase().replace(/[^A-E]/g, ""))?.toUpperCase().replace(/[^A-E]/g, "") ?? null;
  const validade = certo("validade", "Validade");
  const emissao = certo("emissao", "Emissão");

  return {
    data: {
      ehCnh: eh === null ? null : eh === "true",
      nome: certo("nome", "Nome"),
      cpf: cpf ? digitos(cpf) : null,
      numero: numeroDaCnh(numero),
      categoria: categoria && (CATEGORIAS_CNH as readonly string[]).includes(categoria) ? categoria : null,
      validade: dataIso(validade),
      emissao: dataIso(emissao),
      incertos,
    },
  };
}
