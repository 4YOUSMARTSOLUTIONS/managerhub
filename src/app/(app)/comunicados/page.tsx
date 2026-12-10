import { requireContext } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { exigirTelaBase } from "@/lib/module-gate";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { PageHeader } from "@/components/ui/PageHeader";
import { ComunicadosManager } from "@/components/comunicados/ComunicadosManager";
import type { ComunicadoDaGestao, ComunicadoRecebido, StatusComunicado } from "@/lib/comunicados";
import type { OpcoesPublico } from "@/lib/formularios";

/**
 * Comunicados (LUIZ, 04/12/2026).
 *
 * Todo mundo vê os que recebeu, para reler. O proprietário e o administrador
 * também escrevem, enviam, corrigem, retiram e acompanham quem viu. A leitura
 * é pela RLS: quem gere vê todos da empresa; quem recebeu, os enviados e não
 * retirados. `?abrir=<id>` abre um comunicado (aviso do celular, e-mail).
 */
export default async function ComunicadosPage({ searchParams }: { searchParams: Promise<{ abrir?: string }> }) {
  await exigirTelaBase("comunicados");
  const { tenant, user, role, enviaComunicados } = await requireContext();
  const supabase = await createClient();
  // a marca "Envia comunicados" (10/12/2026) gere como o administrador; o banco confere
  const gere = role === "owner" || role === "admin" || enviaComunicados;
  const { abrir } = await searchParams;

  type RecebidoDb = { comunicado_id: string; visto_em: string | null; comunicados: { titulo: string; enviado_em: string | null; status: string } };
  const [{ data: meus }, gestaoDb] = await Promise.all([
    supabase.from("comunicado_destinatarios")
      .select("comunicado_id, visto_em, comunicados!inner(titulo, enviado_em, status)")
      .eq("user_id", user.id).eq("tenant_id", tenant.id).eq("comunicados.status", "enviado"),
    gere
      ? Promise.all([
          fetchAll(() => supabase.from("comunicados").select("*").eq("tenant_id", tenant.id).order("created_at", { ascending: false }).order("id")),
          supabase.rpc("comunicados_painel", { p_tenant: tenant.id }),
          supabase.rpc("formulario_opcoes_publico"),
        ])
      : Promise.resolve(null),
  ]);

  const recebidos: ComunicadoRecebido[] = ((meus ?? []) as unknown as RecebidoDb[])
    .map((d) => ({ id: d.comunicado_id, titulo: d.comunicados.titulo, enviadoEm: d.comunicados.enviado_em, vistoEm: d.visto_em }))
    .sort((a, b) => (b.enviadoEm ?? "").localeCompare(a.enviadoEm ?? ""));

  let gestao: { comunicados: ComunicadoDaGestao[]; opcoes: OpcoesPublico; nomes: Record<string, string> } | null = null;
  if (gestaoDb) {
    const [{ data: linhas }, { data: painel }, { data: opcoes }] = gestaoDb;
    const totais = new Map((painel ?? []).map((p) => [p.comunicado_id, p]));
    const comunicados: ComunicadoDaGestao[] = (linhas ?? []).map((c) => {
      const t = totais.get(c.id);
      return {
        id: c.id, titulo: c.titulo, texto: c.texto, banner_path: c.banner_path,
        banner_ate: c.banner_ate, banner_some_visto: c.banner_some_visto,
        botao_rotulo: c.botao_rotulo, botao_destino: c.botao_destino,
        destaque: c.destaque, por_email: c.por_email,
        publico_todos: c.publico_todos, publico_niveis: c.publico_niveis, publico_cargos: c.publico_cargos,
        publico_pessoas: c.publico_pessoas, unidades: c.unidades,
        status: c.status as StatusComunicado,
        enviadoEm: c.enviado_em, enviadoPor: c.enviado_por, editadoEm: c.editado_em, retiradoEm: c.retirado_em,
        criadoEm: c.created_at,
        destinatarios: t?.destinatarios ?? 0, vistos: t?.vistos ?? 0, emails: t?.emails ?? 0,
      };
    });
    const op = (opcoes as unknown as OpcoesPublico | null) ?? { niveis: [], cargos: [], unidades: [], pessoas: [] };
    const nomes = Object.fromEntries(op.pessoas.map((p) => [p.id, p.nome]));
    gestao = { comunicados, opcoes: op, nomes };
  }

  return (
    <div>
      <PageHeader
        title="Comunicados"
        subtitle={gere ? "Escreva, envie e acompanhe os comunicados da empresa." : "Os comunicados que você recebeu."}
      />
      <ComunicadosManager recebidos={recebidos} gestao={gestao} abrirInicial={abrir && /^[0-9a-f-]{36}$/i.test(abrir) ? abrir : null} />
    </div>
  );
}
