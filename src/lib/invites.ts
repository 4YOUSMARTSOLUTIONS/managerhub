/**
 * Envio dos convites .ics das reuniões.
 *
 * Este módulo NÃO tem "use server" de propósito. Enquanto essas funções viviam em
 * meetings.ts, `dispatchSeriesInvite` precisava ser exportada só para meeting-records.ts
 * poder importá-la — e exportar de um arquivo "use server" a publica como ENDPOINT.
 * Ela abre cliente service role, aceita um seriesId qualquer e dispara convite ou
 * CANCELAMENTO aos participantes, sem verificar sessão, empresa ou papel. Qualquer
 * usuário logado que descobrisse o id da action conseguiria chamá-la.
 *
 * Aqui elas são funções internas de servidor: continuam rodando com service role,
 * mas só alcançáveis por quem já passou pela server action que as chama.
 */

import { createServiceClient } from "@/lib/supabase/admin";
import { getPlatformResend } from "@/lib/platform-integrations";
import { buildIcs, type IcsMethod } from "@/lib/ics";
import { sendInvite, ORGANIZER_EMAIL } from "@/lib/mailer";
import { formatDateTime } from "@/lib/format";
import { PERIODICITY } from "@/lib/constants";
import { localDaReuniao, rotuloDaSala } from "@/lib/salas";
import type { Enums } from "@/types/database";

