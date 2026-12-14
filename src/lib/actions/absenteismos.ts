"use server";

import { revalidatePath } from "next/cache";
import { actionContext, dpActionContext, actionContextLeitura } from "./context";
import { souGestorDe } from "@/lib/team";
import { MIMES_ANEXO, TAMANHO_ANEXO, recusaDeUpload } from "@/lib/uploads";
import {
  comunicarAberturaSeFaltar, dispatchComunicadoAbsenteismo, jaComunicou, type EventoComunicado, type ResultadoComunicado,
} from "@/lib/absenteismo-email";
import type { ActionState } from "./types";
import type { Enums } from "@/types/database";
import { efeitoNaRv } from "@/lib/absenteismo-efeito-rv";
import { erroDosHorarios } from "@/lib/absenteismo-horas";
import { wantsActive } from "@/lib/catalogGuard";
import { lerAtestadoNaOpenAI, MIMES_LEITURA_IA, type AtestadoLidoPorIA } from "@/lib/atestado-ia";
import { SEM_RETORNO } from "@/lib/constants";
import type { ConferenciaDePeriodo, PedidoDeConferencia } from "@/lib/absenteismo-cruzamento";
import { arquivoDoFormulario } from "@/lib/receber-arquivos";

/**
 * Absenteísmos: o catálogo de tipos, a lista de quem recebe o comunicado e,
 * adiante, o lançamento de ausência com aprovação do DP.
 *
 * Arquivo separado de `absences.ts` de propósito. Aquele é o cadastro
 * ADMINISTRATIVO que grava direto em `employee_absences` (a base que a
 * remuneração variável lê), usado pelo departamento pessoal e pela importação
 * em lote. Este é o PROCESSO: quem lança é o gestor, e a ausência só nasce
 * quando o DP aprova.
 *
 * Catálogo e destinatários são do departamento pessoal (`dpActionContext`): a
 * RLS já recusa quem não pode, mas recusa em silêncio, e um update fora da
 * policy afeta zero linha e volta sem erro.
 */

const RP_CONFIG = "/configuracoes";
const RP_ABSENTEISMOS = "/absenteismos";
const RP_METAS = "/metas";

function revalidar() {
  revalidatePath(RP_CONFIG);
  revalidatePath(RP_ABSENTEISMOS);
}

/**
 * Depois de uma decisão, `/metas` também precisa recarregar.
 *
 * Aprovar cria linha em `employee_absences`, e é dela que saem o fator
 * proporcional e o redutor por faixa: sem isto o gestor veria o valor antigo
 * até o cache expirar, e o número na tela não bateria com o fechamento.
 */
function revalidarComRv() {
  revalidar();
  revalidatePath(RP_METAS);
}

/** Traduz o erro do banco em algo que a pessoa entenda na tela. */
function mensagem(e: { code?: string; message?: string }): string {
  const msg = e.message ?? "";
  if (msg.includes("absence_types_nome_unico")) {
    return "Já existe um tipo de absenteísmo com esse nome.";
  }
  if (msg.includes("absence_types_nome_nao_vazio")) return "Informe o nome do tipo.";
  if (msg.includes("absence_types_medico_pede_documento")) {
    return "Um tipo que pede dados médicos precisa exigir o documento anexado.";
  }
  if (msg.includes("absence_types_abono_coerente")) {
    return "O motivo de abono recebe os dias abonados à parte: ele fica sempre com o comportamento Falta, sem documento e sem dados médicos.";
  }
  if (msg.includes("absence_types_compensacao_coerente")) {
    return "O motivo de compensação recebe os dias compensados à parte: ele fica sempre com o comportamento Falta, sem documento e sem dados médicos.";
  }
  if (msg.includes("absenteismo_dest_email_valido")) return "Informe um e-mail válido.";
  if (msg.includes("absenteismo_dest_geral_uk") || msg.includes("absenteismo_dest_unidade_uk")) {
    return "Este e-mail já está na lista para essa unidade.";
  }
  if (msg.includes("absenteismo_dest_hierarquia_uk")) return "Essa hierarquia, com esse alcance, já está na lista para essa unidade.";
  if (msg.includes("absenteismo_dest_cargo_uk")) return "Esse cargo já está na lista para essa unidade.";
  return msg || "Não foi possível salvar.";
}

// ============================================================================
// Catálogo de tipos
// ============================================================================

export type TipoAbsenteismoInput = {
  id?: string;
  name: string;
  description: string;
  kind: Enums<"absence_kind">;
  requiresDocument: boolean;
  requiresMedical: boolean;
  requiresCompanion: boolean;
  requiresKinship: boolean;
  discountsRvDefault: boolean;
  countsAsAbsenteeism: boolean;
  /** Entrevista de absenteísmo no retorno (09/12/2026) */
  exigeEntrevista?: boolean;
};

