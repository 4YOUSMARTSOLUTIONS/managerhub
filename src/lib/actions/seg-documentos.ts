"use server";

import { revalidatePath } from "next/cache";
import { actionContext, actionContextLeitura } from "./context";
import { createServiceClient } from "@/lib/supabase/admin";
import { arquivoDoFormulario } from "@/lib/receber-arquivos";
import { lerCnhNaOpenAI, MIMES_LEITURA_CNH } from "@/lib/cnh-ia";
import { CATEGORIAS_CNH, dataIso, diasEntre, numeroDaCnh, numeroDaCnhValido, validadeCoerente, type CategoriaMinima } from "@/lib/seg-documentos";

/**
 * CNH e toxicológico (LUIZ, 11/12/2026). Tudo pelas RPCs seg_* (as tabelas não
 * têm grant): quem gere (Segurança, DP, owner/admin) registra e configura; o
 * gestor só lê a cadeia; o colaborador vê a própria e envia o PDF da CNH.
 */

const BUCKET = "seg-documentos";
const TAMANHO_MAX = 10 * 1024 * 1024;
const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");
const dataOuNulo = (v: string | null | undefined) => (v ? dataIso(v) : null);

function revalidar() {
  revalidatePath("/seguranca/cnh");
  revalidatePath("/minha-cnh");
}

// ----------------------------------------------------------------- registro

export async function salvarCnh(input: {
  userId: string; numero: string; categoria: string; expedicao: string; vencimento: string;
}): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const vencimento = dataOuNulo(input.vencimento);
    if (!vencimento) return { error: "Informe o vencimento da CNH." };
    const { error } = await supabase.rpc("seg_cnh_salvar", {
      p_tenant: tenantId, p_user: input.userId, p_numero: input.numero.trim() || null,
      p_categoria: input.categoria.trim() || null, p_expedicao: dataOuNulo(input.expedicao), p_vencimento: vencimento,
    });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function salvarToxicologico(input: {
  userId: string; dataExame: string; vencimento: string;
}): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const dataExame = dataOuNulo(input.dataExame);
    const vencimento = dataOuNulo(input.vencimento);
    if (!dataExame && !vencimento) return { error: "Informe a data do exame ou o vencimento." };
    const { error } = await supabase.rpc("seg_toxicologico_salvar", {
      p_tenant: tenantId, p_user: input.userId, p_data_exame: dataExame, p_vencimento: vencimento,
    });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export type ItemDoHistorico = {
  tipo: "cnh" | "toxicologico";
  antes: Record<string, string | null> | null;
  depois: Record<string, string | null> | null;
  origem: string;
  por: string | null;
  em: string;
};

