import { COR, botao, escHtml, moldura } from "@/lib/email-moldura";

/**
 * Os e-mails dos avisos de CNH e toxicológico (LUIZ, 11/12/2026), montados do
 * que `seg_docs_pegar` devolve. O texto já vem pronto do banco (o mesmo do
 * sininho); aqui só se põe na moldura, com o botão para a tela certa.
 */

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
};

export function montarEmailDeDocumento(e: EnvioDeDocumento, appUrl: string): { assunto: string; html: string; texto: string } {
  const doColaborador = e.papel === "colaborador";
  const url = doColaborador ? `${appUrl}/minha-cnh` : `${appUrl}/seguranca/cnh`;
  const icone = e.marco.startsWith("vencida") || e.marco === "gestor:vencida" ? "⛔" : "⏰";
  const assunto = `${icone} ${e.titulo}`;
  const rotuloDoBotao = doColaborador
    ? (e.tipo === "cnh" ? "Abrir Minha CNH" : "Ver o meu exame")
    : "Abrir CNH e toxicológico";

  const corpo = `<p style="margin:0 0 6px;font-size:19px;line-height:1.35;font-weight:bold;color:${COR.texto}">${escHtml(e.titulo)}</p>
<p style="margin:0 0 16px;font-size:14px;color:${COR.texto}">${escHtml(e.corpo)}</p>
${botao(url, rotuloDoBotao)}`;

  const rodape = doColaborador
    ? "Você recebeu este e-mail porque a sua função exige o documento em dia. Para atualizar a CNH, envie o PDF da CNH digital em Minha CNH."
    : e.papel === "gestor"
      ? "Você recebeu este e-mail porque é o gestor do colaborador."
      : "Você recebeu este e-mail porque faz parte da Equipe de Segurança.";

  const html = moldura({ empresa: e.empresa, resumo: e.corpo, corpo, rodape });
  const texto = [e.titulo, "", e.corpo, "", `Manager HUB: ${url}`].join("\n");
  return { assunto, html, texto };
}
