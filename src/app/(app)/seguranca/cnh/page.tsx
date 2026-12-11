import { requireContext, effectiveUnitFilter } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { moduleGate } from "@/lib/module-gate";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { CnhToxicologicoManager } from "@/components/seguranca/CnhToxicologicoManager";
import type { Painel } from "@/lib/seg-documentos";

/**
 * CNH e toxicológico (LUIZ, 11/12/2026). Segurança, DP e owner/admin veem a
 * empresa (com o número da CNH) e registram; o gestor vê a situação da cadeia.
 * Quem pode o quê é o banco que decide (seg_docs_painel); a unidade vem só do
 * seletor do topo.
 */
export default async function CnhPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const gate = await moduleGate("seg_cnh");
  if (gate) return gate;

  const [{ tenant, unitScope }, { aba }] = await Promise.all([requireContext(), searchParams]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("seg_docs_painel", { p_tenant: tenant.id, p_unit_ids: effectiveUnitFilter(unitScope) });

  return (
    <div>
      <PageHeader
        title="CNH e toxicológico"
        subtitle="Validade da CNH e do exame toxicológico de quem conduz veículo, com avisos antes de vencer."
      />
      {error || !data ? (
        <EmptyState
          title="Nada para mostrar aqui"
          description="Esta tela é da Equipe de Segurança, do departamento pessoal e dos gestores. Para ver a sua CNH, abra Minha CNH em Meu perfil."
        />
      ) : (
        <CnhToxicologicoManager painel={data as unknown as Painel} abaInicial={aba} />
      )}
    </div>
  );
}
