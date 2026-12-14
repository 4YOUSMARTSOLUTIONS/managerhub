"use server";

import { revalidatePath } from "next/cache";
import { actionContext } from "./context";

/**
 * Transferência de ações em lote (LUIZ, 14/12/2026). Quem pode é conferido no
 * banco, em cada função: administrador e proprietário.
 */

export type PessoaParaTransferir = {
  id: string;
  nome: string;
  matricula: string | null;
  /** false = saiu da empresa e ainda tem ação aberta */
  ativo: boolean;
  responsavel: number;
  solicitante: number;
  /** o gestor imediato, quando está ativo */
  gestor: string | null;
};

export type AcaoParaTransferir = {
  /** como responsável, a demanda; como solicitante, a ação */
  id: string;
  numero: string;
  titulo: string;
  prazo: string | null;
  /** a conclusão já foi enviada e espera a aprovação do solicitante */
  enviada: boolean;
  /** o outro lado: o solicitante ou os responsáveis */
  outro: string | null;
};
export type AcoesParaTransferir = { responsavel: AcaoParaTransferir[]; solicitante: AcaoParaTransferir[] };

export async function pessoasParaTransferir(): Promise<{ pessoas?: PessoaParaTransferir[]; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { data, error } = await supabase.rpc("acoes_transferir_pessoas", { p_tenant: tenantId });
    if (error) return { error: error.message };
    return { pessoas: (data ?? []) as unknown as PessoaParaTransferir[] };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function acoesParaTransferir(de: string): Promise<{ lista?: AcoesParaTransferir; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { data, error } = await supabase.rpc("acoes_transferir_lista", { p_tenant: tenantId, p_de: de });
    if (error) return { error: error.message };
    return { lista: data as unknown as AcoesParaTransferir };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function transferirAcoes(input: {
  de: string; para: string; demandas: string[]; acoes: string[]; motivo: string;
}): Promise<{ responsavel?: number; solicitante?: number; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { data, error } = await supabase.rpc("acoes_transferir", {
      p_tenant: tenantId, p_de: input.de, p_para: input.para,
      p_demandas: input.demandas, p_acoes: input.acoes, p_motivo: input.motivo.trim() || null,
    });
    if (error) return { error: error.message };
    revalidatePath("/acoes");
    revalidatePath("/dashboard");
    return data as unknown as { responsavel: number; solicitante: number };
  } catch (e) { return { error: (e as Error).message }; }
}
