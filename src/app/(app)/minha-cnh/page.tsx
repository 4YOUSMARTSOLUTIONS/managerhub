import { requireContext } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { MinhaCnhView } from "@/components/seguranca/MinhaCnhView";
import type { MinhaCnh } from "@/lib/actions/seg-documentos";

/**
 * Minha CNH (LUIZ, 11/12/2026): a própria CNH e o próprio toxicológico, e o
 * envio do PDF da CNH digital. Fora do menu e do acesso por nível: todo mundo
 * chega aqui pelo aviso do celular ou por Meu perfil.
 */
export default async function MinhaCnhPage() {
  const { tenant, user } = await requireContext();
  const supabase = await createClient();
  const { data } = await supabase.rpc("seg_doc_minha", { p_tenant: tenant.id });
  return (
    <div>
      <PageHeader title="Minha CNH" subtitle="A validade da sua CNH e do seu exame toxicológico." />
      <MinhaCnhView minha={(data ?? null) as unknown as MinhaCnh | null} userId={user.id} />
    </div>
  );
}