// Data UTC no formato iCalendar (YYYYMMDDTHHMMSSZ), p/ o UNTIL da RRULE.
function toIcsUtc(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

// Mapeia a periodicidade da série para uma RRULE (RFC 5545). null = sem recorrência.
function seriesRrule(periodicity: Enums<"meeting_periodicity">, untilUtc: string): string | null {
  const base: Partial<Record<Enums<"meeting_periodicity">, string>> = {
    diaria: "FREQ=DAILY",
    semanal: "FREQ=WEEKLY",
    quinzenal: "FREQ=WEEKLY;INTERVAL=2",
    mensal: "FREQ=MONTHLY",
    bimestral: "FREQ=MONTHLY;INTERVAL=2",
    trimestral: "FREQ=MONTHLY;INTERVAL=3",
    semestral: "FREQ=MONTHLY;INTERVAL=6",
    anual: "FREQ=YEARLY",
  };
  const rule = base[periodicity];
  return rule ? `${rule};UNTIL=${untilUtc}` : null;
}

// Resultado do envio: enviado, falhou (havia o que enviar mas não saiu), ou
// pulado (nada a enviar: sem chave, sem participante com e-mail, série auto).
export type InviteResult = "sent" | "failed" | "skipped";

/**
 * "Principal · MATRIZ e Vendas · FILIAL (também online)" a partir dos ids. O
 * nome leva a unidade porque Principal, Vendas e Salão de eventos existem nas
 * duas (LUIZ, 01/12/2026).
 */
async function carregarLocais(admin: ReturnType<typeof createServiceClient>, tenantId: string) {
  const [{ data: salas }, { data: unidades }] = await Promise.all([
    admin.from("rooms").select("id, name, unit_id").eq("tenant_id", tenantId),
    admin.from("units").select("id, name").eq("tenant_id", tenantId),
  ]);
  const unidade = new Map((unidades ?? []).map((u) => [u.id, u.name]));
  const varias = unidade.size > 1;
  const nome = new Map((salas ?? []).map((r) => [
    r.id, rotuloDaSala({ name: r.name, unitName: varias && r.unit_id ? unidade.get(r.unit_id) ?? null : null }),
  ]));
  return (ids: string[], online: boolean) =>
    localDaReuniao(ids.map((id) => nome.get(id)).filter((n): n is string => !!n), online);
}

type Perfil = { full_name: string | null; email: string | null } | null;

/**
 * O dono da reunião recebe o convite mesmo fora da lista de participantes
 * (LUIZ, 03/12/2026: a dona da RPS FINANCEIRO não recebia). Entra só no
 * convite, e não na lista nem na presença.
 */
async function perfilDoDono(admin: ReturnType<typeof createServiceClient>, ownerId: string | null): Promise<Perfil> {
  if (!ownerId) return null;
  const { data } = await admin.from("profiles").select("full_name, email").eq("id", ownerId).maybeSingle();
  return data ?? null;
}

/** Quem tem e-mail, uma vez só (o dono pode também estar na lista). */
function semRepetir(pessoas: Perfil[]): { name: string; email: string }[] {
  const vistos = new Set<string>();
  const saida: { name: string; email: string }[] = [];
  for (const p of pessoas) {
    const email = p?.email?.trim();
    if (!email || vistos.has(email.toLowerCase())) continue;
    vistos.add(email.toLowerCase());
    saida.push({ name: p?.full_name ?? email, email });
  }
  return saida;
}

/** Resposta de `reuniao_convite_dados`: a repetição como a agenda está agora. */
type DadosDoConvite = {
  inicio: string;
  fim: string;
  ate: string;
  excluidas: string[];
  excecoes: { slot: string; inicio: string; fim: string; salas: string[] }[];
};

function escapeHtml(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Envia (ou atualiza/cancela) o convite .ics por e-mail aos participantes.
 * Retorna o status para o chamador poder avisar o usuário se o envio falhar.
 * Nunca lança — qualquer erro vira "failed".
 */
export async function dispatchInvite(meetingId: string, method: IcsMethod, opts: { bump: boolean; label: string }): Promise<InviteResult> {
  try {
    const admin = createServiceClient();
    const { data: m } = await admin
      .from("meetings")
      .select("id, tenant_id, title, description, starts_at, ends_at, ics_sequence, organizer_id, series_id, room_ids")
      .eq("id", meetingId)
      .maybeSingle();
    if (!m) return "skipped";

    // reuniões geradas por uma série com auto-reserva têm o convite tratado
    // no nível da série (convite recorrente único) — não envia convite avulso.
    const seriesId = (m as unknown as { series_id: string | null }).series_id;
    if (seriesId) {
      const { data: srs } = await admin.from("meeting_series").select("auto_book").eq("id", seriesId).maybeSingle();
      if (srs?.auto_book) return "skipped";
    }

    // chave do Resend do tenant (server-only); sem chave, não envia
    const { apiKey } = await getPlatformResend();
    if (!apiKey) return "skipped";

    const seq = (m.ics_sequence ?? 0) + (opts.bump ? 1 : 0);

    const { data: org } = m.organizer_id
      ? await admin.from("profiles").select("full_name").eq("id", m.organizer_id).maybeSingle()
      : { data: null };

    const { data: parts } = await admin
      .from("meeting_participants")
      .select("profiles(full_name, email)")
      .eq("meeting_id", meetingId);

    const attendees = (parts ?? [])
      .map((p) => (p as unknown as { profiles: { full_name: string | null; email: string | null } | null }).profiles)
      .filter((pr): pr is { full_name: string | null; email: string } => !!pr?.email)
      .map((pr) => ({ name: pr.full_name ?? pr.email, email: pr.email }));
    if (attendees.length === 0) return "skipped";

    const location = (await carregarLocais(admin, m.tenant_id))(m.room_ids, false) ?? "Online";
    const organizerName = org?.full_name ?? "Manager HUB";

    const ics = buildIcs({
      uid: `${meetingId}@managerhub`,
      sequence: seq,
      method,
      title: m.title,
      description: m.description,
      location,
      start: m.starts_at,
      end: m.ends_at,
      organizerName,
      organizerEmail: ORGANIZER_EMAIL,
      attendees,
    });

    const html =
      `<h2 style="margin:0 0 8px">${escapeHtml(opts.label)}: ${escapeHtml(m.title)}</h2>` +
      `<p style="margin:2px 0"><strong>Quando:</strong> ${formatDateTime(m.starts_at)} — ${formatDateTime(m.ends_at)}</p>` +
      `<p style="margin:2px 0"><strong>Local:</strong> ${escapeHtml(location)}</p>` +
      `<p style="margin:2px 0"><strong>Organizador:</strong> ${escapeHtml(organizerName)}</p>` +
      (m.description ? `<p style="margin:8px 0 0">${escapeHtml(m.description)}</p>` : "") +
      `<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Convite enviado pelo Manager HUB.</p>`;

    const ok = await sendInvite({ apiKey, to: attendees.map((a) => a.email), subject: `${opts.label}: ${m.title}`, html, ics, method });
    // só grava a nova sequência se o envio deu certo (evita drift de SEQUENCE)
    if (ok && opts.bump) {
      await admin.from("meetings").update({ ics_sequence: seq }).eq("id", meetingId);
    }
    return ok ? "sent" : "failed";
  } catch (e) {
    console.error("[meetings] dispatchInvite falhou:", (e as Error).message);
    return "failed";
  }
}

/**
 * Envia (ou cancela) UM convite recorrente (RRULE) para a série inteira.
 * Best-effort: qualquer falha é engolida. Use "REQUEST" quando a série tem
 * auto-reserva ativa, e "CANCEL" quando a auto-reserva é desligada.
 *
 * `apenas` restringe o envio a quem entrou ou saiu da lista: quem saiu já não é
 * participante, então as pessoas vêm direto do perfil.
 */
export async function dispatchSeriesInvite(seriesId: string, method: IcsMethod, apenas?: string[]): Promise<InviteResult> {
  try {
    const admin = createServiceClient();
    const { data: s } = await admin
      .from("meeting_series")
      .select("id, tenant_id, name, objetivo, periodicity, next_date, start_time, duration_min, duration_unit, ics_sequence, owner_user_id, auto_book, is_active, deleted_at, is_online, room_ids")
      .eq("id", seriesId)
      .maybeSingle();
    if (!s || !s.next_date || !s.start_time) return "skipped";
    if (apenas && (apenas.length === 0 || !s.auto_book || !s.is_active || s.deleted_at)) return "skipped";

    // CANCEL só faz sentido se já enviamos algo antes
    if (method === "CANCEL" && (s.ics_sequence ?? 0) === 0) return "skipped";

    const { apiKey } = await getPlatformResend();
    if (!apiKey) return "skipped";

    let pessoas: ({ full_name: string | null; email: string | null } | null)[];
    if (apenas) {
      const { data } = await admin.from("profiles").select("full_name, email").in("id", apenas);
      pessoas = data ?? [];
    } else {
      const { data: parts } = await admin
        .from("meeting_series_participants")
        .select("profiles(full_name, email)")
        .eq("series_id", seriesId);
      pessoas = (parts ?? []).map((p) => (p as unknown as { profiles: { full_name: string | null; email: string | null } | null }).profiles);
      pessoas.push(await perfilDoDono(admin, s.owner_user_id));
    }

    const attendees = semRepetir(pessoas);
    if (attendees.length === 0) return "skipped";

    // A repetição sai da mesma conta da reserva: começa na data prevista (e não
    // no dia útil para onde o feriado a levou) e leva as datas que mudaram.
    // Sem dados (sob demanda), vale a próxima data.
    const dados = method === "CANCEL" ? null
      : ((await admin.rpc("reuniao_convite_dados", { p_series: seriesId })).data as unknown as DadosDoConvite | null);

    // primeira ocorrência (horário de Brasília, offset fixo -03:00)
    const start = new Date(dados?.inicio ?? `${s.next_date}T${s.start_time}-03:00`);
    const durMin = (s.duration_min ?? 60) * (s.duration_unit === "h" ? 60 : 1) || 60;
    const end = new Date(dados?.fim ?? start.getTime() + durMin * 60000);
    // horizonte: diária = 1 mês (evita ~365 ocorrências); demais = 12 meses
    const horizonMonths = s.periodicity === "diaria" ? 1 : 12;
    const until = new Date(dados?.ate ?? start);
    if (!dados) until.setUTCMonth(until.getUTCMonth() + horizonMonths); // UTC-safe

    const rrule = method === "CANCEL" ? null : seriesRrule(s.periodicity, toIcsUtc(until));

    // convite a quem acabou de entrar não muda a reunião dos demais: mantém a versão
    const atual = s.ics_sequence ?? 0;
    const seq = apenas && method === "REQUEST" ? Math.max(atual, 1) : atual + 1;
    const saiuDaLista = !!apenas && method === "CANCEL";

    const { data: org } = s.owner_user_id
      ? await admin.from("profiles").select("full_name").eq("id", s.owner_user_id).maybeSingle()
      : { data: null };

    const localDe = await carregarLocais(admin, s.tenant_id);
    const location = localDe(s.room_ids, s.is_online) ?? "A definir";
    const excecoes = (dados?.excecoes ?? []).map((x) => ({
      slot: x.slot, inicio: x.inicio, fim: x.fim,
      local: localDe(x.salas, s.is_online) ?? "A definir",
    }));
    // o e-mail mostra o dia em que a primeira vai mesmo acontecer
    const primeira = excecoes.find((x) => new Date(x.slot).getTime() === start.getTime())?.inicio ?? start.toISOString();
    const organizerName = org?.full_name ?? "Manager HUB";
    const label = saiuDaLista
      ? "Você não participa mais da reunião"
      : method === "CANCEL" ? "Série de reuniões cancelada" : "Convite de reunião recorrente";
    const cadence = PERIODICITY[s.periodicity] ?? "Recorrente";

    const ics = buildIcs({
      uid: `series-${seriesId}@managerhub`,
      sequence: seq,
      method,
      title: s.name,
      description: s.objetivo,
      location,
      start: start.toISOString(),
      end: end.toISOString(),
      rrule,
      excluidas: dados?.excluidas,
      excecoes,
      organizerName,
      organizerEmail: ORGANIZER_EMAIL,
      attendees,
    });

    const html =
      `<h2 style="margin:0 0 8px">${escapeHtml(label)}: ${escapeHtml(s.name)}</h2>` +
      (method === "CANCEL"
        ? `<p style="margin:2px 0">${saiuDaLista ? "Seu nome saiu da lista de participantes desta reunião recorrente." : "A série de reuniões recorrentes foi cancelada."}</p>`
        : `<p style="margin:2px 0"><strong>Frequência:</strong> ${escapeHtml(cadence)}</p>` +
          `<p style="margin:2px 0"><strong>Primeira ocorrência:</strong> ${formatDateTime(primeira)}</p>` +
          `<p style="margin:2px 0"><strong>Local:</strong> ${escapeHtml(location)}</p>` +
          `<p style="margin:2px 0"><strong>Organizador:</strong> ${escapeHtml(organizerName)}</p>` +
          (s.objetivo ? `<p style="margin:8px 0 0">${escapeHtml(s.objetivo)}</p>` : "")) +
      (saiuDaLista
        ? `<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Aviso enviado pelo Manager HUB.</p>`
        : `<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Convite recorrente enviado pelo Manager HUB. As ocorrências dos próximos ${horizonMonths === 1 ? "30 dias" : "12 meses"} ficam reservadas.</p>`);

    const ok = await sendInvite({ apiKey, to: attendees.map((a) => a.email), subject: `${label}: ${s.name}`, html, ics, method });
    if (ok && seq !== atual) {
      await admin.from("meeting_series").update({ ics_sequence: seq }).eq("id", seriesId);
    }
    return ok ? "sent" : "failed";
  } catch (e) {
    console.error("[meetings] dispatchSeriesInvite falhou:", (e as Error).message);
    return "failed";
  }
}

/**
 * Override de UMA ocorrência de uma série com auto-reserva no convite recorrente
 * do Outlook (VEVENT com RECURRENCE-ID = slot original). Mantém a série sincronizada
 * quando o usuário move/cancela uma ocorrência isolada.
 */
export async function dispatchOccurrenceOverride(meetingId: string, method: IcsMethod): Promise<InviteResult> {
  try {
    const admin = createServiceClient();
    const { data: m } = await admin
      .from("meetings")
      .select("id, tenant_id, title, description, starts_at, ends_at, series_id, series_slot, room_ids")
      .eq("id", meetingId)
      .maybeSingle();
    if (!m || !m.series_id || !m.series_slot) return "skipped";

    const { data: s } = await admin.from("meeting_series").select("auto_book, is_online, ics_sequence, owner_user_id").eq("id", m.series_id).maybeSingle();
    if (!s?.auto_book) return "skipped";

    const { apiKey } = await getPlatformResend();
    if (!apiKey) return "skipped";

    const { data: parts } = await admin.from("meeting_series_participants").select("profiles(full_name, email)").eq("series_id", m.series_id);
    const attendees = semRepetir([
      ...(parts ?? []).map((p) => (p as unknown as { profiles: { full_name: string | null; email: string | null } | null }).profiles),
      await perfilDoDono(admin, s.owner_user_id),
    ]);
    if (attendees.length === 0) return "skipped";

    const { data: org } = s.owner_user_id
      ? await admin.from("profiles").select("full_name").eq("id", s.owner_user_id).maybeSingle()
      : { data: null };
    const location = (await carregarLocais(admin, m.tenant_id))(m.room_ids, s.is_online) ?? "A definir";
    const organizerName = org?.full_name ?? "Manager HUB";
    const seq = (s.ics_sequence ?? 0) + 1;
    const label = method === "CANCEL" ? "Ocorrência cancelada" : "Ocorrência remarcada";

    const ics = buildIcs({
      uid: `series-${m.series_id}@managerhub`,
      sequence: seq,
      method,
      title: m.title,
      description: m.description,
      location,
      start: m.starts_at,
      end: m.ends_at,
      recurrenceId: m.series_slot,
      organizerName,
      organizerEmail: ORGANIZER_EMAIL,
      attendees,
    });

    const html =
      `<h2 style="margin:0 0 8px">${escapeHtml(label)}: ${escapeHtml(m.title)}</h2>` +
      `<p style="margin:2px 0"><strong>Quando:</strong> ${formatDateTime(m.starts_at)} — ${formatDateTime(m.ends_at)}</p>` +
      `<p style="margin:2px 0"><strong>Local:</strong> ${escapeHtml(location)}</p>` +
      `<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Alteração de uma ocorrência da série recorrente (Manager HUB).</p>`;

    const ok = await sendInvite({ apiKey, to: attendees.map((a) => a.email), subject: `${label}: ${m.title}`, html, ics, method });
    if (ok) await admin.from("meeting_series").update({ ics_sequence: seq }).eq("id", m.series_id);
    return ok ? "sent" : "failed";
  } catch (e) {
    console.error("[meetings] dispatchOccurrenceOverride falhou:", (e as Error).message);
    return "failed";
  }
}