export async function historicoDaPessoa(userId: string): Promise<{ data?: ItemDoHistorico[]; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("seg_docs_historico_da_pessoa", { p_tenant: tenantId, p_user: userId });
    if (error) return { error: error.message };
    return { data: (data ?? []) as unknown as ItemDoHistorico[] };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

// --------------------------------------------------------------- parâmetros

export type FuncaoDoParametro = {
  funcao: string;
  ativos: number;
  exige_cnh: boolean;
  categoria_minima: CategoriaMinima | null;
  exige_toxicologico: boolean;
};

export async function listarFuncoes(): Promise<{ data?: FuncaoDoParametro[]; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("seg_doc_funcoes_listar", { p_tenant: tenantId });
    if (error) return { error: error.message };
    return { data: (data ?? []) as unknown as FuncaoDoParametro[] };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function salvarFuncao(input: {
  funcao: string; exigeCnh: boolean; categoriaMinima: string | null; exigeToxicologico: boolean;
}): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { error } = await supabase.rpc("seg_doc_funcao_salvar", {
      p_tenant: tenantId, p_funcao: input.funcao, p_exige_cnh: input.exigeCnh,
      p_categoria_minima: input.exigeCnh ? input.categoriaMinima : null, p_exige_toxicologico: input.exigeToxicologico,
    });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function ligarAvisos(ligado: boolean): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { error } = await supabase.rpc("seg_docs_avisos_ligar", { p_tenant: tenantId, p_ligado: ligado });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** quem recebe o resumo semanal: a Equipe de Segurança sempre, mais os níveis marcados */
export type ParametrosDoResumo = {
  avisos_desde: string | null;
  equipe_seguranca: number;
  niveis: { id: string; nome: string; ativos: number; recebe: boolean }[];
};

export async function lerResumo(): Promise<{ data?: ParametrosDoResumo; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("seg_docs_resumo_ler", { p_tenant: tenantId });
    if (error) return { error: error.message };
    return { data: data as unknown as ParametrosDoResumo };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function salvarResumo(niveis: string[]): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContext();
    const { error } = await supabase.rpc("seg_docs_resumo_salvar", { p_tenant: tenantId, p_niveis: niveis });
    if (error) return { error: error.message };
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

// ------------------------------------------------------- envios do colaborador

export type EnvioParaConferir = {
  id: string;
  user_id: string;
  nome: string;
  matricula: string | null;
  arquivo_nome: string | null;
  lido: LidoGuardado | null;
  motivo: string | null;
  criado_em: string;
  atual: { numero: string | null; categoria: string | null; expedicao: string | null; vencimento: string | null } | null;
};

/** o que a leitura guardou (o CPF não: só se conferiu ou não) */
export type LidoGuardado = {
  nome: string | null;
  numero: string | null;
  categoria: string | null;
  validade: string | null;
  emissao: string | null;
  cpf_confere: boolean | null;
  incertos: string[];
};

export async function enviosParaConferir(): Promise<{ data?: EnvioParaConferir[]; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data, error } = await supabase.rpc("seg_cnh_envios_para_conferir", { p_tenant: tenantId });
    if (error) return { error: error.message };
    return { data: (data ?? []) as unknown as EnvioParaConferir[] };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

export async function resolverEnvio(input: {
  envioId: string; aplicar: boolean; numero: string; categoria: string; expedicao: string; vencimento: string; motivo: string;
}): Promise<{ ok?: true; error?: string }> {
  try {
    const { supabase } = await actionContext();
    const { error } = await supabase.rpc("seg_cnh_envio_resolver", {
      p_envio: input.envioId, p_aplicar: input.aplicar,
      p_numero: input.numero.trim() || null, p_categoria: input.categoria.trim() || null,
      p_expedicao: dataOuNulo(input.expedicao), p_vencimento: dataOuNulo(input.vencimento),
      p_motivo: input.motivo.trim() || null,
    });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/** endereço assinado (5 min) do arquivo de um envio: a RPC confere quem gere ou o dono */
export async function urlDoArquivoDoEnvio(envioId: string): Promise<{ url?: string; error?: string }> {
  try {
    const { supabase } = await actionContextLeitura();
    const { data: caminho, error } = await supabase.rpc("seg_cnh_envio_arquivo", { p_envio: envioId });
    if (error) return { error: error.message };
    if (!caminho) return { error: "Arquivo não encontrado." };
    const { data, error: e2 } = await createServiceClient().storage.from(BUCKET).createSignedUrl(caminho as string, 300);
    if (e2 || !data) return { error: "Não foi possível abrir o arquivo." };
    return { url: data.signedUrl };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * Endereço assinado (5 min) do PDF da CNH que está valendo (o que o colaborador
 * enviou). A RPC deixa quem gere e o próprio; o gestor não (o PDF traz número e CPF).
 */
export async function urlDoArquivoDaCnh(userId: string): Promise<{ url?: string; error?: string }> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data: caminho, error } = await supabase.rpc("seg_cnh_arquivo", { p_tenant: tenantId, p_user: userId });
    if (error) return { error: error.message };
    if (!caminho) return { error: "Não há arquivo para esta CNH." };
    const { data, error: e2 } = await createServiceClient().storage.from(BUCKET).createSignedUrl(caminho as string, 300);
    if (e2 || !data) return { error: "Não foi possível abrir o arquivo." };
    return { url: data.signedUrl };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

// ------------------------------------------------------------------ Minha CNH

export type MinhaCnh = {
  hoje: string;
  funcao: string | null;
  exige_cnh: boolean;
  categoria_minima: CategoriaMinima | null;
  exige_toxicologico: boolean;
  cnh: { numero: string | null; categoria: string | null; expedicao: string | null; vencimento: string | null; origem: string; atualizado_em: string; tem_arquivo?: boolean } | null;
  toxicologico: { data_exame: string | null; vencimento: string; origem: string; atualizado_em: string } | null;
  ultimo_envio: {
    id: string;
    /** "leitura": lida pela IA, esperando o colaborador conferir e confirmar */
    status: "leitura" | "aplicado" | "conferencia" | "recusado";
    motivo: string | null; criado_em: string; resolvido_em: string | null;
    /** só na leitura que espera a confirmação (até 24 horas) */
    lido?: LidoGuardado | null;
  } | null;
};

export async function getMinhaCnh(): Promise<MinhaCnh | null> {
  try {
    const { supabase, tenantId } = await actionContextLeitura();
    const { data } = await supabase.rpc("seg_doc_minha", { p_tenant: tenantId });
    return (data ?? null) as unknown as MinhaCnh | null;
  } catch {
    return null;
  }
}

/** O que a tela mostra para o colaborador conferir (nulo = a IA não leu com certeza). */
export type DadosParaConferir = {
  nome: string | null;
  numero: string | null;
  categoria: string | null;
  emissao: string | null;
  validade: string | null;
  incertos: string[];
};

export type ResultadoDoEnvio = {
  /** "leitura": confira e confirme; "conferencia": foi para a Segurança */
  status?: "leitura" | "conferencia";
  envioId?: string;
  lido?: DadosParaConferir;
  /** o que mandou para a conferência, em linguagem de gente */
  motivos?: string[];
  error?: string;
};

/**
 * O colaborador manda o PDF da CNH digital (só PDF: foto não é aceita). A IA lê
 * com três leitores e o resultado volta para ele CONFERIR e corrigir antes de
 * gravar (LUIZ, 18/12/2026): a validade libera ou bloqueia a pessoa para
 * dirigir e nunca pode ficar errada. Nada entra no cadastro aqui; quem grava é
 * `confirmarMinhaCnh`.
 *
 * Vai para a conferência da Segurança, com o arquivo, só o que não dá para o
 * colaborador resolver: a leitura que falhou de vez e o CPF que não deu para
 * conferir contra o cadastro. CPF de outra pessoa é recusado.
 */
export async function enviarMinhaCnh(fd: FormData): Promise<ResultadoDoEnvio> {
  try {
    const ctx = await actionContext();
    const arquivo = await arquivoDoFormulario(fd, "arquivo", ctx.userId);
    if (!arquivo || arquivo.size === 0) return { error: "Escolha o PDF da CNH digital." };
    if (arquivo.size > TAMANHO_MAX) return { error: "O arquivo passa de 10 MB." };
    const tipo = arquivo.type || (/\.pdf$/i.test(arquivo.name) ? "application/pdf" : "");
    if (!MIMES_LEITURA_CNH.includes(tipo)) {
      return { error: "Foto não é aceita. Envie o PDF exportado do app CNH do Brasil: abra a sua CNH no app e toque em Exportar, em PDF." };
    }
    const bytes = await arquivo.arrayBuffer();

    const leitura = await lerCnhNaOpenAI({ bytes, tipo, nome: arquivo.name });
    const lida = leitura.data ?? null;
    if (lida?.ehCnh === false) {
      return { error: "O arquivo enviado não parece ser uma CNH. No app CNH do Brasil, exporte a sua CNH em PDF e envie aqui." };
    }

    const { data: pessoal } = await ctx.supabase.rpc("meu_perfil_pessoal").maybeSingle();
    const cpfDoCadastro = (pessoal?.cpf ?? "").replace(/\D/g, "");
    if (lida?.cpf && cpfDoCadastro && lida.cpf !== cpfDoCadastro) {
      return { error: "O CPF desta CNH não é o seu. Envie a sua própria CNH." };
    }

    const motivos: string[] = [];
    if (!lida) motivos.push("a leitura automática não funcionou agora");
    else if (!lida.cpf) motivos.push("o CPF não foi lido com certeza");
    else if (!cpfDoCadastro) motivos.push("o seu cadastro está sem CPF para comparar");
    const status: "leitura" | "conferencia" = motivos.length > 0 ? "conferencia" : "leitura";

    // o arquivo fica guardado nos dois casos: a Segurança e o histórico abrem ele
    const ext = tipo === "application/pdf" ? "pdf" : tipo.split("/")[1] ?? "jpg";
    const caminho = `${ctx.tenantId}/${ctx.userId}/${crypto.randomUUID()}.${ext}`;
    const admin = createServiceClient();
    const { error: erroUpload } = await admin.storage.from(BUCKET).upload(caminho, new Uint8Array(bytes), { contentType: tipo });
    if (erroUpload) return { error: "Não foi possível guardar o arquivo. Tente de novo." };

    // o número só vale se fechar os dígitos verificadores; senão o colaborador digita
    const numero = lida?.numero && numeroDaCnhValido(lida.numero) ? lida.numero : null;
    const guardado: LidoGuardado | null = lida
      ? {
          nome: lida.nome, numero, categoria: lida.categoria, validade: lida.validade, emissao: lida.emissao,
          cpf_confere: lida.cpf && cpfDoCadastro ? lida.cpf === cpfDoCadastro : null, incertos: lida.incertos,
        }
      : null;
    const { data: envioId, error } = await admin.rpc("seg_cnh_envio_registrar", {
      p_tenant: ctx.tenantId, p_user: ctx.userId, p_arquivo: caminho, p_arquivo_nome: arquivo.name.slice(0, 120),
      p_lido: guardado as unknown as never, p_status: status,
      p_motivo: motivos.length ? `Para conferir: ${motivos.join("; ")}.` : null,
      p_numero: null, p_categoria: null, p_expedicao: null, p_vencimento: null,
    });
    if (error) {
      await admin.storage.from(BUCKET).remove([caminho]);
      return { error: error.message };
    }
    revalidar();
    if (status === "conferencia") return { status, motivos };
    return {
      status, envioId: envioId as unknown as string,
      lido: {
        nome: guardado?.nome ?? null, numero, categoria: guardado?.categoria ?? null,
        emissao: guardado?.emissao ?? null, validade: guardado?.validade ?? null, incertos: guardado?.incertos ?? [],
      },
    };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

/**
 * O colaborador conferiu, corrigiu se precisou e confirmou (18/12/2026). As
 * regras são as mesmas no banco (`seg_cnh_envio_confirmar`); aqui elas voltam
 * em português claro. O que ele mudou em relação à leitura o banco calcula e
 * guarda no envio e no histórico, com o valor que a IA tinha lido.
 */
export async function confirmarMinhaCnh(input: {
  envioId: string; numero: string; categoria: string; emissao: string; validade: string;
}): Promise<{ ok?: true; vencida?: boolean; error?: string }> {
  try {
    const ctx = await actionContext();
    const numero = numeroDaCnh(input.numero);
    if (!numero || !numeroDaCnhValido(numero)) {
      return { error: "O número de registro não confere. Confira os 11 dígitos do Nº REGISTRO na sua CNH." };
    }
    const categoria = (input.categoria ?? "").toUpperCase().trim();
    if (!(CATEGORIAS_CNH as readonly string[]).includes(categoria)) return { error: "Escolha a categoria da sua CNH." };
    const emissao = dataOuNulo(input.emissao);
    const validade = dataOuNulo(input.validade);
    if (!emissao) return { error: "Informe a data de emissão da sua CNH." };
    if (!validade) return { error: "Informe a validade da sua CNH." };
    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    if (emissao > hoje) return { error: "A data de emissão não pode ser depois de hoje. Confira na sua CNH." };
    if (!validadeCoerente(emissao, validade)) {
      return { error: validade <= emissao
        ? "A validade precisa ser depois da data de emissão. Confira as duas datas na sua CNH."
        : "A validade passa de 10 anos depois da emissão, o que não existe. Confira as duas datas na sua CNH." };
    }

    // o banco confere que o envio é desta pessoa e ainda espera a confirmação,
    // e calcula ele mesmo o que foi corrigido em relação à leitura
    const { error } = await createServiceClient().rpc("seg_cnh_envio_confirmar", {
      p_envio: input.envioId, p_user: ctx.userId, p_numero: numero, p_categoria: categoria,
      p_expedicao: emissao, p_vencimento: validade,
    });
    if (error) return { error: error.message };
    revalidar();
    return { ok: true, vencida: diasEntre(hoje, validade) < 0 };
  } catch (e) {
    return { error: mensagem(e) };
  }
}

// --------------------------------------------------------------- importação

export type LinhaDeCnhImportada = {
  unidade: string; matricula: string; numero: string; categoria: string; expedicao: string | null; vencimento: string | null;
};
export type ResultadoDaImportacaoDeCnh = {
  novas: number; atualizadas: number; iguais: number; mantidas: number; sem_vinculo: number; invalidas: number;
};

/** as CNHs do arquivo do Domínio, depois da importação dos colaboradores (ou na prévia, com simular) */
export async function importarCnhDoDominio(
  linhas: LinhaDeCnhImportada[], simular: boolean,
): Promise<{ data?: ResultadoDaImportacaoDeCnh; error?: string }> {
  try {
    const { supabase, tenantId } = simular ? await actionContextLeitura() : await actionContext();
    if (linhas.length === 0) return { data: { novas: 0, atualizadas: 0, iguais: 0, mantidas: 0, sem_vinculo: 0, invalidas: 0 } };
    const { data, error } = await supabase.rpc("seg_cnh_importar", {
      p_tenant: tenantId, p_linhas: linhas as unknown as never, p_simular: simular,
    });
    if (error) return { error: error.message };
    if (!simular) revalidar();
    return { data: data as unknown as ResultadoDaImportacaoDeCnh };
  } catch (e) {
    return { error: mensagem(e) };
  }
}
