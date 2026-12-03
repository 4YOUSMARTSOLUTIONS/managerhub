"use server";

import { revalidatePath } from "next/cache";
import { adminActionContext } from "./context";
import type { ActionState } from "./types";

// Gravação é de owner/admin, nos dois lugares: `holidays_admin_write` na RLS e
// `adminActionContext` aqui. O `manager` saiu da policy quando o Gerencial
// passou a entrar em /configuracoes só para ler.
const JA_EXISTE = "Já existe um feriado nesta data para essa unidade. Edite o que já está na lista.";

export async function createHoliday(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { supabase, tenantId } = await adminActionContext();
    const id = String(formData.get("id") ?? "").trim();
    const day = String(formData.get("day") ?? "").trim();
    const name = String(formData.get("name") ?? "").trim();
    const tipo = formData.get("tipo") === "nao_trabalhado" ? "nao_trabalhado" : "feriado";
    // vazio = todas as unidades; a unidade de outra empresa o banco recusa
    const unit_id = String(formData.get("unit_id") ?? "").trim() || null;
    if (!day) return { error: "Informe a data." };
    if (!name) return { error: "Informe o nome." };

    // a mesma data pode ser feriado de uma unidade e não da outra: a edição é pelo id
    const { error } = id
      ? await supabase.from("holidays").update({ name, tipo, unit_id }).eq("id", id).eq("tenant_id", tenantId)
      : await supabase.from("holidays").upsert({ tenant_id: tenantId, day, name, tipo, unit_id }, { onConflict: "tenant_id,day,unit_id" });
    if (error) return { error: error.code === "23505" ? JA_EXISTE : error.message };

    revalidatePath("/configuracoes");
    revalidatePath("/salas");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function deleteHoliday(formData: FormData): Promise<void> {
  const { supabase } = await adminActionContext();
  await supabase.from("holidays").delete().eq("id", String(formData.get("id")));
  revalidatePath("/configuracoes");
  revalidatePath("/salas");
}

export type HolidayImportRow = {
  day: string; name: string; tipo: "feriado" | "nao_trabalhado";
  /** nome da unidade; vazio = todas */
  unidade?: string;
};

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** Importação em lote (planilha .xlsx). O parse do arquivo é feito no cliente;
 *  aqui só validamos e gravamos (upsert por data). */
export async function importHolidays(
  rows: HolidayImportRow[],
): Promise<{ imported: number; skipped: number; error?: string }> {
  try {
    const { supabase, tenantId } = await adminActionContext();
    const { data: unidades } = await supabase.from("units").select("id, name").eq("tenant_id", tenantId);
    const unidadePorNome = new Map((unidades ?? []).map((u) => [semAcento(u.name), u.id]));
    const seen = new Set<string>();
    const desconhecidas = new Set<string>();
    const valid: { tenant_id: string; day: string; name: string; tipo: "feriado" | "nao_trabalhado"; unit_id: string | null }[] = [];
    for (const r of rows ?? []) {
      const day = String(r?.day ?? "").trim();
      const name = String(r?.name ?? "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !name) continue;
      const nomeUnidade = String(r?.unidade ?? "").trim();
      const todas = !nomeUnidade || /^todas/.test(semAcento(nomeUnidade));
      const unit_id = todas ? null : unidadePorNome.get(semAcento(nomeUnidade)) ?? undefined;
      if (unit_id === undefined) { desconhecidas.add(nomeUnidade); continue; }
      const chave = `${day}:${unit_id ?? ""}`;
      if (seen.has(chave)) continue;
      seen.add(chave);
      valid.push({ tenant_id: tenantId, day, name, tipo: r?.tipo === "nao_trabalhado" ? "nao_trabalhado" : "feriado", unit_id });
    }
    const skipped = (rows?.length ?? 0) - valid.length;
    const aviso = desconhecidas.size > 0
      ? `Unidade não encontrada: ${[...desconhecidas].join(", ")}. Use o nome como está em Configurações, ou deixe em branco para todas.`
      : undefined;
    if (valid.length === 0) return { imported: 0, skipped, error: aviso ?? "Nenhuma linha válida. Verifique as colunas Data e Nome." };

    const { error } = await supabase.from("holidays").upsert(valid, { onConflict: "tenant_id,day,unit_id" });
    if (error) return { imported: 0, skipped, error: error.message };

    revalidatePath("/configuracoes");
    revalidatePath("/salas");
    return { imported: valid.length, skipped, error: aviso };
  } catch (e) {
    return { imported: 0, skipped: 0, error: (e as Error).message };
  }
}