export async function saveAbsenceType(input: TipoAbsenteismoInput): Promise<ActionState> {
  try {
    const { supabase, tenantId } = await dpActionContext();

    const name = input.name.trim();
    if (!name) return { error: "Informe o nome do tipo." };

    // A coerência também é garantida por check no banco; aqui ela vira uma
    // mensagem em vez de um erro de constraint.
    const requiresDocument = input.requiresMedical ? true : input.requiresDocument;

    const campos = {
      tenant_id: tenantId,
      name,
      description: input.description.trim() || null,
      kind: input.kind,
      requires_document: requiresDocument,
      requires_medical: input.requiresMedical,
      requires_companion: input.requiresCompanion,
      requires_kinship: input.requiresKinship,
      discounts_rv_default: input.discountsRvDefault,
      counts_as_absenteeism: input.countsAsAbsenteeism,
      exige_entrevista: !!input.exigeEntrevista,
      updated_at: new Date().toISOString(),
    };

    const { error } = input.id
      ? await supabase.from("absence_types").update(campos).eq("id", input.id)
      : await supabase.from("absence_types").insert(campos);
    if (error) return { error: mensagem(error) };

    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function setAbsenceTypeActive(formData: FormData): Promise<void> {
  const { supabase } = await dpActionContext();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await supabase.from("absence_types").update({ active: wantsActive(formData) }).eq("id", id);
  revalidar();
}

/**
 * Excluir só enquanto ninguém usou.
 *
 * A FK do lançamento é `on delete restrict`, então um tipo já citado em
 * absenteísmo lançado não sai: ele vira inativo e para de aparecer no
 * formulário, mas o registro antigo continua sabendo dizer o que aconteceu.
 */
export async function deleteAbsenceType(formData: FormData): Promise<void> {
  const { supabase } = await dpActionContext();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  // Os motivos Abono e Compensação recebem os dias separados (LUIZ, 26 e
  // 27/11/2026): sem eles o "abonar ou compensar parte dos dias" para de
  // funcionar, então eles só se desativam
  const { data: tipo } = await supabase.from("absence_types").select("abono, compensacao").eq("id", id).maybeSingle();
  if (tipo?.abono || tipo?.compensacao) {
    await supabase.from("absence_types").update({ active: false }).eq("id", id);
    revalidar();
    return;
  }

  const { error } = await supabase.from("absence_types").delete().eq("id", id);
  if (error) {
    await supabase.from("absence_types").update({ active: false }).eq("id", id);
  }
  revalidar();
}

// ============================================================================
// Destinatários do comunicado
// ============================================================================

/**
 * Uma regra do comunicado (LUIZ, 16/11/2026): um e-mail avulso, um nível de
 * hierarquia (só o superior do colaborador ou todos da unidade do lançamento)
 * ou um cargo; desde 08/12/2026 também uma marca (DP, Área de Gente, Equipe de
 * Segurança) ou uma pessoa do cadastro. Cada regra escolhe as etapas: o aviso
 * da ausência, a decisão do DP e o resumo diário. Quem lançou, o gestor e toda
 * a cadeia acima recebem sempre, fora das regras.
 */
export type DestinatarioInput = {
  id?: string;
  tipo: "email" | "hierarquia" | "cargo" | "marca" | "pessoa";
  email: string;
  name: string;
  hierarchyLevelId: string;
  alcance: "cadeia" | "unidade";
  positionId: string;
  marca: "" | "dp" | "gente" | "seguranca";
  userId: string;
  /** vazio = vale para os lançamentos de todas as unidades */
  unitId: string;
  recebeAviso: boolean;
  recebeDecisao: boolean;
  recebeResumo: boolean;
};

export async function saveEmailRecipient(input: DestinatarioInput): Promise<ActionState> {
  try {
    const { supabase, tenantId } = await dpActionContext();

    const email = input.email.trim().toLowerCase();
    if (input.tipo === "email" && !email) return { error: "Informe o e-mail." };
    if (input.tipo === "hierarquia" && !input.hierarchyLevelId) return { error: "Escolha a hierarquia." };
    if (input.tipo === "cargo" && !input.positionId) return { error: "Escolha o cargo." };
    if (input.tipo === "marca" && !["dp", "gente", "seguranca"].includes(input.marca)) return { error: "Escolha o grupo." };
    if (input.tipo === "pessoa" && !input.userId) return { error: "Escolha a pessoa." };
    if (!input.recebeAviso && !input.recebeDecisao && !input.recebeResumo) {
      return { error: "Marque pelo menos uma etapa: aviso da ausência, decisão do DP ou resumo diário." };
    }
    if (input.tipo === "hierarquia" && input.alcance !== "cadeia" && input.alcance !== "unidade") {
      return { error: "Escolha quem da hierarquia recebe." };
    }

    // o catálogo escolhido precisa ser desta empresa (a RLS da regra só olha o tenant dela)
    if (input.tipo === "hierarquia") {
      const { data } = await supabase.from("hierarchy_levels").select("id").eq("id", input.hierarchyLevelId).eq("tenant_id", tenantId).maybeSingle();
      if (!data) return { error: "Hierarquia não encontrada." };
    }
    if (input.tipo === "cargo") {
      const { data } = await supabase.from("positions").select("id").eq("id", input.positionId).eq("tenant_id", tenantId).maybeSingle();
      if (!data) return { error: "Cargo não encontrado." };
    }
    if (input.tipo === "pessoa") {
      const { data } = await supabase.from("memberships").select("user_id").eq("user_id", input.userId).eq("tenant_id", tenantId).maybeSingle();
      if (!data) return { error: "Pessoa não encontrada nesta empresa." };
    }

    const campos = {
      tenant_id: tenantId,
      tipo: input.tipo,
      email: input.tipo === "email" ? email : null,
      name: input.tipo === "email" ? input.name.trim() || null : null,
      hierarchy_level_id: input.tipo === "hierarquia" ? input.hierarchyLevelId : null,
      alcance: input.tipo === "hierarquia" ? input.alcance : null,
      position_id: input.tipo === "cargo" ? input.positionId : null,
      marca: input.tipo === "marca" ? (input.marca || null) : null,
      user_id: input.tipo === "pessoa" ? input.userId : null,
      unit_id: input.unitId || null,
      recebe_aviso: input.recebeAviso,
      recebe_decisao: input.recebeDecisao,
      recebe_resumo: input.recebeResumo,
      updated_at: new Date().toISOString(),
    };

    const { error } = input.id
      ? await supabase.from("absenteismo_email_recipients").update(campos).eq("id", input.id)
      : await supabase.from("absenteismo_email_recipients").insert(campos);
    if (error) return { error: mensagem(error) };

    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function setEmailRecipientActive(formData: FormData): Promise<void> {
  const { supabase } = await dpActionContext();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await supabase
    .from("absenteismo_email_recipients")
    .update({ active: wantsActive(formData) })
    .eq("id", id);
  revalidar();
}

/** Destinatário não é referenciado por nada: excluir é excluir mesmo. */
export async function deleteEmailRecipient(formData: FormData): Promise<void> {
  const { supabase } = await dpActionContext();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await supabase.from("absenteismo_email_recipients").delete().eq("id", id);
  revalidar();
}

// ============================================================================
// O lançamento
// ============================================================================
//
// Contexto é `actionContext`, e não `dpActionContext`: quem lança é o GESTOR da
// pessoa, que não está no departamento pessoal. A alçada é verificada caso a
// caso com a mesma função que a RLS consulta, para a recusa sair em português.

const BUCKET_DOC = "absenteismo-documentos";

type Contexto = Awaited<ReturnType<typeof actionContext>>;

async function podeLancarPara(ctx: Contexto, userId: string): Promise<boolean> {
  if (ctx.isDp) return true;
  return souGestorDe(ctx.supabase, userId, ctx.tenantId);
}

/**
 * Quem AGE num lançamento que já enxerga: quem lançou, o gestor da pessoa e o
 * DP. Desde a Área de Gente (LUIZ, 19/11/2026) ver a linha não basta: ela lê a
 * empresa inteira e não age. As actions que autorizavam pela leitura da linha
 * (reenviar, avisar a abertura, ler com IA) passam por aqui.
 */
async function ageNoLancamento(ctx: Contexto, l: { created_by: string; user_id: string }): Promise<boolean> {
  // fora da Área de Gente, quem enxerga a linha sempre pôde agir nela: a RLS de
  // leitura e a de escrita eram a mesma alçada (sem consulta a mais para eles)
  if (!ctx.isGente || ctx.isDp || l.created_by === ctx.userId) return true;
  return souGestorDe(ctx.supabase, l.user_id, ctx.tenantId);
}
const SO_LEITURA = "A Área de Gente acompanha os lançamentos, mas não age neles.";

/**
 * Para as actions que gravam pela RLS: sem isto, o `update` da Área de Gente
 * afetaria zero linha e voltaria sem erro, parecendo salvo.
 */
async function recusaDaAreaDeGente(ctx: Contexto, id: string): Promise<string | null> {
  if (!ctx.isGente || ctx.isDp) return null;
  const { data: l } = await ctx.supabase
    .from("absenteismo_lancamentos").select("created_by, user_id").eq("id", id).maybeSingle();
  if (!l) return null; // a leitura seguinte da action responde "não encontrado"
  return (await ageNoLancamento(ctx, l)) ? null : SO_LEITURA;
}

/**
 * O carimbo do vínculo, montado no SERVIDOR.
 *
 * Sem CPF: o documento de absenteísmo não precisa dele, e a coluna está
 * revogada de `authenticated` (ver AGENTS.md).
 */
async function montarCarimbo(ctx: Contexto, userId: string) {
  const { supabase, tenantId } = ctx;

  const { data: vinculo } = await supabase
    .from("memberships")
    .select("id, employee_code, department_id, subdepartment_id, position_id, manager_id")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .maybeSingle();

  const [{ data: pessoas }, { data: unidadesDoVinculo }] = await Promise.all([
    supabase.from("profiles").select("id, full_name").in(
      "id",
      [userId, vinculo?.manager_id].filter((v): v is string => Boolean(v)),
    ),
    vinculo?.id
      ? supabase.from("membership_units").select("unit_id").eq("membership_id", vinculo.id).limit(1)
      : Promise.resolve({ data: null as { unit_id: string }[] | null }),
  ]);

  const unitId = unidadesDoVinculo?.[0]?.unit_id ?? null;
  const nomePorId = new Map((pessoas ?? []).map((p) => [p.id, p.full_name]));

  const [{ data: dep }, { data: sub }, { data: cargo }, { data: unidade }] = await Promise.all([
    vinculo?.department_id
      ? supabase.from("departments").select("name").eq("id", vinculo.department_id).maybeSingle()
      : Promise.resolve({ data: null }),
    vinculo?.subdepartment_id
      ? supabase.from("subdepartments").select("name").eq("id", vinculo.subdepartment_id).maybeSingle()
      : Promise.resolve({ data: null }),
    vinculo?.position_id
      ? supabase.from("positions").select("name").eq("id", vinculo.position_id).maybeSingle()
      : Promise.resolve({ data: null }),
    unitId
      ? supabase.from("units").select("name").eq("id", unitId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return {
    snap_full_name: nomePorId.get(userId) ?? null,
    snap_employee_code: vinculo?.employee_code ?? null,
    snap_department_id: vinculo?.department_id ?? null,
    snap_department_name: dep?.name ?? null,
    snap_subdepartment_id: vinculo?.subdepartment_id ?? null,
    snap_subdepartment_name: sub?.name ?? null,
    snap_position_id: vinculo?.position_id ?? null,
    snap_position_name: cargo?.name ?? null,
    snap_manager_id: vinculo?.manager_id ?? null,
    snap_manager_name: vinculo?.manager_id ? nomePorId.get(vinculo.manager_id) ?? null : null,
    snap_unit_id: unitId,
    snap_unit_name: unidade?.name ?? null,
  };
}

/**
 * O que já está lançado no período (LUIZ, 01/12/2026), para quem lança saber na
 * hora. É a mesma regra do envio ao DP e da aprovação, que conferem de novo no
 * banco; por isso, uma falha aqui não impede nada e devolve nulo.
 */
export async function conferirPeriodo(p: PedidoDeConferencia): Promise<ConferenciaDePeriodo | null> {
  if (!p.userId || !p.inicio || !p.fim || p.fim < p.inicio) return null;
  const { supabase, tenantId } = await actionContext();
  const { data, error } = await supabase.rpc("absenteismo_conferir_periodo", {
    p_tenant: tenantId, p_user: p.userId, p_inicio: p.inicio, p_fim: p.fim,
    p_excluir: p.excluir ?? null, p_parcial: Boolean(p.parcial), p_falta: Boolean(p.falta),
  });
  if (error) {
    console.error("[absenteismo] conferir período", error.message);
    return null;
  }
  return data as unknown as ConferenciaDePeriodo;
}

/**
 * O aviso de que a pessoa não veio, ou não ficou o dia inteiro.
 *
 * Pode ser lançado a qualquer hora do dia: o gestor às vezes descobre logo cedo,
 * às vezes só quando alguém dá falta na escala da tarde.
 *
 * `occurredOn` vem do CLIENTE porque é o dia local de quem lança. Um
 * `now()::date` no servidor viraria o dia seguinte às 21h de Brasília.
 *
 * AS HORAS JÁ NASCEM AQUI, e não só na efetivação. Quem saiu duas horas para o
 * médico não "não compareceu", e lançar isso como dia inteiro fazia o comunicado
 * chegar ao DP dizendo que a pessoa não veio trabalhar. As colunas e as
 * constraints já existiam (`absenteismo_horas_coerentes` e
 * `absenteismo_horas_um_dia_so`, que aceitam horas com `start_date` nulo): só
 * faltava o primeiro passo preenchê-las.
 */
export async function lancarNaoComparecimento(input: {
  userId: string;
  occurredOn: string;
  reasonNote: string;
  /** ausência de horas: entrada e saída no dia. Vazio = o dia inteiro, ou parcial sem horário ainda. */
  horaInicio?: string;
  horaFim?: string;
  /**
   * Trabalhou parte do dia (LUIZ, 12/11/2026): no "Ainda não sei o motivo" o
   * horário é opcional; ele passa a ser exigido no envio ao DP.
   */
  parcial?: boolean;
  /**
   * false no caminho "já sei o motivo" (LUIZ, 11/11/2026): o comunicado sai uma
   * vez só, no envio ao DP; se o gestor desistir antes, sai o de abertura
   * (`comunicarAberturaPendente`).
   */
  comunicar?: boolean;
}): Promise<ActionState & { id?: string }> {
  try {
    const ctx = await actionContext();
    const { supabase, tenantId, userId } = ctx;

    if (!input.userId) return { error: "Escolha o colaborador." };
    if (!input.occurredOn) return { error: "Informe o dia da ausência." };
    // absenteísmo é o que já aconteceu (LUIZ, 03/12/2026); o banco confere de novo
    if (input.occurredOn > new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())) {
      return { error: "O dia da ausência não pode ser depois de hoje." };
    }
    if (!(await podeLancarPara(ctx, input.userId))) {
      return { error: "Você só lança absenteísmo para quem está na sua equipe." };
    }
    if (input.userId === userId) return { error: "Ninguém lança a própria ausência." };

    // As duas horas ou nenhuma, e diferentes: é o que o banco exige, e aqui
    // vira frase em vez de erro de constraint. O "até" menor que o "das" é do
    // dia seguinte (turno da noite), não erro.
    const inicio = input.horaInicio?.trim() ?? "";
    const fim = input.horaFim?.trim() ?? "";
    const erroHoras = erroDosHorarios(inicio, fim);
    if (erroHoras) return { error: erroHoras };

    // "Ainda não sei o motivo": não abre nem comunica um dia que já está em
    // outro lançamento. No "Já sei o motivo" quem confere é o período inteiro,
    // na tela, antes deste passo, e no banco, no envio.
    if (input.comunicar !== false) {
      const c = await conferirPeriodo({
        userId: input.userId, inicio: input.occurredOn, fim: input.occurredOn,
        parcial: Boolean(input.parcial) || Boolean(inicio), falta: true,
      });
      if (c?.bloqueia) return { error: `Este dia já está lançado. ${c.cruza ?? ""}`.trim() };
    }

    const carimbo = await montarCarimbo(ctx, input.userId);

    const { data, error } = await supabase
      .from("absenteismo_lancamentos")
      .insert({
        ...carimbo,
        tenant_id: tenantId,
        user_id: input.userId,
        created_by: userId,
        status: "aberto",
        occurred_on: input.occurredOn,
        reason_note: input.reasonNote.trim() || null,
        hours_start: inicio || null,
        hours_end: fim || null,
        partial_day: Boolean(input.parcial) || Boolean(inicio),
      })
      .select("id")
      .single();
    if (error) return { error: mensagemDoLancamento(error) };

    revalidar();
    if (input.comunicar === false) return { ok: true, id: data.id };

    // O comunicado sai DEPOIS do insert commitado: o lançamento nunca deixa de
    // ser gravado por causa do e-mail, e a falha vira aviso na tela.
    const envio = await dispatchComunicadoAbsenteismo(data.id, "aberto", userId);
    return { ok: true, id: data.id, ...avisoDoEnvio(envio) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Traduz o resultado do disparo em `warning`, no padrão de `meetings.ts`. */
function avisoDoEnvio(r: ResultadoComunicado): { warning?: string } {
  if (r.status === "sent") return {};
  if (r.status === "skipped") {
    return {
      warning: r.error?.includes("destinatário")
        ? "Registrado, mas nenhum comunicado saiu: não há destinatário cadastrado em Configurações, na aba Absenteísmos."
        : "Registrado, mas nenhum comunicado saiu: a integração de e-mail não está configurada.",
    };
  }
  return { warning: "Registrado, mas o comunicado por e-mail não pôde ser enviado. Use o botão de reenviar na ficha do lançamento." };
}

export type ConfirmacaoInput = {
  id: string;
  absenceTypeId: string;
  startDate: string;
  endDate: string;
  note: string;
  /** grau de parentesco do falecido; só quando o tipo exige (licença nojo) */
  parentesco?: string;
  /** acidente de trabalho ou de trajeto (o caso que gera CAT) */
  acidenteTrabalho?: boolean;
  /** "medico" | "odontologico"; só quando o tipo exige dados do atestado */
  tipoAtestado?: string;
  /**
   * Afastamento: de onde vem o documento, "medico" | "pericia_inss" (LUIZ,
   * 17/11/2026). Dá o nome do arquivo que o DP baixa. Grava na mesma coluna do
   * tipo de atestado (`certificate_kind`).
   */
  tipoDocumento?: string;
  /**
   * Só na falta (LUIZ, 27/11/2026): abono (não desconta, não repõe) ou
   * compensação (não desconta, vira débito no banco de horas). Nulo = descontada.
   * Os dois ficam no histórico e não pesam na remuneração variável.
   */
  tratamento?: "abono" | "compensacao" | "desconto" | null;
  /**
   * Sem data de término: a falta de quem segue faltando (LUIZ, 17/11/2026) e o
   * afastamento em que o INSS não informou a data (LUIZ, 14/12/2026). O término
   * é gravado como `SEM_RETORNO` e o DP informa depois, pela ficha (ou o
   * desligamento encerra).
   */
  semTermino?: boolean;
  /** afastamento sem término: o dia de conferir de novo no INSS */
  reverEm?: string;
  /**
   * Ausência de horas: entrada e saída no dia (vazio = ausência de dias).
   *
   * Vale para QUALQUER tipo, não só atestado: é assim que a falta parcial diz
   * o horário que a folha vai descontar.
   */
  horaInicio?: string;
  horaFim?: string;
  /** trabalhou parte do dia; o horário pode ficar para depois até o envio ao DP */
  parcial?: boolean;
  /**
   * Primeiro dia do atestado (LUIZ, 12/11/2026), só em período de 2 dias ou
   * mais: "integral" não trabalhou; "trabalhou" o dia todo (consulta depois do
   * expediente); "parcial" trabalhou parte, com o horário ausente em
   * horaInicio/horaFim. O período segue o documento; a ausência que vale é
   * calculada no banco (`ausencia_inicio`).
   */
  primeiroDia?: "integral" | "trabalhou" | "parcial";
  /** só quando o tipo exige */
  atestado?: {
    cid: string;
    cidDescricao: string;
    medico: string;
    crm: string;
    local: string;
    emitidoEm: string;
    /** nome de quem foi acompanhado; só quando o tipo exige */
    acompanhado: string;
  };
};

/**
 * O que a confirmação descobriu.
 *
 * As exigências (documento, dado médico) vêm do CATÁLOGO e são carimbadas aqui:
 * se viessem da tela, o gestor escolheria o que precisa preencher.
 *
 * O MESMO vale para o desconto de remuneração variável: ele é política da
 * empresa, definida por tipo em Configurações, e não escolha de quem lança.
 * Se cada gestor marcasse por conta, o mesmo atestado descontaria numa equipe
 * e não descontaria na outra.
 */
export async function salvarConfirmacao(input: ConfirmacaoInput): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { supabase, tenantId, userId } = ctx;
    if (!input.id) return { error: "Lançamento inválido." };
    const daGente = await recusaDaAreaDeGente(ctx, input.id);
    if (daGente) return { error: daGente };
    if (!input.absenceTypeId) return { error: "Escolha o tipo de absenteísmo." };
    if (!input.startDate || (!input.semTermino && !input.endDate)) return { error: "Informe o período." };

    const { data: tipo } = await supabase
      .from("absence_types")
      .select("id, name, kind, requires_document, requires_medical, requires_companion, requires_kinship, discounts_rv_default, abono, compensacao")
      .eq("id", input.absenceTypeId)
      .maybeSingle();
    if (!tipo) return { error: "Tipo de absenteísmo não encontrado." };

    // sem término só existe na falta e no afastamento; o "fim" 9999 nunca vem digitado
    const semTermino = (tipo.kind === "falta" || tipo.kind === "afastamento") && Boolean(input.semTermino);
    const reverEm = semTermino && tipo.kind === "afastamento" ? input.reverEm?.trim() || null : null;
    if (reverEm && !/^\d{4}-\d{2}-\d{2}$/.test(reverEm)) return { error: "Informe quando conferir de novo no INSS." };
    if (!semTermino && input.endDate === SEM_RETORNO) return { error: "Informe o término." };
    const fim = semTermino ? SEM_RETORNO : input.endDate;

    const diasDoDocumento =
      Math.round((Date.parse(fim) - Date.parse(input.startDate)) / 86400000) + 1;

    // O primeiro dia só se aplica a período de dois dias ou mais, e nunca ao
    // lançamento que é todo de horas (um dia só) nem ao que não tem término.
    const primeiroDia = !semTermino && !input.parcial && diasDoDocumento >= 2
      && (input.primeiroDia === "trabalhou" || input.primeiroDia === "parcial")
      ? input.primeiroDia
      : "integral";

    // A ausência de horas vale para qualquer motivo: é assim que a falta
    // parcial informa o horário que a folha vai descontar. No primeiro dia
    // parcial, as mesmas colunas guardam o horário ausente daquele dia.
    const horaIni = input.horaInicio?.trim() ?? "";
    const horaFim = input.horaFim?.trim() ?? "";
    const comHoras = Boolean(horaIni && horaFim);
    const erroHoras = erroDosHorarios(horaIni, horaFim);
    if (erroHoras) return { error: erroHoras };
    const emHoras = !semTermino && (Boolean(input.parcial) || (primeiroDia === "integral" && comHoras));
    const gravaHoras = comHoras && (emHoras || primeiroDia === "parcial");

    // abono e compensação existem para falta; os motivos Abono e Compensação
    // mandam (o banco também força). No atestado em horas (LUIZ, 09/12/2026), a
    // empresa escolhe desconto ou compensação; sem escolha, o atestado abona.
    const tratamento = tipo.abono ? "abono" : tipo.compensacao ? "compensacao"
      : tipo.kind === "falta" && (input.tratamento === "abono" || input.tratamento === "compensacao") ? input.tratamento
      : tipo.kind === "atestado" && emHoras && (input.tratamento === "desconto" || input.tratamento === "compensacao") ? input.tratamento
      : null;

    const { error } = await supabase
      .from("absenteismo_lancamentos")
      .update({
        absence_type_id: tipo.id,
        snap_type_name: tipo.name,
        snap_kind: tipo.kind,
        snap_requires_document: tipo.requires_document,
        snap_requires_medical: tipo.requires_medical,
        snap_requires_companion: tipo.requires_companion,
        snap_requires_kinship: tipo.requires_kinship,
        snap_discounts_rv_default: tipo.discounts_rv_default,
        start_date: input.startDate,
        end_date: fim,
        falta_continua: semTermino,
        rever_em: reverEm,
        discounts_rv: tipo.discounts_rv_default,
        note: input.note.trim() || null,
        kinship_of_deceased: tipo.requires_kinship ? (input.parentesco?.trim() || null) : null,
        work_accident: Boolean(input.acidenteTrabalho),
        // o motivo diz qual conjunto vale; fora dele, nulo (o banco confere de novo no envio)
        certificate_kind: tipo.requires_medical
          ? (input.tipoAtestado === "medico" || input.tipoAtestado === "odontologico" ? input.tipoAtestado : null)
          : tipo.kind === "afastamento"
            ? (input.tipoDocumento === "medico" || input.tipoDocumento === "pericia_inss" ? input.tipoDocumento : null)
            : null,
        waived: tratamento === "abono" || tratamento === "compensacao",
        tratamento,
        hours_start: gravaHoras ? horaIni : null,
        hours_end: gravaHoras ? horaFim : null,
        partial_day: emHoras,
        primeiro_dia: primeiroDia,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.id);
    if (error) return { error: mensagemDoLancamento(error) };

    // O dado clínico vai para a tabela filha, sempre. Mesmo que o tipo não
    // exija, se o gestor digitou, o lugar é o mesmo.
    if (input.atestado) {
      const a = input.atestado;
      const temAlgo = [a.cid, a.cidDescricao, a.medico, a.crm, a.local, a.emitidoEm, a.acompanhado]
        .some((v) => v.trim());
      if (temAlgo) {
        // Os dias de afastamento são CALCULADOS do período, nunca digitados: o
        // número na filha não pode divergir das datas que o DP vai aprovar.
        // Ausência de horas não conta dia nenhum, e o primeiro dia trabalhado
        // (todo ou parte) também não.
        const diasCorridos = diasDoDocumento - (primeiroDia === "integral" ? 0 : 1);
        const { error: e2 } = await supabase
          .from("absenteismo_atestados")
          .upsert({
            lancamento_id: input.id,
            tenant_id: tenantId,
            cid_code: a.cid.trim().toUpperCase() || null,
            cid_description: a.cidDescricao.trim() || null,
            doctor_name: a.medico.trim() || null,
            doctor_crm: a.crm.trim() || null,
            facility: a.local.trim() || null,
            issued_on: a.emitidoEm || null,
            days_off: emHoras || semTermino || !Number.isFinite(diasCorridos) ? null : diasCorridos,
            companion_name: a.acompanhado.trim() || null,
            updated_by: userId,
            updated_at: new Date().toISOString(),
          });
        if (e2) return { error: mensagemDoLancamento(e2) };
      }
    }

    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Quem mexe no anexo: o lançamento ainda com quem lançou (aberto/reprovado) ou,
 * desde 17/11/2026 (LUIZ), o importado aprovado pelo DP, que entrou sem anexo
 * e recebe o atestado depois. A guarda do banco confere o mesmo.
 */
function recusaDoAnexo(
  atual: { status: string; importado: boolean },
  isDp: boolean,
): string | null {
  if (atual.status === "aberto" || atual.status === "reprovado") return null;
  if (atual.importado && atual.status === "aprovado") {
    return isDp ? null : "Só o DP anexa documento a lançamento importado.";
  }
  return "Este lançamento já foi enviado ao DP.";
}

/**
 * Encerra, corrige ou reabre o que foi lançado sem término. Só o DP. Vale para a
 * falta (LUIZ, 17/11/2026) e para o afastamento (LUIZ, 14/12/2026), em que o
 * término pode ser uma data futura: é até quando o INSS concedeu.
 *
 * `ultimoDia` = o último dia fora; `null` reabre (segue sem data). Ao informar o
 * término, sai o comunicado para os destinatários de sempre; reabrir não avisa
 * ninguém.
 */
export async function encerrarSemTermino(
  input: { id: string; ultimoDia: string | null; afastamento: boolean },
): Promise<ActionState> {
  try {
    const { supabase, userId, isDp } = await actionContext();
    if (!isDp) return { error: input.afastamento ? "Só o DP informa o término do afastamento." : "Só o DP encerra as faltas." };
    if (!input.id) return { error: "Lançamento inválido." };
    if (input.ultimoDia !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.ultimoDia)) {
      return { error: input.afastamento ? "Informe o último dia do afastamento." : "Informe o último dia de falta." };
    }
    const { error } = await supabase.rpc("absenteismo_encerrar_falta", {
      p_id: input.id,
      p_ultimo_dia: input.ultimoDia,
    });
    if (error) return { error: error.message };

    // o término muda a ausência que a RV lê
    revalidarComRv();
    if (input.ultimoDia === null) {
      return { ok: true, message: input.afastamento
        ? "O afastamento segue sem data de término. Confira o dia de conferir no INSS."
        : "Falta reaberta: segue sem data de término." };
    }
    const envio = await dispatchComunicadoAbsenteismo(input.id, "encerrada", userId);
    return { ok: true, message: input.afastamento ? "Término do afastamento informado." : "Faltas encerradas.", ...avisoDoEnvio(envio) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Afastamento que segue sem término: outro dia para conferir no INSS. Só o DP. */
export async function marcarRevisaoDoAfastamento(input: { id: string; data: string }): Promise<ActionState> {
  try {
    const { supabase, isDp } = await actionContext();
    if (!isDp) return { error: "Só o DP muda o dia de conferir no INSS." };
    if (!input.id) return { error: "Lançamento inválido." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.data)) return { error: "Informe quando conferir de novo no INSS." };
    const { error } = await supabase.rpc("absenteismo_marcar_revisao", { p_id: input.id, p_data: input.data });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true, message: "Dia de conferir no INSS atualizado." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function anexarDocumentoAbsenteismo(formData: FormData): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { supabase, tenantId, userId, isDp } = ctx;
    const id = String(formData.get("id") ?? "");
    if (!id) return { error: "Lançamento inválido." };
    const daGente = await recusaDaAreaDeGente(ctx, id);
    if (daGente) return { error: daGente };
    const file = await arquivoDoFormulario(formData, "file", userId);
    if (!file) return { error: "Escolha o arquivo." };

    const recusa = recusaDeUpload(file, TAMANHO_ANEXO, MIMES_ANEXO);
    if (recusa) return { error: recusa };

    const { data: atual } = await supabase
      .from("absenteismo_lancamentos")
      .select("status, doc_path, importado")
      .eq("id", id)
      .maybeSingle();
    if (!atual) return { error: "Lançamento não encontrado." };
    const naoPode = recusaDoAnexo(atual, isDp);
    if (naoPode) return { error: naoPode };

    const limpo = file.name.replace(/[^\w.\- ]+/g, "_");
    const caminho = `${tenantId}/${id}/${Date.now()}-${limpo}`;
    const { error: e1 } = await supabase.storage
      .from(BUCKET_DOC)
      .upload(caminho, file, { contentType: file.type || undefined, upsert: false });
    if (e1) return { error: e1.message };

    const { error: e2 } = await supabase
      .from("absenteismo_lancamentos")
      .update({
        doc_path: caminho,
        doc_filename: file.name,
        doc_size: file.size,
        doc_content_type: file.type || null,
        doc_uploaded_at: new Date().toISOString(),
        doc_uploaded_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (e2) {
      // o arquivo já subiu: sem esta limpeza ele fica órfão no bucket
      await supabase.storage.from(BUCKET_DOC).remove([caminho]);
      return { error: mensagemDoLancamento(e2) };
    }

    if (atual.doc_path) await supabase.storage.from(BUCKET_DOC).remove([atual.doc_path]);

    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function removerDocumentoAbsenteismo(formData: FormData): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { supabase, isDp } = ctx;
    const id = String(formData.get("id") ?? "");
    if (!id) return { error: "Lançamento inválido." };
    const daGente = await recusaDaAreaDeGente(ctx, id);
    if (daGente) return { error: daGente };

    const { data: atual } = await supabase
      .from("absenteismo_lancamentos")
      .select("status, doc_path, importado")
      .eq("id", id)
      .maybeSingle();
    if (!atual) return { error: "Lançamento não encontrado." };
    const naoPode = recusaDoAnexo(atual, isDp);
    if (naoPode) return { error: naoPode };

    const { error } = await supabase
      .from("absenteismo_lancamentos")
      .update({
        doc_path: null, doc_filename: null, doc_size: null,
        doc_content_type: null, doc_uploaded_at: null, doc_uploaded_by: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) return { error: mensagemDoLancamento(error) };

    if (atual.doc_path) await supabase.storage.from(BUCKET_DOC).remove([atual.doc_path]);

    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Link temporário para ler o documento (o bucket é privado).
 *
 * Com `baixarComo`, o link baixa o arquivo com esse nome em vez de abrir
 * (ATD_2026_11_16.pdf; LUIZ, 17/11/2026). O `download` da própria biblioteca
 * codifica o nome duas vezes, e o acento chegava ao arquivo salvo como
 * "PER%C3%8DCIA": por isso o parâmetro é posto aqui, codificado uma vez só. O
 * armazenamento responde com `filename*=UTF-8''…`, que o navegador decodifica.
 */
export async function getDocumentoAbsenteismoUrl(path: string, baixarComo?: string): Promise<string | null> {
  const { supabase } = await actionContextLeitura();
  const { data } = await supabase.storage.from(BUCKET_DOC).createSignedUrl(path, 60 * 10);
  if (!data?.signedUrl) return null;
  const nome = (baixarComo ?? "").replace(/\p{Cc}+/gu, "").replace(/[\\/:*?"<>|]+/g, "_").trim().slice(0, 150);
  if (!nome) return data.signedUrl;
  const url = new URL(data.signedUrl);
  url.searchParams.set("download", nome);
  return url.toString();
}

/**
 * O dado do atestado, pela única porta que existe.
 *
 * A tela pede sob demanda, ao abrir a ficha: assim o CID não viaja na listagem
 * de dezenas de lançamentos.
 */
export type AtestadoLido = {
  cid: string | null;
  cidDescricao: string | null;
  medico: string | null;
  crm: string | null;
  local: string | null;
  emitidoEm: string | null;
  diasAfastamento: number | null;
  acompanhado: string | null;
};

/**
 * Lê o atestado com IA e devolve os "Dados do atestado" que der para preencher
 * (LUIZ, 11/11/2026). O gestor usa se quiser; a tela avisa, em amarelo, que a
 * leitura pode errar e que a responsabilidade do preenchimento é dele.
 *
 * A imagem vem do arquivo escolhido agora (`file`) ou do anexo já guardado no
 * lançamento (`id`, lido com a RLS de quem pede). Vai à OpenAI pela chave da
 * plataforma, só para a leitura, e nada do que volta é gravado aqui: quem grava
 * é o "Salvar"/"Enviar" de sempre, depois da revisão.
 */
export async function lerAtestadoComIA(formData: FormData): Promise<{ data?: AtestadoLidoPorIA; error?: string }> {
  try {
    const ctx = await actionContext();
    const { supabase } = ctx;

    let bytes: ArrayBuffer;
    let tipo: string;
    let nome: string;
    const file = await arquivoDoFormulario(formData, "file", ctx.userId);
    const id = String(formData.get("id") ?? "");
    if (file && file.size > 0) {
      if (file.size > TAMANHO_ANEXO) return { error: "O arquivo passa de 10 MB." };
      bytes = await file.arrayBuffer();
      tipo = file.type;
      nome = file.name;
    } else if (id) {
      const { data: l } = await supabase
        .from("absenteismo_lancamentos")
        .select("doc_path, doc_content_type, doc_filename, created_by, user_id")
        .eq("id", id)
        .maybeSingle();
      if (l && !(await ageNoLancamento(ctx, l))) return { error: SO_LEITURA };
      if (!l?.doc_path) return { error: "Anexe o atestado primeiro." };
      const { data: blob, error } = await supabase.storage.from(BUCKET_DOC).download(l.doc_path);
      if (error || !blob) return { error: "Não foi possível abrir o anexo para a leitura." };
      bytes = await blob.arrayBuffer();
      tipo = l.doc_content_type ?? blob.type;
      nome = l.doc_filename ?? "atestado";
    } else {
      return { error: "Escolha a foto ou o PDF do atestado." };
    }
    if (!MIMES_LEITURA_IA.includes(tipo)) {
      return { error: "A leitura com IA aceita foto (JPG, PNG ou WEBP) ou PDF. Foto do iPhone em HEIC: envie um print da foto." };
    }

    return await lerAtestadoNaOpenAI({ bytes, tipo, nome }, async (codigo) => {
      const { data } = await supabase.from("cid10").select("code, description").eq("code", codigo).maybeSingle();
      return data ?? null;
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** O CPF do colaborador do lançamento, para o "Ver" (o banco confere quem pode ver). */
export async function getCpfDoLancamento(id: string): Promise<string | null> {
  const { supabase } = await actionContext();
  const { data } = await supabase.rpc("absenteismo_cpf", { p_id: id });
  return data ?? null;
}

export async function getAtestado(id: string): Promise<AtestadoLido | null> {
  const { supabase } = await actionContext();
  const { data } = await supabase.rpc("absenteismo_atestado", { p_id: id });
  return (data ?? null) as AtestadoLido | null;
}

/**
 * Busca na tabela CID-10 oficial (catálogo global, carregado do DATASUS).
 *
 * A descrição deixa de ser digitada: quem digita descrição erra, e o DP recebe
 * "gripe" onde o documento diz outra coisa. O gestor busca pelo código ou por
 * um pedaço da descrição e a tela preenche o resto.
 */
export async function buscarCid(q: string): Promise<{ code: string; description: string }[]> {
  const termo = q.trim();
  if (termo.length < 2) return [];
  const { supabase } = await actionContextLeitura();
  // Código digitado sem o ponto, como vem em muito atestado ("J111", "U071"):
  // a tabela guarda "J11.1". Mesma regra da leitura com IA (atestado-ia.ts).
  const codigo = /^([A-Za-z]\d{2})\.?(\d)$/.exec(termo.replace(/\s+/g, ""));
  if (codigo) {
    const { data } = await supabase
      .from("cid10")
      .select("code, description")
      .eq("code", `${codigo[1].toUpperCase()}.${codigo[2]}`)
      .limit(1);
    if (data?.length) return data;
  }
  // vírgula e parêntese quebrariam a sintaxe do `.or()` do PostgREST
  const escapado = termo.replace(/[%_\\]/g, "\\$&").replace(/[,()]/g, " ").trim();
  if (escapado.length < 2) return [];
  const { data } = await supabase
    .from("cid10")
    .select("code, description")
    .or(`code.ilike.${escapado}%,description.ilike.%${escapado}%`)
    .order("code")
    .limit(20);
  return data ?? [];
}

/**
 * O alerta dos 15 dias.
 *
 * Art. 60, §3º da Lei 8.213/91: a empresa paga os 15 primeiros dias e, do 16º
 * em diante, o benefício é do INSS. Quem soma os dias é o banco, porque a conta
 * precisa enxergar o histórico inteiro do colaborador, e não só o que está na
 * tela.
 */
export type AlertaInss = {
  dias: number;
  diasMesmaDoenca: number;
  diasContinuo: number;
  motivo: "mesma_doenca" | "continuo" | null;
  atinge: boolean;
};

export async function getAlertaInss(userId: string, ate?: string): Promise<AlertaInss | null> {
  if (!userId) return null;
  const { supabase, tenantId } = await actionContext();
  const { data } = await supabase.rpc("absenteismo_inss", {
    p_tenant: tenantId, p_user: userId, p_ate: ate ?? null,
  });
  return (data ?? null) as AlertaInss | null;
}

/**
 * O relatório do DP.
 *
 * É a única saída que junta CPF e dado clínico na mesma linha, então a guarda
 * de papel está no corpo da RPC e o botão só aparece para quem decide. A
 * planilha é montada no cliente a partir daqui, no mesmo caminho do
 * `ExportButton`.
 */
export type LinhaRelatorio = Record<string, string | number | null>;

export async function gerarRelatorioAbsenteismo(
  de: string, ate: string, unidades?: string[],
): Promise<{ error?: string; headers?: string[]; rows?: (string | number | null)[][] }> {
  try {
    if (!de || !ate) return { error: "Informe o período do relatório." };
    if (ate < de) return { error: "O fim do período não pode ser antes do início." };
    const { supabase, tenantId } = await actionContext();
    const [{ data, error }, { data: regrasRedutor }, { data: faixasRedutor }] = await Promise.all([
      supabase.rpc("absenteismo_relatorio", {
        p_tenant: tenantId,
        p_de: de,
        p_ate: ate,
        p_units: unidades && unidades.length ? unidades : null,
      }),
      // o mesmo recorte da tela: regra de ausência ativa e COM faixa
      supabase.from("rv_reducer_rules").select("id, absence_kind, absence_kinds").eq("tenant_id", tenantId).eq("source", "absence").eq("active", true),
      supabase.from("rv_reducer_bands").select("rule_id").eq("tenant_id", tenantId),
    ]);
    if (error) return { error: error.message };
    const comFaixa = new Set((faixasRedutor ?? []).map((f) => f.rule_id));
    const kindsComRedutor = [...new Set(
      (regrasRedutor ?? [])
        .filter((r) => comFaixa.has(r.id))
        .flatMap((r) => (r.absence_kinds?.length ? r.absence_kinds : r.absence_kind ? [r.absence_kind] : []) as string[]),
    )];
    const STATUS_DA_SITUACAO: Record<string, Enums<"absenteismo_status">> = {
      "Não comparecimento": "aberto", "Aguardando o DP": "pendente", Aprovado: "aprovado", Reprovado: "reprovado",
    };

    // A planilha única do DP (LUIZ, 16/11/2026): ganhou as colunas que só a
    // exportação simples tinha (função, comportamento, desconta RV, lançado e
    // decidido por, observação da decisão), o "Horário" foi para perto das
    // datas e "Horas" traz o total da ausência de horas, que "Dias" não mostra.
    //
    // A ORDEM é a do LUIZ (16/11/2026), até "Situação"; depois, Horas, Efeito na
    // RV e o trâmite. Comportamento saiu a pedido dele: repetia o tipo de
    // afastamento.
    const headers = [
      "Unidade", "Código do colaborador", "Nome do colaborador", "CPF", "Setor", "Subsetor", "Função",
      "Data", "Mês", "Data início", "Data fim", "Dias de atestado", "Data retorno",
      "Horário inicial", "Horário final", "Tipo de afastamento", "Tipo de atestado", "Observação",
      "CID", "Descrição do CID", "Categoria CID", "Descrição da categoria",
      "Nome do médico", "CRM", "Hospital", "Acidente de trabalho", "Abono ou compensação", "Acompanhado",
      "Parentesco do falecido", "Alerta INSS", "Situação",
      "Horas", "Efeito na RV", "Lançado por", "Decidido por", "Observação da decisão",
    ];
    const rows = (data ?? []).map((r) => [
      r.unidade, r.matricula, r.colaborador, r.cpf, r.setor, r.subsetor, r.funcao,
      r.data, r.mes, r.inicio, r.fim, r.dias, r.retorno,
      r.hora_inicial, r.hora_final, r.tipo, r.tipo_atestado, r.observacao,
      r.cid, r.cid_descricao, r.cid_categoria, r.cid_categoria_descricao,
      r.medico, r.crm, r.hospital, r.acidente_trabalho, r.abonada, r.acompanhado,
      r.parentesco, r.alerta_inss, r.situacao,
      r.horas,
      efeitoNaRv({
        status: STATUS_DA_SITUACAO[r.situacao] ?? "cancelado",
        kind: r.comportamento,
        descontaRv: r.desconta_rv === "Sim",
        // "Abono", "Compensação" ou "Não" (27/11/2026; antes, "Sim" ou "Não")
        abonada: r.abonada === "Abono" || r.abonada === "Compensação" || r.abonada === "Sim",
        // com motivo, "dias" vazio só acontece na ausência de horas
        horas: r.dias == null,
      }, kindsComRedutor),
      r.lancado_por, r.decidido_por, r.observacao_decisao,
    ]);
    return { headers, rows };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarAbsenteismo(formData: FormData): Promise<ActionState> {
  try {
    const { supabase, userId } = await actionContext();
    const id = String(formData.get("id") ?? "");
    if (!id) return { error: "Lançamento inválido." };

    // Abonar ou compensar parte dos dias (LUIZ, 26 e 27/11/2026): o trecho sai
    // do lançamento e vai à parte, com o motivo Abono ou Compensação, enviado junto
    const abonoInicio = String(formData.get("abono_inicio") ?? "");
    const abonoFim = String(formData.get("abono_fim") ?? "");
    const comAbono = /^\d{4}-\d{2}-\d{2}$/.test(abonoInicio) && /^\d{4}-\d{2}-\d{2}$/.test(abonoFim);
    const tratamento = formData.get("abono_tratamento") === "compensacao" ? "compensacao" : "abono";

    // Com "Continua ausente", os dias que o documento não cobre viram falta à
    // parte, já enviada ao DP na mesma transação (LUIZ, 17/11/2026)
    const { data, error } = await supabase.rpc(
      "absenteismo_confirmar_e_separar",
      comAbono ? { p_id: id, p_abono_inicio: abonoInicio, p_abono_fim: abonoFim, p_tratamento: tratamento } : { p_id: id },
    );
    if (error) return { error: error.message };
    // até 26/11/2026 a função devolvia só a lista das faltas separadas
    const separados = Array.isArray(data)
      ? { faltas: data as string[], abono: null }
      : ((data ?? {}) as { faltas?: string[] | null; abono?: string | null });
    const faltas = separados.faltas ?? [];
    const abono = separados.abono ?? null;

    const envio = await dispatchComunicadoAbsenteismo(id, "confirmado", userId);
    // os separados nunca tiveram aviso de abertura: saem como "Ausência lançada"
    const envios = await Promise.all([...faltas, ...(abono ? [abono] : [])].map((f) => dispatchComunicadoAbsenteismo(f, "confirmado", userId)));
    const falhou = [envio, ...envios].find((e) => e.status !== "sent") ?? envio;

    revalidar();
    const n = faltas.length;
    const partes = [
      abono && `os dias ${tratamento === "compensacao" ? "compensados" : "abonados"} num lançamento à parte`,
      n && `${n === 1 ? "a falta dos dias" : `${n} lançamentos de falta para os dias`} que o documento não cobre`,
    ].filter(Boolean) as string[];
    return {
      ok: true,
      // sem nada separado, a tela usa a mensagem dela
      message: partes.length ? `Enviado ao DP, com ${partes.join(" e ")}.` : undefined,
      ...avisoDoEnvio(falhou),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * O gestor começou o lançamento com o motivo e fechou sem enviar ao DP: o
 * lançamento ficou em aberto sem aviso nenhum. Manda o de abertura (uma vez).
 */
export async function comunicarAberturaPendente(id: string): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { supabase, userId } = ctx;
    if (!id) return { error: "Lançamento inválido." };
    // a RLS decide se esta pessoa alcança o lançamento (id adivinhado não manda
    // e-mail); alcançar não é agir (a Área de Gente só lê)
    const { data: linha } = await supabase
      .from("absenteismo_lancamentos")
      .select("id, status, created_by, user_id")
      .eq("id", id)
      .maybeSingle();
    if (!linha) return { error: "Lançamento não encontrado." };
    if (!(await ageNoLancamento(ctx, linha))) return { error: SO_LEITURA };
    if (linha.status !== "aberto") return { ok: true };
    const envio = await comunicarAberturaSeFaltar(id, userId);
    revalidar();
    if (!envio) return { ok: true };
    return {
      ok: true,
      message: "A ausência ficou em aberto, e o DP foi avisado. Efetive quando tiver o motivo.",
      ...avisoDoEnvio(envio),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * "Continua ausente" (LUIZ, 17/11/2026): o colaborador segue sem aparecer e sem
 * dar notícia. Os dias se acumulam no MESMO lançamento em aberto (um segundo
 * "não comparecimento" batia no período do primeiro na aprovação) e os
 * destinatários recebem o aviso do novo dia. A guarda mora na RPC.
 */
export async function continuaAusente(id: string, ate: string): Promise<ActionState> {
  try {
    const { supabase, userId } = await actionContext();
    if (!id) return { error: "Lançamento inválido." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ate)) return { error: "Informe até que dia o colaborador segue sem comparecer." };

    const { error } = await supabase.rpc("absenteismo_continua_ausente", { p_id: id, p_ate: ate });
    if (error) return { error: error.message };

    const envio = await dispatchComunicadoAbsenteismo(id, "continua", userId);
    revalidar();
    return {
      ok: true,
      message: envio.status === "sent" ? "Registrado. Os destinatários do comunicado foram avisados." : "Registrado.",
      ...avisoDoEnvio(envio),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Reenviar o comunicado.
 *
 * Sem fila e sem retry automático, esta é a única recuperação quando o provedor
 * está fora do ar ou a lista de destinatários foi corrigida depois do fato.
 */
export async function reenviarComunicado(formData: FormData): Promise<ActionState> {
  try {
    const ctx = await actionContext();
    const { supabase, userId } = ctx;
    const id = String(formData.get("id") ?? "");
    if (!id) return { error: "Lançamento inválido." };

    // A RLS decide se esta pessoa alcança o lançamento; sem isso, um id
    // adivinhado mandaria e-mail sobre gente de outra equipe. E alcançar não é
    // agir: a Área de Gente vê a empresa inteira e não reenvia nada.
    const { data: linha } = await supabase
      .from("absenteismo_lancamentos")
      .select("id, status, created_by, user_id")
      .eq("id", id)
      .maybeSingle();
    if (!linha) return { error: "Lançamento não encontrado." };
    if (!(await ageNoLancamento(ctx, linha))) return { error: SO_LEITURA };
    // o pedido de "desconsidere" já saiu no cancelamento (a tela nem oferece o botão)
    if (linha.status === "cancelado") return { error: "Lançamento cancelado não reenvia comunicado." };

    const envio = await dispatchComunicadoAbsenteismo(id, "reenvio", userId);
    revalidar();
    if (envio.status === "sent") {
      return { ok: true, message: `Comunicado reenviado para ${envio.destinatarios} destinatário(s).` };
    }
    return { ok: true, ...avisoDoEnvio(envio) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * A decisão do DP.
 *
 * A guarda de papel mora na RPC, e não aqui: é ela que grava, e é lá que a
 * verificação precisa estar para valer contra quem chame o PostgREST direto.
 */
export async function decidirAbsenteismo(formData: FormData): Promise<ActionState> {
  try {
    const { supabase, userId } = await actionContext();
    const id = String(formData.get("id") ?? "");
    const aprovar = String(formData.get("aprovar") ?? "") === "1";
    const nota = String(formData.get("nota") ?? "").trim();
    if (!id) return { error: "Lançamento inválido." };
    if (!aprovar && !nota) return { error: "Informe o motivo da reprovação." };

    const { error } = await supabase.rpc("absenteismo_decidir", {
      p_id: id, p_aprovar: aprovar, p_nota: nota || null,
    });
    if (error) return { error: error.message };

    // Fecha o ciclo com quem recebeu o comunicado da abertura. O corpo leva o
    // tipo e o período; nada clínico, nem na aprovação.
    const evento: EventoComunicado = aprovar ? "aprovado" : "reprovado";
    const envio = await dispatchComunicadoAbsenteismo(id, evento, userId);

    revalidarComRv();
    return {
      ok: true,
      message: aprovar ? "Absenteísmo aprovado." : "Lançamento reprovado.",
      ...avisoDoEnvio(envio),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function cancelarAbsenteismo(formData: FormData): Promise<ActionState> {
  try {
    const { supabase, userId } = await actionContext();
    const id = String(formData.get("id") ?? "");
    const nota = String(formData.get("nota") ?? "").trim();
    if (!id) return { error: "Lançamento inválido." };
    if (!nota) return { error: "Informe o motivo do cancelamento." };

    // a situação ANTES de cancelar: só o que estava em aberto pede o e-mail de
    // "desconsidere" (a RLS decide se esta pessoa alcança o lançamento)
    const { data: antes } = await supabase
      .from("absenteismo_lancamentos").select("status").eq("id", id).maybeSingle();

    const { error } = await supabase.rpc("absenteismo_cancelar", { p_id: id, p_nota: nota });
    if (error) return { error: error.message };

    revalidarComRv();

    // Cancelado em aberto (LUIZ, 12/11/2026): a pessoa chegou depois e a
    // ausência não se confirmou. Quem recebeu o comunicado recebe o pedido para
    // desconsiderá-lo; se nenhum comunicado saiu, não há o que desfazer.
    if (antes?.status === "aberto" && (await jaComunicou(id))) {
      const envio = await dispatchComunicadoAbsenteismo(id, "cancelado", userId);
      if (envio.status === "sent") {
        return { ok: true, message: "Lançamento cancelado. Quem recebeu o comunicado recebeu o pedido para desconsiderá-lo." };
      }
      // o "Reenviar comunicado" não serve aqui (o lançamento cancelado não reenvia)
      return {
        ok: true,
        message: "Lançamento cancelado.",
        warning: "Lançamento cancelado, mas o e-mail pedindo para desconsiderar o comunicado não saiu. Avise o DP.",
      };
    }
    // Cancelado depois de aprovado (só owner/admin, LUIZ 03/12/2026): quem
    // recebeu o comunicado e a aprovação recebe o pedido para desconsiderar,
    // com o motivo do cancelamento. Importado sem e-mail não avisa ninguém.
    if (antes?.status === "aprovado" && (await jaComunicou(id))) {
      const envio = await dispatchComunicadoAbsenteismo(id, "cancelado_aprovado", userId);
      if (envio.status === "sent") {
        return { ok: true, message: "Lançamento cancelado. Quem recebeu o comunicado recebeu o pedido para desconsiderá-lo, com o motivo." };
      }
      return {
        ok: true,
        message: "Lançamento cancelado.",
        warning: "Lançamento cancelado, mas o e-mail pedindo para desconsiderar o comunicado não saiu. Avise quem recebeu.",
      };
    }
    return { ok: true, message: "Lançamento cancelado." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Traduz o que o banco recusa.
 *
 * As mensagens das RPCs já saem em português; o que sobra aqui são os checks, a
 * RLS e os índices, que falam em inglês e por nome de constraint.
 */
function mensagemDoLancamento(e: { code?: string; message?: string }): string {
  const msg = e.message ?? "";
  if (msg.includes("absenteismo_do_dia_uk")) {
    return "Já existe um lançamento de ausência para esta pessoa neste dia.";
  }
  if (msg.includes("absenteismo_periodo_cobre_o_dia")) {
    return "O período informado precisa incluir o dia da ausência.";
  }
  if (msg.includes("absenteismo_periodo")) return "O término não pode ser antes do início.";
  if (msg.includes("absenteismo_anexo_quando_o_tipo_exige")) {
    return "Este tipo exige o documento anexado. Para corrigir o anexo, use Trocar arquivo.";
  }
  if (msg.includes("row-level security")) {
    return "Você só lança absenteísmo para quem está na sua equipe.";
  }
  if (msg.includes("absenteismo_lancamentos_absence_id_fkey")) {
    return "Esta ausência veio de um lançamento aprovado. Cancele o lançamento em Absenteísmos.";
  }
  return msg || "Não foi possível salvar.";
}

/**
 * Abonos e compensações (LUIZ, 24 e 27/11/2026): marca (ou desfaz) o "Lançado
 * no ponto" do abono ou da compensação aprovados. Marcam o DP, o Proprietário, o Administrador e a
 * Área de Gente, que aqui age: lançar no ponto é a tarefa desse time, e a marca
 * não muda nada do lançamento. A RPC confere quem é e se o caso é mesmo abono.
 */
export async function marcarAbonoNoPonto(id: string, lancado: boolean): Promise<ActionState> {
  try {
    const { supabase, isDp, isGente } = await actionContext();
    if (!isDp && !isGente) return { error: "Só o DP e a Área de Gente marcam o lançamento no ponto." };
    if (!id) return { error: "Lançamento inválido." };
    const { error } = await supabase.rpc("absenteismo_marcar_ponto", { p_id: id, p_lancado: lancado });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
