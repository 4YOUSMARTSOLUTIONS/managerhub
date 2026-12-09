import { NextResponse, type NextRequest } from "next/server";
import { APP_URL } from "@/lib/app-url";
import { montarEmailDaEntrevista, type EnvioDeEntrevista } from "@/lib/absenteismo-entrevista-email";
import { sendMail } from "@/lib/mailer";
import { getPlatformResend } from "@/lib/platform-integrations";
import { createServiceClient } from "@/lib/supabase/admin";

/**
 * Os e-mails da Entrevista de absenteísmo (LUIZ, 09/12/2026), uma vez por dia
 * às 07:00. Quem chama é o banco (`absenteismo_entrevistas_disparar`, pg_cron),
 * com o segredo do Vault no cabeçalho; fica fora do proxy de sessão (ver
 * src/proxy.ts). `absenteismo_entrevistas_pegar` confere o segredo, abre as
 * pendências do dia, marca o que já saiu (a trava contra repetir) e devolve o
 * que cada pessoa recebe; aqui só se monta e envia, um e-mail por pessoa.
 */
export const maxDuration = 60;

/** o Resend aceita 10 por segundo, divididos com os outros e-mails do sistema */
const PAUSA_MS = 200;

export async function POST(req: NextRequest) {
  const segredo = req.headers.get("x-push-segredo");
  if (!segredo) return NextResponse.json({ error: "não autorizado" }, { status: 401 });

  const admin = createServiceClient();
  const { data, error } = await admin.rpc("absenteismo_entrevistas_pegar", { p_segredo: segredo });
  if (error) {
    const recusado = error.code === "42501";
    if (!recusado) console.error("[absenteismo-entrevistas] pegar", error.message);
    return NextResponse.json({ error: recusado ? "não autorizado" : "falhou" }, { status: recusado ? 401 : 500 });
  }

  const envios = (data ?? []) as unknown as EnvioDeEntrevista[];
  if (envios.length === 0) return NextResponse.json({ enviados: 0 });

  const { apiKey } = await getPlatformResend();
  if (!apiKey) {
    console.error("[absenteismo-entrevistas] integração de e-mail não configurada");
    return NextResponse.json({ enviados: 0 });
  }

  let enviados = 0;
  let falhas = 0;
  for (const e of envios) {
    const m = montarEmailDaEntrevista(e, APP_URL);
    const r = await sendMail({
      apiKey, to: [e.email], subject: m.assunto, html: m.html, text: m.texto,
      idempotencyKey: `absenteismo-entrevista-${e.id}-${e.tipo}-${e.email}`,
    });
    if (r.ok) enviados++;
    else falhas++;
    await new Promise((ok) => setTimeout(ok, PAUSA_MS));
  }
  if (falhas) console.error("[absenteismo-entrevistas] falhas:", falhas);
  return NextResponse.json({ enviados, falhas });
}
