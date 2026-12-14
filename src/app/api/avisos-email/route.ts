import { after, NextResponse, type NextRequest } from "next/server";
import { APP_URL } from "@/lib/app-url";
import {
  montarAvisoDeItem, montarResumoSemanal, montarTransferencia,
  type EmailPronto, type ItemDoAviso, type LinhaDoAviso, type PapelNoAviso, type ResumoSemanal, type TransferenciaDeAcoes,
} from "@/lib/avisos-email";
import { mascararSenhas } from "@/lib/chamados-importacao";
import { sendMail } from "@/lib/mailer";
import { getPlatformResend } from "@/lib/platform-integrations";
import { createServiceClient } from "@/lib/supabase/admin";

/**
 * Envia os e-mails de ações e chamados que estão na fila (LUIZ, 30/11/2026).
 *
 * Quem chama é o banco, a cada 2 minutos e só se houver o que enviar
 * (`avisos_email_disparar`), com o segredo do Vault no cabeçalho. Fica fora do
 * proxy de sessão (ver src/proxy.ts), porque não há usuário nesta chamada.
 *
 * `avisos_email_pegar` reserva os e-mails, e cada um vai com a chave do lote:
 * se a resposta se perder e o banco tentar de novo, o Resend não manda outro.
 */
export const maxDuration = 60;

/** por chamada; o que sobrar sai na próxima, 2 minutos depois */
const POR_VEZ = 40;
/** o Resend aceita 10 por segundo, divididos com os outros e-mails do sistema */
const PAUSA_MS = 200;

type Reservado = {
  lote: string;
  para: string;
  tipo: "acao" | "chamado" | "resumo" | "transferencia";
  empresa: string;
  papel: PapelNoAviso;
  item: ItemDoAviso | null;
  linhas: LinhaDoAviso[];
  dados: Omit<ResumoSemanal, "empresa"> | Omit<TransferenciaDeAcoes, "empresa"> | null;
};

function montar(r: Reservado): EmailPronto {
  if (r.tipo === "resumo") return montarResumoSemanal({ ...(r.dados as Omit<ResumoSemanal, "empresa">), empresa: r.empresa }, APP_URL);
  if (r.tipo === "transferencia") return montarTransferencia({ ...(r.dados as Omit<TransferenciaDeAcoes, "empresa">), empresa: r.empresa }, APP_URL);
  let { item, linhas } = { item: r.item!, linhas: r.linhas };
  if (r.tipo === "chamado") {
    // conversa de chamado já teve senha escrita: o título e o motivo da recusa
    // são os únicos textos que saem, e saem com a senha coberta
    item = { ...item, titulo: mascararSenhas(item.titulo).texto };
    linhas = linhas.map((l) => (l.texto ? { ...l, texto: mascararSenhas(l.texto).texto } : l));
  }
  return montarAvisoDeItem({ tipo: r.tipo, empresa: r.empresa, papel: r.papel, item, linhas }, APP_URL);
}

export async function POST(req: NextRequest) {
  const segredo = req.headers.get("x-push-segredo");
  if (!segredo) return NextResponse.json({ error: "não autorizado" }, { status: 401 });

  const admin = createServiceClient();
  const { data, error } = await admin.rpc("avisos_email_pegar", { p_segredo: segredo, p_max: POR_VEZ });
  if (error) {
    const recusado = error.code === "42501";
    if (!recusado) console.error("[avisos-email] pegar", error.message);
    return NextResponse.json({ error: recusado ? "não autorizado" : "falha" }, { status: recusado ? 401 : 500 });
  }
  const reservados = (data ?? []) as unknown as Reservado[];
  if (reservados.length === 0) return NextResponse.json({ emails: 0 });

  // responde já: o banco não precisa esperar o envio
  after(async () => {
    const { apiKey } = await getPlatformResend();
    for (const [i, r] of reservados.entries()) {
      if (i > 0) await new Promise((ok) => setTimeout(ok, PAUSA_MS));
      let assunto = "";
      let resultado: { ok: boolean; error?: string };
      try {
        const email = montar(r);
        assunto = email.assunto;
        resultado = await sendMail({
          apiKey, to: [r.para], subject: email.assunto, html: email.html, text: email.texto,
          idempotencyKey: `aviso-${r.lote}`,
        });
      } catch (e) {
        // um item que não monta não pode segurar os outros
        resultado = { ok: false, error: (e as Error).message };
      }
      const { error: e2 } = await admin.rpc("avisos_email_concluir", {
        p_segredo: segredo, p_lote: r.lote, p_ok: resultado.ok, p_para: r.para,
        p_assunto: assunto, p_erro: resultado.error ?? null,
      });
      if (e2) console.error("[avisos-email] concluir", e2.message);
    }
  });

  return NextResponse.json({ emails: reservados.length }, { status: 202 });
}
