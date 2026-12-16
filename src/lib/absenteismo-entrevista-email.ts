import { COR, FONTE, botao, escHtml, moldura, tituloDeSecao } from "@/lib/email-moldura";
import { textoDaAusencia, type PeriodoDaEntrevista } from "@/lib/entrevistas";

/**
 * Os e-mails da Entrevista de absenteísmo (LUIZ, 09/12/2026), montados a
 * partir do que `absenteismo_entrevistas_pegar` devolve:
 *  - "nova": o colaborador voltou, faça a entrevista (ao gestor);
 *  - "atrasada": passou o prazo (ao gestor);
 *  - "atrasada_equipe": o gestor da equipe ainda não fez (ao gestor do gestor).
 */

export type EnvioDeEntrevista = {
  id: string;
  tipo: "nova" | "atrasada" | "atrasada_equipe";
  email: string;
  para: string | null;
  empresa: string;
  link: string | null;
  nome: string | null;
  matricula: string | null;
  setor: string | null;
  unidade: string | null;
  motivo: string | null;
  gestor: string | null;
  inicio: string;
  fim: string;
  /** cada lançamento, quando a ausência veio em mais de um seguidos (16/12/2026) */
  periodos?: PeriodoDaEntrevista[] | null;
  retorno: string;
  prazo: string;
};

const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function montarEmailDaEntrevista(e: EnvioDeEntrevista, appUrl: string): { assunto: string; html: string; texto: string } {
  const quem = e.nome ?? "Colaborador";
  const ausencia = textoDaAusencia(e, br);
  const urlPortal = `${appUrl}/absenteismos?aba=entrevistas`;

  const assunto = e.tipo === "nova"
    ? `📝 Entrevista de absenteísmo: ${quem} voltou`
    : e.tipo === "atrasada"
      ? `⏰ Entrevista de absenteísmo atrasada: ${quem}`
      : `⏰ Entrevista de absenteísmo atrasada na sua equipe: ${quem}`;

  const titulo = e.tipo === "nova" ? "Faça a entrevista de absenteísmo" : "Entrevista de absenteísmo atrasada";
  const frase = e.tipo === "nova"
    ? `${quem} voltou da ausência. Faça a Entrevista de absenteísmo no sistema da AMBEV até ${br(e.prazo)} e marque como realizada no Manager HUB.`
    : e.tipo === "atrasada"
      ? `O prazo da entrevista de ${quem} era ${br(e.prazo)}. Faça no sistema da AMBEV o quanto antes e marque como realizada no Manager HUB.`
      : `${e.gestor ?? "O gestor"} ainda não fez a Entrevista de absenteísmo de ${quem}, que venceu em ${br(e.prazo)}.`;

  const linhas: [string, string][] = [
    ["Colaborador", `${quem}${e.matricula ? ` (matrícula ${e.matricula})` : ""}`],
    ["Motivo", e.motivo ?? "Ausência"],
    ["Ausência", ausencia],
    ["Retorno", br(e.retorno)],
    ["Prazo", br(e.prazo)],
    ...(e.tipo === "atrasada_equipe" && e.gestor ? [["Gestor", e.gestor] as [string, string]] : []),
    ...(e.setor ? [["Setor", e.setor] as [string, string]] : []),
    ...(e.unidade ? [["Unidade", e.unidade] as [string, string]] : []),
  ];
  const tabela = `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${linhas.map(([r, v]) =>
    `<tr><td valign="top" style="padding:3px 16px 3px 0;${FONTE};font-size:13px;color:${COR.suave};white-space:nowrap">${escHtml(r)}</td><td style="padding:3px 0;${FONTE};font-size:13px;color:${COR.texto}"><strong>${escHtml(v)}</strong></td></tr>`).join("")}</table>`;

  // o gestor tem o formulário à mão; o gestor do gestor, a tela de acompanhamento
  const botoes = e.tipo === "atrasada_equipe"
    ? botao(urlPortal, "Ver as entrevistas da equipe")
    : `${e.link ? botao(e.link, "Fazer a entrevista na AMBEV") : ""}<p style="margin:6px 0 0;font-size:13px">Já fez? <a href="${escHtml(urlPortal)}" style="color:${COR.marca};font-weight:bold">Marque como realizada no Manager HUB</a>.</p>`;

  const corpo = `<p style="margin:0 0 6px;font-size:19px;line-height:1.35;font-weight:bold;color:${COR.texto}">${escHtml(titulo)}</p>
<p style="margin:0 0 16px;font-size:14px;color:${COR.texto}">${escHtml(frase)}</p>
${tituloDeSecao("Dados")}${tabela}
${botoes}`;

  const html = moldura({
    empresa: e.empresa,
    resumo: frase,
    corpo,
    rodape: "Você recebeu este e-mail porque é gestor do colaborador ou está acima dele na equipe. A entrevista é feita no sistema da AMBEV; o Manager HUB só registra que ela foi feita.",
  });

  const texto = [
    titulo, "", frase, "",
    ...linhas.map(([r, v]) => `${r}: ${v}`), "",
    ...(e.tipo !== "atrasada_equipe" && e.link ? [`Fazer a entrevista na AMBEV: ${e.link}`] : []),
    `Manager HUB: ${urlPortal}`,
  ].join("\n");

  return { assunto, html, texto };
}
