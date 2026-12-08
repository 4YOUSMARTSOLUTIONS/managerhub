// Envio de e-mail transacional via Resend (HTTP API).
// No-op silencioso quando a chave não está configurada — nunca deve quebrar o fluxo.

import type { IcsMethod } from "./ics";

export const ORGANIZER_EMAIL = "noreply@4yousmartsolutions.com.br";
export const INVITE_FROM = `Manager HUB <${ORGANIZER_EMAIL}>`;

type Anexo = { filename: string; content: string; content_type: string };

const MAX_DESTINATARIOS = 50;

/**
 * A ida ao Resend, num lugar só.
 *
 * Devolve o erro em texto em vez de só um booleano porque quem chama agora
 * guarda esse motivo: sem fila, sem retry e sem retorno de bounce, o registro do
 * que deu errado é a única pista que sobra quando alguém disser "não recebi".
 */
async function postResend(
  apiKey: string,
  payload: Record<string, unknown>,
  /** a mesma chave em 24 h não manda o e-mail de novo */
  idempotencyKey?: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const corpo = await resp.text().catch(() => "");
      // a tentativa anterior com esta chave já foi aceita (o conteúdo é que mudou
      // de lá para cá): o e-mail saiu, e insistir não manda outro
      if (idempotencyKey && resp.status === 409 && corpo.includes("invalid_idempotent_request")) return { ok: true };
      console.error("[mailer] Resend falhou:", resp.status, corpo);
      return { ok: false, error: `${resp.status} ${corpo}`.trim().slice(0, 300) };
    }
    return { ok: true };
  } catch (e) {
    const msg = (e as Error).message;
    console.error("[mailer] erro ao enviar:", msg);
    return { ok: false, error: msg.slice(0, 300) };
  }
}

export type SendInviteInput = {
  apiKey: string;
  to: string[];
  subject: string;
  html: string;
  ics: string;
  method: IcsMethod;
};

/** Envia o convite (.ics) por e-mail via Resend. Retorna true se enviou, false se pulou/falhou. */
export async function sendInvite(input: SendInviteInput): Promise<boolean> {
  const apiKey = input.apiKey?.trim();
  if (!apiKey) return false; // e-mail não configurado — segue sem enviar
  const to = input.to.filter((e) => e && e.includes("@"));
  if (to.length === 0) return false;

  const anexos: Anexo[] = [
    {
      filename: "invite.ics",
      content: Buffer.from(input.ics, "utf-8").toString("base64"),
      content_type: `text/calendar; charset=utf-8; method=${input.method}`,
    },
  ];

  // o Resend recusa mais de 50 destinatários por e-mail, e uma reunião por
  // hierarquia passa disso; a pausa respeita o limite de envios por segundo
  let tudoCerto = true;
  for (let i = 0; i < to.length; i += MAX_DESTINATARIOS) {
    if (i > 0) await new Promise((r) => setTimeout(r, 600));
    const { ok } = await postResend(apiKey, {
      from: INVITE_FROM,
      to: to.slice(i, i + MAX_DESTINATARIOS),
      subject: input.subject,
      html: input.html,
      attachments: anexos,
    });
    if (!ok) tudoCerto = false;
  }
  return tudoCerto;
}

export type SendMailInput = {
  apiKey: string;
  to: string[];
  subject: string;
  html: string;
  /** para quem responder: sem isto a resposta cai em `noreply@` e morre */
  replyTo?: string;
  /** a versão em texto puro, para quem não abre HTML */
  text?: string;
  /** identifica o envio: repetir a chamada não manda o e-mail duas vezes */
  idempotencyKey?: string;
};

/**
 * E-mail simples, sem anexo de calendário.
 *
 * `sendInvite` sempre anexa um `.ics`, e um comunicado de não comparecimento com
 * anexo de calendário é lixo na caixa de quem recebe. Daí a segunda porta, em
 * vez de tornar o anexo opcional lá: convite e comunicado têm exigências
 * diferentes, e misturá-las faria a assinatura mentir sobre as duas.
 */
export async function sendMail(input: SendMailInput): Promise<{ ok: boolean; error?: string }> {
  const apiKey = input.apiKey?.trim();
  if (!apiKey) return { ok: false, error: "integração de e-mail não configurada" };
  const to = [...new Set(input.to.map((e) => e.trim().toLowerCase()))].filter((e) => e && e.includes("@"));
  if (to.length === 0) return { ok: false, error: "sem destinatário" };

  return postResend(apiKey, {
    from: INVITE_FROM,
    to,
    subject: input.subject,
    html: input.html,
    ...(input.text ? { text: input.text } : {}),
    ...(input.replyTo ? { reply_to: input.replyTo } : {}),
  }, input.idempotencyKey);
}

/**
 * O mesmo e-mail para muita gente, UM POR PESSOA (ninguém vê o endereço do
 * outro), em lotes de até 100 pelo endpoint de lote do Resend. Nasceu com os
 * Comunicados (LUIZ, 04/12/2026): mandar 300 um a um estourava o limite de
 * envios por segundo e o tempo da função.
 *
 * Cada lote leva a sua chave de idempotência (`<chave>-<n>`): repetir a
 * chamada não manda de novo. Devolve os endereços que saíram e o erro do
 * primeiro lote que falhou.
 */
export async function sendMailBatch(input: {
  apiKey: string;
  to: string[];
  subject: string;
  html: string;
  text?: string;
  /** para onde vai o "Responder" (o comunicado de absenteísmo: quem lançou) */
  replyTo?: string;
  idempotencyKey: string;
}): Promise<{ enviados: string[]; invalidos: string[]; error?: string }> {
  const apiKey = input.apiKey?.trim();
  if (!apiKey) return { enviados: [], invalidos: [], error: "integração de e-mail não configurada" };
  // um endereço fora do formato faz o Resend recusar o lote INTEIRO (422): fica de fora
  const unicos = [...new Set(input.to.map((e) => e.trim().toLowerCase()))].filter(Boolean);
  const valido = (e: string) => /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]+$/.test(e);
  const invalidos = unicos.filter((e) => !valido(e));
  const todos = unicos.filter(valido);
  const enviados: string[] = [];
  let erro: string | undefined;
  for (let i = 0; i < todos.length; i += 100) {
    const lote = todos.slice(i, i + 100);
    try {
      const resp = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "Idempotency-Key": `${input.idempotencyKey}-${i / 100}`,
        },
        body: JSON.stringify(lote.map((to) => ({
          from: INVITE_FROM,
          to: [to],
          subject: input.subject,
          html: input.html,
          ...(input.text ? { text: input.text } : {}),
          ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        }))),
      });
      if (!resp.ok) {
        const corpo = await resp.text().catch(() => "");
        if (resp.status === 409 && corpo.includes("invalid_idempotent_request")) { enviados.push(...lote); continue; }
        console.error("[mailer] lote do Resend falhou:", resp.status, corpo);
        erro ??= `${resp.status} ${corpo}`.trim().slice(0, 300);
        continue;
      }
      enviados.push(...lote);
    } catch (e) {
      const msg = (e as Error).message;
      console.error("[mailer] erro no lote:", msg);
      erro ??= msg.slice(0, 300);
    }
  }
  return { enviados, invalidos, error: erro };
}
