"use server";

import { revalidatePath } from "next/cache";
import { actionContext } from "./context";
import type { ActionState } from "./types";
import type { Enums } from "@/types/database";
import type { FilterOptions } from "@/components/ActionsManager";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { arquivosDoFormulario } from "@/lib/receber-arquivos";
import { recusaDeUpload, TAMANHO_ANEXO, MIMES_ANEXO, MAX_ANEXOS_COMENTARIO } from "@/lib/uploads";
import { createServiceClient } from "@/lib/supabase/admin";

const BUCKET = "action-attachments";

export type ActionPayload = {
  is_sdpo: boolean;
  pilar_id: string;
  secao_id: string;
  bloco_id: string;
  item_id: string;
  meeting_series_id: string;
  occurrence_id: string;
  kpi_id: string;
  tool_id: string;
  requester_id: string;
  /** Problema/diagnóstico que motivou a ação. Do cabeçalho: vale para todas as demandas. */
  problem_statement: string;
  priority: string;
  unit_id: string;
  department_id: string;
  subdepartment_id: string;
  due_date: string;
  cc: string[];
  demandas: { description: string; assignees: string[] }[];
};

export async function createAction(formData: FormData): Promise<ActionState> {
  try {
    const { supabase, tenantId, userId } = await actionContext();
    const raw = String(formData.get("payload") ?? "");
    if (!raw) return { error: "Dados inválidos." };
    const payload = JSON.parse(raw) as ActionPayload;

    const demandas = (payload.demandas ?? []).filter((d) => d.description.trim());
    if (demandas.length === 0) return { error: "Informe ao menos uma demanda." };
    if (!payload.requester_id) return { error: "Informe o solicitante." };
    if (!payload.due_date) return { error: "Informe o prazo da ação." };
    if (payload.is_sdpo && (!payload.pilar_id || !payload.secao_id || !payload.item_id)) {
      return { error: "Para ações do Programa de Excelência, informe Pilar, Seção e Item." };
    }

    const anexos = await lerAnexos(formData, userId);
    const { data: result, error } = await supabase.rpc("create_action", { p_data: { ...payload, demandas } });
    if (error) return { error: error.message };
    const res = (result ?? {}) as { action_id: string; demanda_ids?: string[] };
    const actionId = res.action_id;
    const demandaIds = res.demanda_ids ?? [];

    // o número (gerado pelo banco) vai na confirmação: quem cria sabe que registrou
    const [falhas, { data: criada }] = await Promise.all([
      gravarAnexos(supabase, tenantId, userId, actionId, demandaIds, anexos),
      supabase.from("actions").select("code").eq("id", actionId).maybeSingle(),
    ]);
    const message = criada?.code != null ? `Ação #${criada.code} criada.` : "Ação criada.";

    revalidatePath("/acoes");
    revalidatePath("/dashboard");
    return falhas ? { ok: true, message, warning: avisoDeAnexos(falhas) } : { ok: true, message };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const avisoDeAnexos = (n: number) =>
  `A ação foi salva, mas ${n === 1 ? "1 anexo não foi enviado" : `${n} anexos não foram enviados`}. Confira o tipo e o tamanho do arquivo.`;

type AnexosDaAcao = { gerais: File[]; porDemanda: Map<number, File[]> };

/**
 * Lê os anexos do formulário, antes de gravar a ação: `files` são os gerais e
 * `files_N`, os da demanda N, na ordem em que as demandas foram enviadas.
 */
async function lerAnexos(formData: FormData, userId: string): Promise<AnexosDaAcao> {
  const ler = async (campo: string) =>
    (await arquivosDoFormulario(formData, campo, userId)).filter((f) => f.size > 0);
  const porDemanda = new Map<number, File[]>();
  for (const campo of new Set(formData.keys())) {
    const n = /^files_(\d+)$/.exec(campo)?.[1];
    if (n) porDemanda.set(Number(n), await ler(campo));
  }
  return { gerais: await ler("files"), porDemanda };
}

/**
 * Grava os anexos da ação, na criação e na edição, e devolve quantos ficaram de
 * fora. Os de cada demanda seguem a ordem de `demandaIds`.
 */
async function gravarAnexos(
  supabase: Awaited<ReturnType<typeof actionContext>>["supabase"],
  tenantId: string,
  userId: string,
  actionId: string,
  demandaIds: string[],
  anexos: AnexosDaAcao,
): Promise<number> {
  let falhas = 0;
  const uploadOne = async (file: File, demandaId: string | null) => {
    if (recusaDeUpload(file, TAMANHO_ANEXO, MIMES_ANEXO)) { falhas += 1; return; }
    const safe = file.name.replace(/[^\w.\-]+/g, "_");
    const path = `${tenantId}/${actionId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safe}`;
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) { falhas += 1; return; }
    const { error } = await supabase.from("action_attachments").insert({
      action_id: actionId,
      demanda_id: demandaId,
      tenant_id: tenantId,
      path,
      filename: file.name,
      size: file.size,
      content_type: file.type || null,
      uploaded_by: userId,
    });
    if (error) {
      falhas += 1;
      // sem a linha o arquivo ficaria órfão no bucket, sem ninguém conseguir abrir
      await supabase.storage.from(BUCKET).remove([path]);
    }
  };

  // anexos gerais (para todas as ações)
  for (const file of anexos.gerais) await uploadOne(file, null);

  // anexos por demanda/ação (alinhados à ordem das demandas)
  for (let i = 0; i < demandaIds.length; i++) {
    for (const file of anexos.porDemanda.get(i) ?? []) await uploadOne(file, demandaIds[i]);
  }
  return falhas;
}

// ---------- Importação de ações (owner) ----------
const normTxt = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

const PRIORITY_BY_INPUT: Record<string, Enums<"priority_level">> = {
  baixa: "low", low: "low",
  media: "medium", "média": "medium", medium: "medium", normal: "medium",
  alta: "high", high: "high",
  urgente: "urgent", urgent: "urgent",
};

// rótulos de status aceitos na planilha → enum action_status
const STATUS_BY_INPUT: Record<string, Enums<"action_status">> = {
  aberta: "open", aberto: "open", open: "open", pendente: "open", "a fazer": "open",
  "em andamento": "in_progress", andamento: "in_progress", "em progresso": "in_progress", in_progress: "in_progress", fazendo: "in_progress",
  bloqueada: "blocked", bloqueado: "blocked", blocked: "blocked", impedida: "blocked", impedido: "blocked",
  atrasada: "open", atrasado: "open", // atraso é derivado do prazo; a ação segue aberta
  concluida: "done", concluido: "done", concluída: "done", concluído: "done", done: "done", feita: "done", feito: "done", finalizada: "done", finalizado: "done",
  cancelada: "cancelled", cancelado: "cancelled", cancelled: "cancelled", canceled: "cancelled",
};

// "Aguardando aprovação" (ou "... - Aprovação Pendente"): não é um status armazenável,
// e sim a parte enviada pelo responsável sem aprovação. Detectado à parte na importação.
const isAwaitingApproval = (raw: string) => {
  const s = normTxt(raw ?? "");
  return s.includes("aguardando aprov") || s.includes("aprovacao pendente");
};

export type ActionImportRow = {
  descricao: string;
  responsaveis: string;
  solicitante: string;
  dataCriacao: string; // yyyy-mm-dd (normalizado no cliente) ou ""
  criadaPor: string;
  reuniao: string;
  prazo: string; // yyyy-mm-dd ou ""
  dataConclusao: string; // yyyy-mm-dd ou ""
  status: string;
  prioridade: string;
  unidade: string;
  kpi: string;
  ferramenta: string;
  sdpo: string;
  programa: string;
  pilar: string;
  secao: string;
  bloco: string;
  item: string;
  comentarios: { at: string; author: string; text: string }[]; // já parseados no cliente
};

export type ActionImportResult = {
  created: number;
  skipped: number;
  peopleNotFound: string[];
  refsNotFound: string[];
  failed: string[]; // linhas que falharam na gravação (não abortam o restante)
  error?: string;   // erro fatal (ex.: sem permissão) que interrompe tudo
};

export async function importActions(rows: ActionImportRow[]): Promise<ActionImportResult> {
  const base: ActionImportResult = { created: 0, skipped: 0, peopleNotFound: [], refsNotFound: [], failed: [] };
  try {
    const { supabase, tenantId, userId, role } = await actionContext();
    if (role !== "owner") return { ...base, error: "Apenas o proprietário pode importar ações." };

    const [{ data: mems }, { data: units }, { data: kpis }, { data: tools }, { data: pilares }, { data: secoesData }, { data: blocos }, { data: itens }, { data: series }, { data: programas }] = await Promise.all([
      // hint obrigatório: memberships tem 2 FKs para profiles (user_id e manager_id).
      // Sem ele o embed é ambíguo, a consulta falha e nenhum nome é resolvido.
      // fetchAll: a empresa passa de 1000 vínculos e o resto sumia calado.
      fetchAll(() => supabase.from("memberships").select("user_id, profiles!memberships_user_id_fkey(full_name)").eq("tenant_id", tenantId).order("id")),
      supabase.from("units").select("id, name").eq("tenant_id", tenantId),
      supabase.from("action_kpis").select("id, name").eq("tenant_id", tenantId),
      supabase.from("action_tools").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_pilares").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_secoes").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_blocos").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_itens").select("id, name").eq("tenant_id", tenantId),
      supabase.from("meeting_series").select("id, name").eq("tenant_id", tenantId).is("deleted_at", null),
      supabase.from("sdpo_programas").select("id, name").eq("tenant_id", tenantId),
    ]);

    const userByName = new Map<string, string>();
    for (const m of mems ?? []) {
      const nm = (m.profiles as unknown as { full_name: string | null } | null)?.full_name;
      if (nm) userByName.set(normTxt(nm), m.user_id as string);
    }
    const idByName = (list: { id: string; name: string }[] | null) => {
      const map = new Map<string, string>();
      for (const x of list ?? []) map.set(normTxt(x.name), x.id);
      return map;
    };
    const unitMap = idByName(units), kpiMap = idByName(kpis), toolMap = idByName(tools);
    const pilarMap = idByName(pilares), secaoMap = idByName(secoesData), blocoMap = idByName(blocos), itemMap = idByName(itens);
    const seriesMap = idByName(series), programaMap = idByName(programas);
    // due_date é coluna DATE: só o dia puro
    const isoDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test((s ?? "").trim()) ? s.trim() : "");
    // created_at/completed_at são timestamp: aceita o instante ISO montado no cliente
    // (dia puro aqui faria o banco assumir meia-noite UTC = dia anterior no Brasil)
    const isoInstant = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test((s ?? "").trim()) ? s.trim() : "");

    const peopleNotFound = new Set<string>();
    const refsNotFound = new Set<string>();
    const resolvePerson = (raw: string) => {
      const key = normTxt(raw);
      if (!key) return null;
      const id = userByName.get(key);
      if (!id) peopleNotFound.add(raw.trim());
      return id ?? null;
    };
    const resolveRef = (raw: string, map: Map<string, string>, label: string) => {
      const key = normTxt(raw);
      if (!key) return "";
      const id = map.get(key);
      if (!id) refsNotFound.add(`${label}: ${raw.trim()}`);
      return id ?? "";
    };
    // Unidade: vazio, "Todas" ou "Todas as unidades" = sem unidade específica (todas), sem alerta.
    const resolveUnit = (raw: string) => {
      const key = normTxt(raw);
      if (!key || key === "todas" || key === "todas as unidades") return "";
      const id = unitMap.get(key);
      if (!id) refsNotFound.add(`Unidade: ${(raw ?? "").trim()}`);
      return id ?? "";
    };

    for (const r of rows) {
      const descricao = (r.descricao ?? "").trim();
      if (!descricao) { base.skipped += 1; continue; }

      // Migração: vincula quem existe; o que não casar é preservado como texto (legacy_*).
      const legacyOf = (raw: string, id: string) => (raw?.trim() && !id ? raw.trim() : "");

      // responsáveis: vincula os que existem; guarda os demais como texto
      const respNames = (r.responsaveis ?? "").split(/[;,\n]/).map((x) => x.trim()).filter(Boolean);
      const assignees: string[] = [];
      const unresolvedResp: string[] = [];
      for (const nm of respNames) {
        const id = resolvePerson(nm);
        if (id) assignees.push(id); else unresolvedResp.push(nm);
      }
      const legacy_assignees = unresolvedResp.join(", ");

      // solicitante: sem fallback para o owner; se não casar, fica só o texto original
      const solTxt = (r.solicitante ?? "").trim();
      const requester_id = solTxt ? (resolvePerson(r.solicitante) ?? "") : "";
      const legacy_requester = solTxt && !requester_id ? solTxt : "";

      // criada por: created_by é obrigatório (fica o owner quando não casa), mas preserva o texto
      const criadaTxt = (r.criadaPor ?? "").trim();
      const criadaResolved = criadaTxt ? resolvePerson(r.criadaPor) : null;
      const createdBy = criadaResolved ?? userId;
      const legacy_created_by = criadaTxt && !criadaResolved ? criadaTxt : "";

      const programa_id = resolveRef(r.programa, programaMap, "Programa");
      const pilar_id = resolveRef(r.pilar, pilarMap, "Pilar");
      const secao_id = resolveRef(r.secao, secaoMap, "Seção");
      const bloco_id = resolveRef(r.bloco, blocoMap, "Bloco");
      const item_id = resolveRef(r.item, itemMap, "Item");
      // SDPO: usa a coluna quando preenchida; se vazia, deduz da classificação completa
      const sdpoTxt = normTxt(r.sdpo ?? "");
      const is_sdpo = sdpoTxt
        ? ["sim", "s", "true", "1", "sdpo"].includes(sdpoTxt)
        : !!(pilar_id && secao_id && item_id);
      const meeting_series_id = resolveRef(r.reuniao, seriesMap, "Reunião");
      const kpi_id = resolveRef(r.kpi, kpiMap, "KPI");
      const tool_id = resolveRef(r.ferramenta, toolMap, "Ferramenta");
      const unit_id = resolveUnit(r.unidade);
      const unitTxt = (r.unidade ?? "").trim();
      const legacy_unit = unitTxt && !unit_id && !["todas", "todas as unidades"].includes(normTxt(unitTxt)) ? unitTxt : "";

      const awaiting = isAwaitingApproval(r.status ?? "");
      const status = awaiting
        ? "in_progress"
        : (STATUS_BY_INPUT[normTxt(r.status ?? "")] ?? (isoInstant(r.dataConclusao) ? "done" : "open"));

      const p_data = {
        is_sdpo,
        programa_id,
        pilar_id, secao_id, bloco_id, item_id,
        meeting_series_id,
        kpi_id,
        tool_id,
        unit_id,
        requester_id,
        created_by: createdBy,
        created_at: isoInstant(r.dataCriacao),
        completed_at: isoInstant(r.dataConclusao),
        status,
        awaiting_approval: awaiting,
        due_date: isoDate(r.prazo),
        priority: PRIORITY_BY_INPUT[normTxt(r.prioridade ?? "")] ?? "medium",
        cc: [] as string[],
        description: descricao,
        legacy_programa: legacyOf(r.programa, programa_id),
        legacy_pilar: legacyOf(r.pilar, pilar_id),
        legacy_secao: legacyOf(r.secao, secao_id),
        legacy_bloco: legacyOf(r.bloco, bloco_id),
        legacy_item: legacyOf(r.item, item_id),
        legacy_requester,
        legacy_created_by,
        legacy_meeting: legacyOf(r.reuniao, meeting_series_id),
        legacy_unit,
        legacy_kpi: legacyOf(r.kpi, kpi_id),
        legacy_tool: legacyOf(r.ferramenta, tool_id),
        legacy_assignees,
        assignees,
      };

      const { data: result, error } = await supabase.rpc("import_action", { p_data });
      if (error) { base.failed.push(`${descricao.slice(0, 60)}: ${error.message}`); continue; }
      base.created += 1;

      // comentários (histórico do sistema antigo): sem notificar, preservando data/autor
      const demandaId = ((result ?? {}) as { demanda_ids?: string[] }).demanda_ids?.[0];
      if (demandaId) {
        for (const c of r.comentarios ?? []) {
          const text = (c.text ?? "").trim();
          if (!text) continue;
          const actorId = c.author?.trim() ? resolvePerson(c.author) : null;
          await supabase.rpc("add_demanda_comment_import", {
            p_demanda: demandaId,
            p_body: text,
            p_actor: actorId,
            p_at: /^\d{4}-\d{2}-\d{2}/.test((c.at ?? "").trim()) ? c.at.trim() : null,
            p_author_label: c.author?.trim() || null,
          });
        }
      }
    }

    revalidatePath("/acoes");
    revalidatePath("/dashboard");
    return { ...base, peopleNotFound: [...peopleNotFound], refsNotFound: [...refsNotFound] };
  } catch (e) {
    return { ...base, error: (e as Error).message };
  }
}

