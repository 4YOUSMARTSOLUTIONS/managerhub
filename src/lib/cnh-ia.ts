import { getPlatformOpenAI } from "@/lib/platform-integrations";
import { CATEGORIAS_CNH, dataIso, numeroDaCnh, validadeCoerente } from "@/lib/seg-documentos";
import { pngDePixels } from "@/lib/png-simples";
import { carregarPdfjs } from "@/lib/pdfjs-servidor";

/*
 * Leitura da CNH com IA (LUIZ, 11/12/2026). Módulo de servidor sem "use
 * server": quem chama é a action `enviarMinhaCnh`, que confere quem pede e o
 * CPF. A chave da OpenAI é a da plataforma e não sai daqui.
 *
 * O mesmo cuidado da leitura do atestado (atestado-ia.ts): três modelos leem o
 * mesmo arquivo em paralelo, e um campo só entra quando os três leram igual,
 * sem nenhum com certeza baixa. O que não fecha vai para a conferência da
 * Segurança, nunca é "completado".
 *
 * O PDF do app CNH do Brasil é uma página A4 com a CNH DENTRO de imagens
 * (963x680), e o texto do PDF não tem nenhum dado. Mandado inteiro, a OpenAI vê
 * a página reduzida e os três modelos "leram" coisas diferentes com certeza
 * alta (teste do LUIZ, 11/12/2026). Por isso as imagens saem do PDF no tamanho
 * original (`imagensDoPdf`) e vão sozinhas; o PDF inteiro só se não houver
 * imagem nenhuma.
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

/** só o PDF do app CNH do Brasil (LUIZ, 11/12/2026): foto chegava cortada e de qualquer jeito */
export const MIMES_LEITURA_CNH = ["application/pdf"];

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

async function lerCom(model: string, apiKey: string, documento: unknown[]): Promise<{ lido?: Leitura; error?: string }> {
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      ...(/^gpt-4/.test(model) ? { temperature: 0 } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SISTEMA },
        { role: "user", content: [{ type: "text", text: "Leia esta CNH e devolva o JSON." }, ...documento] },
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

/**
 * As imagens de dentro do PDF, no tamanho original, em PNG. Só as grandes (a
 * CNH), até 4; QR code e brasões ficam de fora. pdfjs SÓ por import dinâmico
 * dentro da função: no topo do módulo ele derruba as actions em produção.
 */
async function imagensDoPdf(bytes: ArrayBuffer): Promise<Buffer[]> {
  const pdfjs = await carregarPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true, isEvalSupported: false }).promise;
  const saida: Buffer[] = [];
  try {
    for (let p = 1; p <= Math.min(doc.numPages, 3) && saida.length < 4; p++) {
      const page = await doc.getPage(p);
      const ops = await page.getOperatorList();
      for (let i = 0; i < ops.fnArray.length && saida.length < 4; i++) {
        if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
        const nome = ops.argsArray[i][0] as string;
        const img = await new Promise<{ width: number; height: number; kind: number; data?: Uint8ClampedArray } | null>((ok) => {
          const desiste = setTimeout(() => ok(null), 5000);
          try { page.objs.get(nome, (o: unknown) => { clearTimeout(desiste); ok(o as never); }); } catch { clearTimeout(desiste); ok(null); }
        });
        // kind 2 = RGB, 3 = RGBA; a CNH tem 963x680, QR code e brasões são menores
        if (!img?.data || (img.kind !== 2 && img.kind !== 3) || img.width < 400 || img.height < 250) continue;
        saida.push(pngDePixels(img.width, img.height, img.data, img.kind === 3 ? 4 : 3));
      }
    }
  } finally {
    await doc.destroy();
  }
  return saida;
}

/** Manda a CNH à OpenAI e devolve o que os três leitores leram igual, com certeza. */
export async function lerCnhNaOpenAI(arquivo: { bytes: ArrayBuffer; tipo: string; nome: string }): Promise<{ data?: CnhLidaPorIA; error?: string }> {
  const { bytes, tipo, nome } = arquivo;
  const { apiKey, visionModel } = await getPlatformOpenAI();
  if (!apiKey) return { error: "A leitura automática não está configurada. Fale com a Segurança." };

  let documento: unknown[];
  let imagens: Buffer[] = [];
  if (tipo === "application/pdf") {
    try {
      imagens = await imagensDoPdf(bytes);
    } catch (e) {
      console.error("[cnh-ia] imagens do PDF:", (e as Error).message);
    }
  }
  if (imagens.length > 0) {
    documento = imagens.map((b) => ({ type: "image_url", image_url: { url: `data:image/png;base64,${b.toString("base64")}`, detail: "high" } }));
  } else {
    const base64 = Buffer.from(bytes).toString("base64");
    documento = [tipo === "application/pdf"
      ? { type: "file", file: { filename: nome, file_data: `data:application/pdf;base64,${base64}` } }
      : { type: "image_url", image_url: { url: `data:${tipo};base64,${base64}`, detail: "high" } }];
  }

  // Os três leem em paralelo; quem falhar tenta de novo uma vez (18/12/2026:
  // a falha "A IA não devolveu uma leitura válida" costuma ser passageira).
  const modelos = [visionModel, ...conferentes(visionModel)];
  const resultados = await Promise.all(modelos.map((m) => lerCom(m, apiKey, documento)));
  await Promise.all(resultados.map(async (r, i) => {
    if (r.lido) return;
    console.error("[cnh-ia] leitura falhou, tentando de novo:", modelos[i], r.error);
    resultados[i] = await lerCom(modelos[i], apiKey, documento);
  }));
  const [a, ...outras] = resultados;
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
    // OS TRÊS precisam ter lido (18/12/2026). Antes a conta era feita com quem
    // respondeu, e com dois leitores fora do ar a leitura de um só entrava.
    const confirmado = campos.length >= 3 && iguais && !campos.some((c) => c.baixa) && altas >= 2;
    if (confirmado) return principal;
    if (viram >= 2) incertos.push(rotulo);
    return null;
  };
  const digitos = (v: string) => v.replace(/\D/g, "");

  const eh = certo("eh_cnh", "Tipo do documento");
  const cpf = certo("cpf", "CPF", digitos);
  const numero = certo("numero_registro", "Número de registro", digitos);
  const categoria = certo("categoria", "Categoria", (v) => v.toUpperCase().replace(/[^A-E]/g, ""))?.toUpperCase().replace(/[^A-E]/g, "") ?? null;
  let validade = dataIso(certo("validade", "Validade"));
  let emissao = dataIso(certo("emissao", "Emissão"));
  // Datas que não fecham entre si não são aproveitadas: o colaborador preenche
  // olhando a CNH. A validade é no máximo 10 anos depois da emissão (lei), com
  // folga de 60 dias, e a emissão não pode ser no futuro.
  const hojeIso = new Date().toISOString().slice(0, 10);
  if (emissao && emissao > hojeIso) { emissao = null; incertos.push("Emissão"); }
  if (emissao && validade && !validadeCoerente(emissao, validade)) {
    validade = null;
    incertos.push("Validade");
  }

  return {
    data: {
      ehCnh: eh === null ? null : eh === "true",
      nome: certo("nome", "Nome"),
      cpf: cpf ? digitos(cpf) : null,
      numero: numeroDaCnh(numero),
      categoria: categoria && (CATEGORIAS_CNH as readonly string[]).includes(categoria) ? categoria : null,
      validade,
      emissao,
      incertos: [...new Set(incertos)],
    },
  };
}
