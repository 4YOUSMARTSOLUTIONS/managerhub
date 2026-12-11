import { requireContext } from "@/lib/tenant";
import { exigirTelaBase } from "@/lib/module-gate";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { DiretorioPessoas } from "@/components/pessoas/DiretorioPessoas";
import type { PessoaDoDiretorio } from "@/lib/pessoas";

/**
 * Pessoas (LUIZ, 09/12/2026): o diretório de quem é quem, a empresa toda
 * (como o Feed, sem o seletor de unidade). Todos veem, o Operacional
 * inclusive. E-mail só o corporativo; o resto fica no perfil.
 */
export default async function PessoasPage() {
  await exigirTelaBase("pessoas");
  const { tenant } = await requireContext();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pessoas_diretorio", { p_tenant: tenant.id });
  const pessoas = ((data ?? []) as unknown as PessoaDoDiretorio[]).map((p) => ({ ...p, unidades: p.unidades ?? [] }));

  return (
    <div>
      <PageHeader title="Colaboradores" subtitle="Quem é quem na empresa: cargo, setor e como falar com cada um" />
      {error ? (
        <div className="card" style={{ padding: "0.8rem 1rem", fontSize: "0.85rem", color: "var(--mh-danger)" }}>
          Não foi possível carregar as pessoas: {error.message}
        </div>
      ) : (
        <DiretorioPessoas pessoas={pessoas} />
      )}
    </div>
  );
}
