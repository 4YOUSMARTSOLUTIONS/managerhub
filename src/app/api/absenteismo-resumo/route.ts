import { NextResponse, type NextRequest } from "next/server";
import { APP_URL } from "@/lib/app-url";
import { montarResumoAbsenteismo, type AusenteDoResumo, type EntrevistaDoResumo, type ItemDoResumo } from "@/lib/absenteismo-email";
import { sendMail } from "@/lib/mailer";
import { getPlatformResend } from "@/lib/platform-integrations";
import { createServiceClient } from "@/lib/supabase/admin";

/**
 * O resumo diário de absenteísmo (LUIZ, 08/12/2026): de segunda a sábado, às 12:00 e às 18:00, com os
 * absenteísmos sinalizados no dia e a relação dos ausentes no dia.
 *
 * Quem chama é o banco (`absenteismo_resumo_disparar`, pg_cron), com o segredo
 * do Vault no cabeçalho. Fica fora do proxy de sessão (ver src/proxy.ts),
 * porque não há usuário nesta chamada. `absenteismo_resumo_pegar` confere o
 * segredo, grava o horário (a trava contra repetir) e devolve o que cada
 * pessoa recebe; aqui só se monta e envia, um e-mail por pessoa.
 */
export const maxDuration = 60;

/** o Resend aceita 10 por segundo, divididos com os outros e-mails do sistema */
const PAUSA_MS = 200;

type ResumoDoBanco = {
  id: string;
  empresa: string;
  /** o dia (AAAA-MM-DD) e o horário do envio */
  dia: string;
  ate: string;
  para: { email: string; nome: string | null; motivo: string; sinalizados: ItemDoResumo[]; ausentes: AusenteDoResumo[]; entrevistas?: EntrevistaDoResumo[] }[];
};

export async function POST(req: NextRequest) {
  const segredo = req.headers.get("x-push-segredo");
  if (!segredo) return NextResponse.json({ error: "não autorizado" }, { status: 401 });

  const admin = createServiceClient();
  const { data, error } = await admin.rpc("absenteismo_resumo_pegar", { p_segredo: segredo });
  if (error) {
    const recusado = error.code === "42501";
    if (!recusado) console.error("[absenteismo-resumo] pegar", error.message);
    return NextResponse.json({ error: recusado ? "não autorizado" : "falhou" }, { status: recusado ? 401 : 500 });
  }

  const resumos = (data ?? []) as unknown as ResumoDoBanco[];
  if (resumos.length === 0) return NextResponse.json({ enviados: 0 });

  const { apiKey } = await getPlatformResend();
  let total = 0;
  for (const r of resumos) {
    if (!apiKey) {
      await admin.from("absenteismo_resumos").update({ erro: "integração de e-mail não configurada" }).eq("id", r.id);
      continue;
    }
    let enviados = 0;
    const erros: string[] = [];
    for (const p of r.para) {
      const m = montarResumoAbsenteismo({
        empresa: r.empresa, dia: r.dia, ate: r.ate, motivo: p.motivo, sinalizados: p.sinalizados, ausentes: p.ausentes,
        entrevistas: p.entrevistas ?? [],
      }, APP_URL);
      const envio = await sendMail({
        apiKey, to: [p.email], subject: m.assunto, html: m.html, text: m.texto,
        idempotencyKey: `absenteismo-resumo-${r.id}-${p.email}`,
      });
      if (envio.ok) enviados++;
      else erros.push(`${p.email}: ${envio.error ?? "falhou"}`);
      await new Promise((ok) => setTimeout(ok, PAUSA_MS));
    }
    total += enviados;
    await admin.from("absenteismo_resumos")
      .update({ enviados, erro: erros.length ? erros.join("; ").slice(0, 1000) : null })
      .eq("id", r.id);
    if (erros.length) console.error("[absenteismo-resumo] falhas:", erros.length);
  }
  return NextResponse.json({ enviados: total });
}
