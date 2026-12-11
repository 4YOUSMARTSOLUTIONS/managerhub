import { NextResponse, type NextRequest } from "next/server";
import { APP_URL } from "@/lib/app-url";
import { montarEmailDeDocumento, type EnvioDeDocumento } from "@/lib/seg-documentos-email";
import { sendMail } from "@/lib/mailer";
import { getPlatformResend } from "@/lib/platform-integrations";
import { createServiceClient } from "@/lib/supabase/admin";

/**
 * Os e-mails dos avisos de CNH e toxicológico (LUIZ, 11/12/2026), uma vez por
 * dia às 07:00, logo depois do sininho. Quem chama é o banco
 * (`seg_docs_disparar`, pg_cron) com o segredo do Vault no cabeçalho; fica fora
 * do proxy de sessão (src/proxy.ts). `seg_docs_pegar` confere o segredo, marca
 * o que sai (a trava contra repetir) e devolve um envio por aviso com e-mail.
 */
export const maxDuration = 60;

/** o Resend aceita 10 por segundo, divididos com os outros e-mails do sistema */
const PAUSA_MS = 200;

export async function POST(req: NextRequest) {
  const segredo = req.headers.get("x-push-segredo");
  if (!segredo) return NextResponse.json({ error: "não autorizado" }, { status: 401 });

  const admin = createServiceClient();
  const { data, error } = await admin.rpc("seg_docs_pegar", { p_segredo: segredo });
  if (error) {
    const recusado = error.code === "42501";
    if (!recusado) console.error("[seg-documentos] pegar", error.message);
    return NextResponse.json({ error: recusado ? "não autorizado" : "falhou" }, { status: recusado ? 401 : 500 });
  }

  const envios = (data ?? []) as unknown as EnvioDeDocumento[];
  if (envios.length === 0) return NextResponse.json({ enviados: 0 });

  const { apiKey } = await getPlatformResend();
  if (!apiKey) {
    console.error("[seg-documentos] integração de e-mail não configurada");
    return NextResponse.json({ enviados: 0 });
  }

  let enviados = 0;
  let falhas = 0;
  for (const e of envios) {
    const m = montarEmailDeDocumento(e, APP_URL);
    const r = await sendMail({
      apiKey, to: [e.email], subject: m.assunto, html: m.html, text: m.texto,
      idempotencyKey: `seg-documentos-${e.id}`,
    });
    if (r.ok) enviados++;
    else falhas++;
    await new Promise((ok) => setTimeout(ok, PAUSA_MS));
  }
  if (falhas) console.error("[seg-documentos] falhas:", falhas);
  return NextResponse.json({ enviados, falhas });
}
