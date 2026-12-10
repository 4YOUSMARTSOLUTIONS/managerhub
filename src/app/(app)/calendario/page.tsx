import { requireContext, effectiveUnitFilter } from "@/lib/tenant";
import { exigirTelaBase } from "@/lib/module-gate";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { PageHeader } from "@/components/ui/PageHeader";
import { CalendarioEmpresa } from "@/components/calendario/CalendarioEmpresa";
import { janelaDoMes, type DadosDoPeriodo } from "@/lib/calendario";

/**
 * Calendário da empresa (LUIZ, 10/12/2026): eventos e datas importantes, no
 * lugar da planilha "CALENDÁRIO ANUAL". Todos veem (o Operacional inclusive);
 * cadastra quem é da hierarquia Supervisão para cima. O seletor de unidade do
 * topo recorta: evento sem unidade é de todas.
 */
export default async function CalendarioPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await exigirTelaBase("calendario");
  const { tenant, unitScope } = await requireContext();
  const supabase = await createClient();

  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  // ?mes=AAAA-MM abre direto num mês (o link do aviso da véspera abre o mês de hoje)
  const pedido = (await searchParams).mes;
  const mes = pedido && /^\d{4}-(0[1-9]|1[0-2])$/.test(pedido) ? pedido : hoje.slice(0, 7);
  const [ano, m] = [Number(mes.slice(0, 4)), Number(mes.slice(5, 7))];
  const { de, ate } = janelaDoMes(ano, m);

  const { data, error } = await supabase.rpc("calendario_periodo", { p_tenant: tenant.id, p_de: de, p_ate: ate });
  const dados = (data ?? { pode_cadastrar: false, eventos: [], feriados: [], turmas: [], reunioes: [] }) as unknown as DadosDoPeriodo;

  // quem pode cadastrar escolhe o responsável entre os ativos
  const pessoas = dados.pode_cadastrar
    ? ((await fetchAll(() => supabase
        .from("memberships")
        .select("user_id, profiles!memberships_user_id_fkey(full_name)")
        .eq("tenant_id", tenant.id)
        .eq("is_active", true)
        .order("id"))).data ?? [])
        .map((r) => ({ id: r.user_id, name: (r.profiles as unknown as { full_name: string | null } | null)?.full_name ?? "" }))
        .filter((p) => p.name)
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    : [];

  return (
    <div>
      <PageHeader title="Calendário" subtitle="Eventos e datas importantes da empresa" />
      {error ? (
        <div className="card" style={{ padding: "0.8rem 1rem", fontSize: "0.85rem", color: "var(--mh-danger)" }}>
          Não foi possível carregar o calendário: {error.message}
        </div>
      ) : (
        <CalendarioEmpresa
          key={mes}
          hoje={hoje}
          mesInicial={mes}
          inicial={dados}
          unidades={effectiveUnitFilter(unitScope)}
          todasUnidades={unitScope.todas}
          pessoas={pessoas}
        />
      )}
    </div>
  );
}
