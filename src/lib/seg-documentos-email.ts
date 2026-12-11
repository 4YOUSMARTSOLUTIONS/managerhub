import { COR, FONTE, botao, escHtml, moldura, tituloDeSecao } from "@/lib/email-moldura";

/**
 * Os e-mails dos avisos de CNH e toxicológico (LUIZ, 11/12/2026), montados do
 * que `seg_docs_pegar` devolve. O texto já vem pronto do banco (o mesmo do
 * sininho); aqui só se põe na moldura, com o botão para a tela certa.
 */

/** uma linha da lista de pendências do resumo semanal (seg_docs_pendencias) */
export type PendenciaDoResumo = {
  situacao: "vencido" | "vence30" | "categoria" | "sem";
  documento: string;
  nome: string;
  matricula: string | null;
  unidade: string | null;
  funcao: string | null;
  vencimento: string | null;
  categoria: string | null;
  categoria_minima: string | null;
};

const GRUPOS: { situacao: PendenciaDoResumo["situacao"]; titulo: string }[] = [
  { situacao: "vencido", titulo: "Vencidos" },
  { situacao: "vence30", titulo: "Vencem em até 30 dias" },
  { situacao: "categoria", titulo: "CNH com categoria abaixo da exigida" },
  { situacao: "sem", titulo: "Sem cadastro" },
];

const br = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

/** a lista do resumo, por situação, numa tabela que o Outlook entende */
function listaEmHtml(lista: PendenciaDoResumo[]): string {
  const cel = `style="padding:6px 8px;border-bottom:1px solid ${COR.borda};${FONTE};font-size:12px;color:${COR.texto};vertical-align:top"`;
  const cab = `style="padding:6px 8px;border-bottom:1px solid ${COR.borda};${FONTE};font-size:11px;color:${COR.suave};text-align:left;text-transform:uppercase"`;
  return GRUPOS.map((g) => {
    const itens = lista.filter((x) => x.situacao === g.situacao);
    if (itens.length === 0) return "";
    const ultima = (x: PendenciaDoResumo) =>
      g.situacao === "sem" ? "Sem registro"
        : g.situacao === "categoria" ? `Tem ${x.categoria ?? "—"}, exige ${x.categoria_minima ?? "—"}`
        : br(x.vencimento);
    const linhas = itens.map((x) => `<tr>
<td ${cel}>${escHtml(x.unidade ?? "")}</td><td ${cel}>${escHtml(x.matricula ?? "")}</td>
<td ${cel}><strong>${escHtml(x.nome)}</strong></td><td ${cel}>${escHtml(x.funcao ?? "")}</td>
<td ${cel}>${escHtml(x.documento)}</td><td ${cel}>${escHtml(ultima(x))}</td></tr>`).join("");
    return `${tituloDeSecao(`${g.titulo} (${itens.length})`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
<tr><th ${cab}>Unidade</th><th ${cab}>Matrícula</th><th ${cab}>Colaborador</th><th ${cab}>Função</th><th ${cab}>Documento</th><th ${cab}>${g.situacao === "categoria" ? "Categoria" : g.situacao === "sem" ? "" : "Vencimento"}</th></tr>
${linhas}</table>`;
  }).join("");
}

export type EnvioDeDocumento = {
  id: string;
  tipo: "cnh" | "toxicologico" | "resumo";
  papel: "colaborador" | "gestor" | "seguranca";
  marco: string;
  titulo: string;
  corpo: string;
  email: string;
  para: string | null;
  empresa: string;
  /** só no resumo da Segurança: as pendências de hoje */
  lista?: PendenciaDoResumo[] | null;
};

export function montarEmailDeDocumento(e: EnvioDeDocumento, appUrl: string): { assunto: string; html: string; texto: string } {
  const doColaborador = e.papel === "colaborador";
  const url = doColaborador ? `${appUrl}/minha-cnh` : `${appUrl}/seguranca/cnh`;
  const icone = e.marco.startsWith("vencida") || e.marco === "gestor:vencida" ? "⛔" : "⏰";
  const assunto = `${icone} ${e.titulo}`;
  const rotuloDoBotao = doColaborador
    ? (e.tipo === "cnh" ? "Abrir Minha CNH" : "Ver o meu exame")
    : "Abrir CNH e Toxicológico";

  const corpo = `<p style="margin:0 0 6px;font-size:19px;line-height:1.35;font-weight:bold;color:${COR.texto}">${escHtml(e.titulo)}</p>
<p style="margin:0 0 16px;font-size:14px;color:${COR.texto}">${escHtml(e.corpo)}</p>
${e.lista?.length ? listaEmHtml(e.lista) : ""}
${botao(url, rotuloDoBotao)}`;

  const rodape = doColaborador
    ? "Você recebeu este e-mail porque a sua função exige o documento em dia. Para atualizar a CNH, envie o PDF da CNH digital em Minha CNH."
    : e.papel === "gestor"
      ? "Você recebeu este e-mail porque é o gestor do colaborador."
      : "Você recebeu este resumo porque está na lista do resumo semanal de CNH e Toxicológico (Equipe de Segurança e os níveis escolhidos nos parâmetros).";

  const html = moldura({ empresa: e.empresa, resumo: e.corpo, corpo, rodape });
  const textoDaLista = (e.lista ?? []).map((x) =>
    `- [${GRUPOS.find((g) => g.situacao === x.situacao)?.titulo ?? x.situacao}] ${x.unidade ?? ""} ${x.matricula ?? ""} ${x.nome} (${x.funcao ?? ""}) ${x.documento}${x.vencimento ? ` ${br(x.vencimento)}` : ""}`);
  const texto = [e.titulo, "", e.corpo, ...(textoDaLista.length ? ["", ...textoDaLista] : []), "", `Manager HUB: ${url}`].join("\n");
  return { assunto, html, texto };
}