// ---------- Tratamento da demanda/ação ----------
function rv() {
  revalidatePath("/acoes");
  revalidatePath("/dashboard");
}

export async function demandaSetStatus(demandaId: string, status: Enums<"action_status">): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_set_status", { p_demanda: demandaId, p_status: status });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

/**
 * Comenta a demanda, com imagens e documentos junto (LUIZ, 03/12/2026).
 *
 * `formData`: `demanda`, `body` e os arquivos em `files` (pela tela, com
 * `juntarArquivos`). Os arquivos sobem para a pasta da ação no bucket dos
 * anexos e `demanda_comentar` grava o comentário e os anexos de uma vez,
 * conferindo de novo quem vê a ação e cada caminho.
 *
 * O upload vai pelo service role: a policy do bucket só deixa gravar quem gere
 * a ação, e quem comenta costuma ser o responsável. Por isso a ação é
 * conferida ANTES, pela RLS, e o arquivo que sobe e não vira comentário é
 * apagado na hora.
 */
export async function demandaComment(formData: FormData): Promise<ActionState> {
  try {
    const { supabase, tenantId, userId } = await actionContext();
    const demandaId = String(formData.get("demanda") ?? "");
    const body = String(formData.get("body") ?? "").trim();
    if (!demandaId) return { error: "Ação inválida." };
    if (!body) return { error: "Escreva um comentário." };

    // antes de gravar qualquer coisa: o arquivo sai do bucket temporário ao ser lido
    const arquivos = (await arquivosDoFormulario(formData, "files", userId)).filter((f) => f.size > 0);
    if (arquivos.length > MAX_ANEXOS_COMENTARIO) {
      return { error: `No máximo ${MAX_ANEXOS_COMENTARIO} arquivos por comentário.` };
    }
    for (const f of arquivos) {
      const recusa = recusaDeUpload(f, TAMANHO_ANEXO, MIMES_ANEXO);
      if (recusa) return { error: recusa };
    }

    const subidos: { path: string; filename: string; size: number; contentType: string | null }[] = [];
    if (arquivos.length > 0) {
      // a ação desta demanda, só se a pessoa a vê (a RLS de `actions` é a mesma regra)
      const { data: dem } = await supabase.from("action_demandas").select("action_id").eq("id", demandaId).maybeSingle();
      const { data: acao } = dem
        ? await supabase.from("actions").select("id").eq("id", dem.action_id).eq("tenant_id", tenantId).maybeSingle()
        : { data: null };
      if (!acao) return { error: "Ação não encontrada." };

      const bucket = createServiceClient().storage.from(BUCKET);
      for (const f of arquivos) {
        const safe = f.name.replace(/[^\w.\-]+/g, "_");
        const path = `${tenantId}/${acao.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safe}`;
        const up = await bucket.upload(path, f, { contentType: f.type || undefined, upsert: false });
        if (up.error) {
          if (subidos.length) await bucket.remove(subidos.map((s) => s.path));
          return { error: `Não foi possível enviar "${f.name}". Confira o arquivo e tente de novo.` };
        }
        subidos.push({ path, filename: f.name, size: f.size, contentType: f.type || null });
      }
    }

    const { error } = await supabase.rpc("demanda_comentar", { p_demanda: demandaId, p_body: body, p_anexos: subidos });
    if (error) {
      if (subidos.length) await createServiceClient().storage.from(BUCKET).remove(subidos.map((s) => s.path));
      return { error: error.message };
    }
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function demandaRequest(
  demandaId: string,
  type: "prazo" | "conclusao" | "reatribuicao",
  newDue: string,
  note: string,
  /** só em `reatribuicao`: para quem o responsável pede que passe */
  assignees: string[] = [],
): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_request", { p_demanda: demandaId, p_type: type, p_new_due: newDue || null, p_note: note, p_assignees: assignees });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function demandaDecide(requestId: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_decide", { p_request: requestId, p_approve: approve, p_note: note });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function demandaReopen(demandaId: string, note: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_reopen", { p_demanda: demandaId, p_note: note });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function demandaCancel(demandaId: string, note: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_cancel", { p_demanda: demandaId, p_note: note });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function demandaReassign(demandaId: string, userIds: string[], note: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_reassign", { p_demanda: demandaId, p_users: userIds, p_note: note });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

// `demandaSetProblem` foi removida: o Problema/Diagnóstico passou a ser escrito
// só no cadastro da ação, e no tratamento ele é leitura. Server action exportada
// é endpoint público, então deixar uma sem chamador seria superfície à toa. A
// função `demanda_set_problem` continua no banco, com a guarda dela, esperando
// uma migração que a derrube.

/** Responsável marca "concluí minha parte" (auto-aprova se for o solicitante). */
export async function demandaAssigneeSubmit(demandaId: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_assignee_submit", { p_demanda: demandaId });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

/** Solicitante aprova/reprova a parte de um responsável. */
export async function demandaAssigneeDecide(demandaId: string, userId: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_assignee_decide", { p_demanda: demandaId, p_user: userId, p_approve: approve, p_note: note });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

/** Reabre a parte de um responsável específico. */
export async function demandaAssigneeReopen(demandaId: string, userId: string, note: string): Promise<ActionState> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("demanda_assignee_reopen", { p_demanda: demandaId, p_user: userId, p_note: note });
    if (error) return { error: error.message };
    rv();
    return { ok: true };
  } catch (e) { return { error: (e as Error).message }; }
}

/** anexo de um comentário; `miniatura` só nas imagens que o navegador mostra (endereço de 10 min) */
export type AnexoDoComentario = { id: string; filename: string; path: string; miniatura: string | null };
export type TimelineEvent = { id: string; type: string; actorId: string | null; actorName: string | null; body: string | null; meta: Record<string, unknown>; createdAt: string; anexos: AnexoDoComentario[] };
export type PendingReq = { id: string; type: string; newDueDate: string | null; note: string | null; requestedByName: string | null; createdAt: string; /** na reatribuição, para quem se pede que passe */ paraQuem: string[] };

export async function getDemandaTimeline(demandaId: string): Promise<{
  events: TimelineEvent[]; requests: PendingReq[]; status: Enums<"action_status">; dueDate: string | null;
  /** a parte de cada responsável, lida de novo: aprovar ou reprovar uma parte muda isto (LUIZ, 07/12/2026) */
  assigneeStates: { id: string; name: string; doneRequestedAt: string | null; completedAt: string | null }[];
  /** quem cadastrou a ação não está mais na empresa: a reatribuição passa a ser do solicitante (14/12/2026) */
  criadorSaiu: boolean;
}> {
  const { supabase, tenantId } = await actionContext();
  const [{ data: events }, { data: reqs }, { data: profs }, { data: dem }, { data: anexos }, { data: partes }] = await Promise.all([
    supabase.from("demanda_events").select("id, type, actor_id, body, meta, created_at").eq("demanda_id", demandaId).order("created_at", { ascending: true }),
    supabase.from("demanda_requests").select("id, type, new_due_date, note, requested_by, created_at, new_assignees").eq("demanda_id", demandaId).eq("status", "pending"),
    // fetchAll: a empresa passa de 1000 vínculos e o autor que ficasse de fora
    // aparecia sem nome na linha do tempo
    fetchAll(() => supabase.from("memberships").select("user_id, is_active, profiles!memberships_user_id_fkey(full_name)").eq("tenant_id", tenantId).order("id")),
    supabase.from("action_demandas").select("status, due_date, actions(created_by)").eq("id", demandaId).single(),
    // os arquivos que vieram com os comentários (a RLS segue a visibilidade da ação)
    supabase.from("action_attachments").select("id, event_id, filename, path, content_type")
      .eq("demanda_id", demandaId).not("event_id", "is", null).order("created_at", { ascending: true }),
    supabase.from("action_demanda_assignees").select("user_id, done_requested_at, completed_at").eq("demanda_id", demandaId),
  ]);
  // miniatura das imagens que o navegador desenha (HEIC só o Safari): um
  // endereço assinado para cada, de uma vez
  const ehImagem = (t: string | null) => !!t && /^image\/(jpeg|png|webp|gif)$/.test(t);
  const imagens = (anexos ?? []).filter((a) => ehImagem(a.content_type)).map((a) => a.path);
  const assinadas = imagens.length
    ? (await supabase.storage.from(BUCKET).createSignedUrls(imagens, 60 * 10)).data ?? []
    : [];
  const miniaturaDe = new Map(assinadas.filter((s) => s.signedUrl && s.path).map((s) => [s.path!, s.signedUrl]));
  const anexosDe = new Map<string, AnexoDoComentario[]>();
  for (const a of anexos ?? []) {
    if (!a.event_id) continue;
    const lista = anexosDe.get(a.event_id) ?? [];
    lista.push({ id: a.id, filename: a.filename, path: a.path, miniatura: miniaturaDe.get(a.path) ?? null });
    anexosDe.set(a.event_id, lista);
  }
  const nameById = new Map((profs ?? []).map((m) => [m.user_id, (m.profiles as { full_name: string | null } | null)?.full_name ?? "—"]));
  const criador = (dem?.actions as unknown as { created_by: string | null } | null)?.created_by ?? null;
  return {
    // migração: quando o autor não é usuário desta empresa, cai no rótulo guardado
    // em meta.author_label (nome como veio do sistema antigo)
    events: (events ?? []).map((e) => {
      const meta = (e.meta as Record<string, unknown>) ?? {};
      const label = typeof meta.author_label === "string" ? meta.author_label : null;
      return {
        id: e.id, type: e.type, actorId: e.actor_id,
        actorName: (e.actor_id ? nameById.get(e.actor_id) ?? null : null) ?? label,
        body: e.body, meta, createdAt: e.created_at, anexos: anexosDe.get(e.id) ?? [],
      };
    }),
    requests: (reqs ?? []).map((r) => ({ id: r.id, type: r.type, newDueDate: r.new_due_date, note: r.note, requestedByName: r.requested_by ? nameById.get(r.requested_by) ?? null : null, createdAt: r.created_at, paraQuem: (r.new_assignees ?? []).map((u) => nameById.get(u) ?? "—") })),
    status: (dem?.status ?? "open") as Enums<"action_status">,
    dueDate: dem?.due_date ?? null,
    criadorSaiu: !!criador && !(profs ?? []).some((m) => m.user_id === criador && m.is_active),
    // na ordem da lista (acoes_da_pagina): pelo nome
    assigneeStates: (partes ?? [])
      .map((x) => ({ id: x.user_id, name: nameById.get(x.user_id) ?? "—", doneRequestedAt: x.done_requested_at, completedAt: x.completed_at }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id)),
  };
}

/**
 * Edita uma ação já criada. Quem gere (criador/owner/admin) e só enquanto ela
 * não estiver concluída: as duas regras vivem na RPC, aqui é só o transporte.
 * A data de criação não viaja no payload, e um trigger a protege no banco.
 */
export async function updateAction(actionId: string, formData: FormData): Promise<ActionState> {
  try {
    const { supabase, tenantId, userId } = await actionContext();
    if (!actionId) return { error: "Ação inválida." };
    // aba aberta antes da publicação ainda manda o formato antigo
    if (!(formData instanceof FormData)) return { error: "O sistema foi atualizado. Recarregue a página e salve de novo." };
    const raw = String(formData.get("payload") ?? "");
    if (!raw) return { error: "Dados inválidos." };
    const anexos = await lerAnexos(formData, userId);
    const { data, error } = await supabase.rpc("update_action", { p_id: actionId, p_data: JSON.parse(raw) as never });
    if (error) return { error: error.message };

    const demandaIds = ((data ?? {}) as { demanda_ids?: string[] }).demanda_ids ?? [];
    // o número vai na confirmação, como na criação
    const [falhas, { data: salva }] = await Promise.all([
      gravarAnexos(supabase, tenantId, userId, actionId, demandaIds, anexos),
      supabase.from("actions").select("code").eq("id", actionId).maybeSingle(),
    ]);
    const message = salva?.code != null ? `Ação #${salva.code} atualizada.` : "Ação atualizada.";

    revalidatePath("/acoes");
    revalidatePath("/dashboard");
    return falhas ? { ok: true, message, warning: avisoDeAnexos(falhas) } : { ok: true, message };
  } catch (e) { return { error: (e as Error).message }; }
}

/**
 * Opções dos filtros da tela de Ações, sob demanda: só quem abre o painel paga
 * por elas, e uma vez por visita, em vez de a cada clique em filtro.
 */
export async function getActionFilterOptions(): Promise<FilterOptions> {
  const { supabase, tenantId } = await actionContext();
  const [{ data: opcoes }, { data: deps }, { data: subs }] = await Promise.all([
    supabase.rpc("action_filter_options"),
    supabase.from("departments").select("id, name").eq("tenant_id", tenantId).eq("active", true).order("name"),
    supabase.from("subdepartments").select("id, name, department_id").eq("tenant_id", tenantId).eq("active", true).order("name"),
  ]);
  return {
    // as listas em uso saem da RPC (só o que existe nas ações); setor e subsetor
    // saem do CADASTRO, senão o filtro nasceria vazio: quase nenhuma ação tem setor
    ...((opcoes ?? { programas: [], pilares: [], blocos: [], itens: [], kpis: [], tools: [], meetings: [], requesters: [], assignees: [] }) as Omit<FilterOptions, "departments" | "subdepartments">),
    departments: (deps ?? []).map((d) => ({ id: d.id, nome: d.name })),
    subdepartments: (subs ?? []).map((x) => ({ id: x.id, nome: x.name, deptId: x.department_id })),
  };
}

/**
 * Carrega uma ação no formato que o formulário entende, para editá-la.
 *
 * Sob demanda, e não junto da lista: a tela de Ações traz centenas de linhas e
 * os IDS de classificação (pilar, item, KPI, ferramenta, reunião) só interessam
 * a quem clicou em Editar. Mesmo raciocínio de `getActionFormOptions`.
 */
export async function getActionForEdit(actionId: string): Promise<
  | { ok: true; payload: Record<string, unknown> }
  | { ok?: false; error: string }
> {
  try {
    const { supabase } = await actionContext();
    const [{ data: a }, { data: dems }, { data: ccs }] = await Promise.all([
      supabase.from("actions").select("*").eq("id", actionId).maybeSingle(),
      supabase.from("action_demandas").select("id, description").eq("action_id", actionId).order("created_at"),
      supabase.from("action_cc").select("user_id").eq("action_id", actionId),
    ]);
    if (!a) return { error: "Ação não encontrada." };
    const demIds = (dems ?? []).map((d) => d.id);
    const { data: asg } = demIds.length
      ? await supabase.from("action_demanda_assignees").select("demanda_id, user_id").in("demanda_id", demIds)
      : { data: [] as { demanda_id: string; user_id: string }[] };
    const porDemanda = new Map<string, string[]>();
    for (const r of asg ?? []) {
      const arr = porDemanda.get(r.demanda_id) ?? [];
      arr.push(r.user_id);
      porDemanda.set(r.demanda_id, arr);
    }
    return {
      ok: true,
      payload: {
        is_sdpo: a.is_sdpo,
        pilar_id: a.pilar_id ?? "", secao_id: a.secao_id ?? "", bloco_id: a.bloco_id ?? "", item_id: a.item_id ?? "",
        meeting_series_id: a.meeting_series_id ?? "", occurrence_id: a.occurrence_id ?? "",
        kpi_id: a.kpi_id ?? "", tool_id: a.tool_id ?? "", unit_id: a.unit_id ?? "",
        department_id: a.department_id ?? "", subdepartment_id: a.subdepartment_id ?? "",
        requester_id: a.requester_id ?? "", problem_statement: a.problem_statement ?? "",
        due_date: a.due_date ?? "", priority: a.priority,
        cc: (ccs ?? []).map((c) => c.user_id),
        demandas: (dems ?? []).map((d) => ({ id: d.id, description: d.description, assignees: porDemanda.get(d.id) ?? [] })),
      },
    };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function deleteAction(formData: FormData): Promise<ActionState> {
  // O super admin já chega aqui como "owner" (actionContext).
  const { supabase, tenantId, role } = await actionContext();
  if (role !== "owner") return { error: "Apenas o proprietário pode excluir ações." };
  const id = String(formData.get("id"));

  // Os caminhos são lidos antes porque o delete da ação leva as linhas de anexo (cascade).
  const { data: atts, error: attsErr } = await supabase
    .from("action_attachments").select("path").eq("action_id", id).eq("tenant_id", tenantId);
  if (attsErr) return { error: attsErr.message };

  // Sem o .select(), a RLS barra o delete com 0 linhas e nenhum erro.
  const { data: apagadas, error } = await supabase
    .from("actions").delete().eq("id", id).eq("tenant_id", tenantId).select("id");
  if (error) return { error: error.message };
  if (!apagadas?.length) return { error: "Ação não encontrada ou sem permissão para excluir." };

  // Arquivo só sai com a ação já apagada. `path` é texto que quem vê a ação consegue
  // gravar, então só vale o que está na pasta desta ação.
  const pasta = `${tenantId}/${id}/`;
  const paths = (atts ?? []).map((a) => a.path).filter((p) => p.startsWith(pasta));
  if (paths.length) {
    const { error: rmErr } = await supabase.storage.from(BUCKET).remove(paths);
    if (rmErr) console.error("[actions] falha ao remover anexos do storage:", rmErr.message);
  }
  revalidatePath("/acoes");
  revalidatePath("/dashboard");
  return { ok: true };
}

// URL assinada para download de anexo. `path` vem do navegador: só assina o que for
// anexo registrado de uma ação que a pessoa vê (a RLS da tabela segue can_view_action).
export async function getAttachmentUrl(path: string): Promise<string | null> {
  const { supabase, tenantId } = await actionContext();
  const [pastaEmpresa, actionId] = String(path).split("/");
  if (pastaEmpresa !== tenantId || !actionId) return null;

  const { data: anexo } = await supabase
    .from("action_attachments").select("id")
    .eq("action_id", actionId).eq("tenant_id", tenantId).eq("path", path)
    .limit(1).maybeSingle();
  if (!anexo) return null;

  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 10);
  return data?.signedUrl ?? null;
}

// ---------- Exportação (.xlsx) ----------
/** Colunas iguais às do modelo de importação, para o arquivo poder ser reimportado. */
// "ID" e não "ID da ação": a importação acha as colunas por trecho do nome, e
// "ID da ação" contém "acao", seria lido como a descrição se a planilha voltar.
const EXPORT_HEADERS = [
  "ID", "Ação", "Responsáveis", "Solicitante", "Criada por", "Data de criação", "Reunião", "Prazo",
  "Data de conclusão", "Status", "Prioridade", "Unidade", "Setor", "Subsetor", "KPI", "Ferramenta", "SDPO", "Programa",
  "Pilar", "Seção", "Bloco", "Item", "Comentários",
];

const STATUS_LABEL: Record<string, string> = {
  open: "Aberta", in_progress: "Em andamento", blocked: "Bloqueada", done: "Concluída", cancelled: "Cancelada",
};
const PRIORITY_LABEL: Record<string, string> = { low: "Baixa", medium: "Média", high: "Alta", urgent: "Urgente" };

const brDate = (s: string | null) => (s && s.length >= 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");

/** Divide os ids em blocos, para o .in() não estourar o tamanho da requisição. */
async function inChunks<T>(ids: string[], size: number, run: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += size) out.push(...(await run(ids.slice(i, i + size))));
  return out;
}

export type ActionExportResult = { file?: string; filename?: string; count?: number; error?: string };

/**
 * Exporta TODAS as ações que casam com os filtros (não apenas a página exibida).
 * O .xlsx é montado no servidor e devolvido em base64: o arquivo pronto pesa uma
 * fração do que pesariam as mesmas linhas trafegando como JSON.
 */
export async function exportActions(
  filters: Record<string, string | string[]>,
  units: string[] | null,
): Promise<ActionExportResult> {
  try {
    const { supabase, tenantId, role } = await actionContext();
    if (role !== "owner") return { error: "Apenas o proprietário pode exportar ações." };

    const { data: search, error: searchError } = await supabase.rpc("search_action_ids", {
      p_filters: { ...filters, units },
      p_limit: 100000,
      p_offset: 0,
    });
    if (searchError) return { error: `Falha ao buscar as ações: ${searchError.message}` };
    const ids = ((search ?? { ids: [] }) as { ids: string[] }).ids ?? [];
    if (ids.length === 0) return { error: "Nenhuma ação encontrada com os filtros aplicados." };

    const [
      { data: programas }, { data: pilares }, { data: secoes }, { data: blocos }, { data: itens },
      { data: kpis }, { data: tools }, { data: unitsData }, { data: depsX }, { data: subsX }, { data: series }, { data: mems },
    ] = await Promise.all([
      supabase.from("sdpo_programas").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_pilares").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_secoes").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_blocos").select("id, name").eq("tenant_id", tenantId),
      supabase.from("sdpo_itens").select("id, name").eq("tenant_id", tenantId),
      supabase.from("action_kpis").select("id, name").eq("tenant_id", tenantId),
      supabase.from("action_tools").select("id, name").eq("tenant_id", tenantId),
      supabase.from("units").select("id, name").eq("tenant_id", tenantId),
      supabase.from("departments").select("id, name").eq("tenant_id", tenantId),
      supabase.from("subdepartments").select("id, name").eq("tenant_id", tenantId),
      supabase.from("meeting_series").select("id, name").eq("tenant_id", tenantId),
      // fetchAll: a empresa passa de 1000 vínculos e o resto sairia sem nome
      fetchAll(() => supabase.from("memberships").select("user_id, profiles!memberships_user_id_fkey(full_name)").eq("tenant_id", tenantId).order("id")),
    ]);
    const nameMap = (list: { id: string; name: string }[] | null) => new Map((list ?? []).map((x) => [x.id, x.name]));
    const mProg = nameMap(programas), mPilar = nameMap(pilares), mSecao = nameMap(secoes);
    const mBloco = nameMap(blocos), mItem = nameMap(itens), mKpi = nameMap(kpis);
    const mTool = nameMap(tools), mUnit = nameMap(unitsData), mSeries = nameMap(series);
    const mDep = nameMap(depsX), mSub = nameMap(subsX);
    const mUser = new Map<string, string>();
    for (const m of mems ?? []) {
      const nm = (m.profiles as unknown as { full_name: string | null } | null)?.full_name;
      if (nm) mUser.set(m.user_id as string, nm);
    }

    const actions = await inChunks(ids, 300, async (c) =>
      (await supabase.from("actions").select("*").in("id", c)).data ?? []);
    const demandas = await inChunks(ids, 300, async (c) =>
      (await supabase.from("action_demandas")
        .select("id, action_id, description, status, due_date, completed_at, legacy_assignees")
        .in("action_id", c)).data ?? []);

    const demandaIds = demandas.map((d) => d.id);
    const assignees = await inChunks(demandaIds, 300, async (c) =>
      (await supabase.from("action_demanda_assignees")
        .select("demanda_id, user_id, done_requested_at, completed_at").in("demanda_id", c)).data ?? []);
    const comments = await inChunks(demandaIds, 300, async (c) =>
      (await supabase.from("demanda_events")
        .select("demanda_id, actor_id, body, meta, created_at")
        .eq("type", "comment").in("demanda_id", c).order("created_at")).data ?? []);

    const respByDemanda = new Map<string, string[]>();
    const awaitingByDemanda = new Set<string>();
    for (const s of assignees) {
      const nm = mUser.get(s.user_id);
      if (nm) {
        const arr = respByDemanda.get(s.demanda_id) ?? [];
        arr.push(nm);
        respByDemanda.set(s.demanda_id, arr);
      }
      if (s.done_requested_at && !s.completed_at) awaitingByDemanda.add(s.demanda_id);
    }
    // comentários no formato do modelo: "data | autor | texto", um por linha
    const commentsByDemanda = new Map<string, string[]>();
    for (const c of comments) {
      const author = (c.meta as { author_label?: string } | null)?.author_label
        ?? (c.actor_id ? mUser.get(c.actor_id) ?? "" : "");
      const line = [brDate(c.created_at), author, (c.body ?? "").replace(/\r?\n/g, " ")].join(" | ");
      const arr = commentsByDemanda.get(c.demanda_id) ?? [];
      arr.push(line);
      commentsByDemanda.set(c.demanda_id, arr);
    }

    const actionById = new Map(actions.map((a) => [a.id, a]));
    const order = new Map(ids.map((id, i) => [id, i]));
    demandas.sort((x, y) => (order.get(x.action_id) ?? 0) - (order.get(y.action_id) ?? 0));

    const nm = (id: string | null, m: Map<string, string>, legacy: string | null) =>
      (id ? m.get(id) ?? null : null) ?? legacy ?? "";

    const rows = demandas.map((d) => {
      const a = actionById.get(d.action_id);
      if (!a) return null;
      const legacyResp = (d.legacy_assignees ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const resp = [...(respByDemanda.get(d.id) ?? []), ...legacyResp];
      const status = awaitingByDemanda.has(d.id) ? "Aguardando aprovação" : (STATUS_LABEL[d.status] ?? d.status);
      return [
        a.code ?? "",
        d.description,
        resp.join("; "),
        nm(a.requester_id, mUser, a.legacy_requester),
        nm(a.created_by, mUser, a.legacy_created_by),
        brDate(a.created_at),
        nm(a.meeting_series_id, mSeries, a.legacy_meeting),
        brDate(d.due_date),
        brDate(d.completed_at),
        status,
        PRIORITY_LABEL[a.priority] ?? a.priority,
        nm(a.unit_id, mUnit, a.legacy_unit) || "Todas as unidades",
        a.department_id ? mDep.get(a.department_id) ?? "" : "",
        a.subdepartment_id ? mSub.get(a.subdepartment_id) ?? "" : "",
        nm(a.kpi_id, mKpi, a.legacy_kpi),
        nm(a.tool_id, mTool, a.legacy_tool),
        a.is_sdpo ? "Sim" : "Não",
        nm(a.programa_id, mProg, a.legacy_programa),
        nm(a.pilar_id, mPilar, a.legacy_pilar),
        nm(a.secao_id, mSecao, a.legacy_secao),
        nm(a.bloco_id, mBloco, a.legacy_bloco),
        nm(a.item_id, mItem, a.legacy_item),
        (commentsByDemanda.get(d.id) ?? []).join("\n"),
      ];
    }).filter((r): r is (string | number)[] => r !== null);

    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([EXPORT_HEADERS, ...rows]);
    ws["!cols"] = [8, 40, 26, 20, 20, 15, 28, 12, 16, 20, 12, 16, 18, 18, 16, 14, 8, 12, 16, 16, 16, 16, 40].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ações");
    const file = XLSX.write(wb, { type: "base64", bookType: "xlsx" }) as string;
    return { file, filename: "acoes.xlsx", count: rows.length };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Catálogos que só o formulário de "Nova ação" (e o painel da demanda) usam.
 *
 * Estavam sendo carregados no servidor e enviados ao navegador em TODA carga da
 * tela de Ações e a cada clique de filtro: ~83 KB de JSON (307 pessoas, 199 itens
 * do Programa, 39 blocos) para uma janela que na maioria das vezes nem é aberta.
 *
 * Agora saem daqui, sob demanda. A tela busca isto assim que fica ociosa, então
 * quando o usuário clica em "Nova ação" quase sempre já chegou.
 */
export type ActionFormOptions = {
  people: { id: string; name: string }[];
  pilares: { id: string; name: string; active: boolean }[];
  secoes: { id: string; name: string; active: boolean }[];
  blocos: { id: string; name: string; pilarId: string; secaoId: string; active: boolean }[];
  itens: { id: string; name: string; pilarId: string; secaoId: string; blocoId: string | null; active: boolean }[];
  kpis: { id: string; name: string; active: boolean }[];
  tools: { id: string; name: string; active: boolean }[];
  series: { id: string; name: string }[];
  occurrences: { id: string; seriesId: string; occurredOn: string }[];
  departments: { id: string; name: string }[];
  subdepartments: { id: string; name: string; departmentId: string }[];
};

export async function getActionFormOptions(): Promise<ActionFormOptions> {
  const { supabase, tenantId } = await actionContext();

  const [
    { data: members }, { data: pilares }, { data: secoes }, { data: blocos },
    { data: itens }, { data: kpis }, { data: tools }, { data: series }, { data: occ },
    { data: deps }, { data: subs },
  ] = await Promise.all([
    fetchAll(() => supabase.from("memberships").select("user_id, profiles!memberships_user_id_fkey(full_name)").eq("tenant_id", tenantId).eq("is_active", true).order("id")),
    supabase.from("sdpo_pilares").select("id, name, active").eq("tenant_id", tenantId).order("name"),
    supabase.from("sdpo_secoes").select("id, name, active").eq("tenant_id", tenantId).order("name"),
    supabase.from("sdpo_blocos").select("id, name, pilar_id, secao_id, active").eq("tenant_id", tenantId).order("name"),
    supabase.from("sdpo_itens").select("id, name, pilar_id, secao_id, bloco_id, active").eq("tenant_id", tenantId).order("name"),
    supabase.from("action_kpis").select("id, name, active").eq("tenant_id", tenantId).order("name"),
    supabase.from("action_tools").select("id, name, active").eq("tenant_id", tenantId).order("name"),
    supabase.from("meeting_series").select("id, name").eq("tenant_id", tenantId).is("deleted_at", null).order("name"),
    supabase.from("meeting_occurrences").select("id, series_id, occurred_on").eq("tenant_id", tenantId).is("deleted_at", null).order("occurred_on", { ascending: false }).limit(500),
    supabase.from("departments").select("id, name").eq("tenant_id", tenantId).order("name"),
    supabase.from("subdepartments").select("id, name, department_id").eq("tenant_id", tenantId).order("name"),
  ]);

  return {
    people: (members ?? [])
      .map((m) => ({ id: m.user_id, name: (m.profiles as { full_name: string | null } | null)?.full_name ?? "—" }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    pilares: (pilares ?? []).map((p) => ({ id: p.id, name: p.name, active: p.active })),
    secoes: (secoes ?? []).map((s) => ({ id: s.id, name: s.name, active: s.active })),
    blocos: (blocos ?? []).map((b) => ({ id: b.id, name: b.name, pilarId: b.pilar_id, secaoId: b.secao_id, active: b.active })),
    itens: (itens ?? []).map((i) => ({ id: i.id, name: i.name, pilarId: i.pilar_id, secaoId: i.secao_id, blocoId: i.bloco_id, active: i.active })),
    kpis: (kpis ?? []).map((k) => ({ id: k.id, name: k.name, active: k.active })),
    tools: (tools ?? []).map((t) => ({ id: t.id, name: t.name, active: t.active })),
    series: (series ?? []).map((s) => ({ id: s.id, name: s.name })),
    occurrences: (occ ?? []).map((o) => ({ id: o.id, seriesId: o.series_id, occurredOn: o.occurred_on })),
    departments: (deps ?? []).map((d) => ({ id: d.id, name: d.name })),
    subdepartments: (subs ?? []).map((s) => ({ id: s.id, name: s.name, departmentId: s.department_id })),
  };
}
