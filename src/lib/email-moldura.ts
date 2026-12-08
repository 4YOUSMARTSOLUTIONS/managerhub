/**
 * A moldura comum dos e-mails do Manager HUB: faixa da marca, cartão branco,
 * botão roxo e rodapé. Nasceu nos e-mails de ações e chamados (30/11/2026) e
 * passou a vestir também os comunicados de absenteísmo (08/12/2026), para todo
 * e-mail do sistema ter a mesma cara.
 *
 * Só HTML, sem nada de servidor. Tabelas e estilo na própria tag, que é o que o
 * Outlook entende; as cores são hex porque e-mail não lê as variáveis do CSS.
 */

export const COR = {
  fundo: "#f4f3fa", papel: "#ffffff", borda: "#e3e1ef", texto: "#17162b", suave: "#5f5d76",
  marca: "#5b37e0", citacao: "#f7f6fc", alerta: "#fff6e0", alertaBorda: "#e0a100", perigo: "#c0262d",
};

export const FONTE = "font-family:Arial,Helvetica,sans-serif";

export function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function botao(url: string, rotulo: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 4px"><tr>
<td bgcolor="${COR.marca}" style="border-radius:8px"><a href="${escHtml(url)}" style="display:inline-block;padding:12px 22px;${FONTE};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">${escHtml(rotulo)}</a></td>
</tr></table>`;
}

/** `resumo`: a linha que o programa de e-mail mostra ao lado do assunto, na lista. */
export function moldura(o: { empresa: string; resumo: string; corpo: string; rodape: string }): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Manager HUB</title></head>
<body style="margin:0;padding:0;background:${COR.fundo}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escHtml(o.resumo)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COR.fundo}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td style="${FONTE};font-size:13px;color:${COR.suave};padding:0 4px 10px"><strong style="color:${COR.marca}">Manager HUB</strong> &nbsp;·&nbsp; ${escHtml(o.empresa)}</td></tr>
<tr><td bgcolor="${COR.papel}" style="background:${COR.papel};border:1px solid ${COR.borda};border-top:4px solid ${COR.marca};border-radius:10px;padding:24px;${FONTE};font-size:14px;line-height:1.5;color:${COR.texto}">
${o.corpo}
</td></tr>
<tr><td style="${FONTE};font-size:12px;line-height:1.5;color:${COR.suave};padding:14px 4px 0">${o.rodape}</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export const tituloDeSecao = (t: string) =>
  `<p style="margin:20px 0 8px;font-size:12px;font-weight:bold;color:${COR.suave};text-transform:uppercase;letter-spacing:0.04em">${escHtml(t)}</p>`;
