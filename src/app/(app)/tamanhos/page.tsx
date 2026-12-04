import { requireContext, effectiveUnitFilter } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { exigirTelaBase } from "@/lib/module-gate";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { alcanceDeTamanhos } from "@/lib/tamanhos-alcance";
import { ordenarPecas } from "@/lib/tamanhos";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { TamanhosManager, type PessoaComTamanhos } from "@/components/TamanhosManager";

/**
 * Tamanhos de uniforme e EPI (LUIZ, 04/12/2026): a relação de todos, para a
 * compra e a entrega.
 *
 * Quem vê (decisão do LUIZ): DP, proprietário, administrador, Equipe de
 * Segurança e Gerencial veem a empresa; o gestor, a própria cadeia. O DP também
 * preenche ou corrige no lugar da pessoa. A regra de alcance é a mesma das
 * actions (`alcanceDeTamanhos`); a leitura usa o service client depois dela,
 * porque a RLS das tabelas abre só os tamanhos da própria pessoa.
 *
 * A unidade vem só do seletor do topo, pela unidade da pessoa. Quem não tem
 * unidade nenhuma continua aparecendo.
 */
export default async function TamanhosPage() {
  await exigirTelaBase("tamanhos");
  const { tenant, user, role, isDp, isSeguranca, unitScope } = await requireContext();
  const supabase = await createClient();
  const admin = createServiceClient();

  const alcance = await alcanceDeTamanhos(supabase, tenant.id, { userId: user.id, role, isDp, isSeguranca });
  if (!alcance.empresa && alcance.ids.size === 0) {
    return (
      <div>
        <PageHeader title="Tamanhos" subtitle="Tamanhos de uniforme e EPI dos colaboradores." />
        <EmptyState
          title="Nada para mostrar aqui"
          description="Esta relação é do departamento pessoal, da Equipe de Segurança, do Gerencial e dos gestores. Para informar os seus tamanhos, use Meus tamanhos, no menu do seu usuário."
        />
      </div>
    );
  }

  type VinculoDb = {
    id: string; user_id: string; employee_code: string | null;
    department_id: string | null; position_id: string | null;
    profiles: { full_name: string | null } | null;
  };
  const [{ data: vinculosDb }, { data: setores }, { data: funcoes }, { data: pecasDb }, { data: tamanhosDb }] = await Promise.all([
    fetchAll(() => admin.from("memberships")
      .select("id, user_id, employee_code, department_id, position_id, profiles!memberships_user_id_fkey(full_name)")
      .eq("tenant_id", tenant.id).eq("is_active", true).order("id")),
    admin.from("departments").select("id, name").eq("tenant_id", tenant.id),
    admin.from("positions").select("id, name").eq("tenant_id", tenant.id),
    admin.from("tamanho_pecas").select("id, nome, opcoes, ordem, ativo").eq("tenant_id", tenant.id),
    fetchAll(() => admin.from("colaborador_tamanhos")
      .select("user_id, peca_id, tamanho, atualizado_em").eq("tenant_id", tenant.id).order("user_id").order("peca_id")),
  ]);

  let vinculos = ((vinculosDb ?? []) as unknown as VinculoDb[])
    .filter((v) => alcance.empresa || alcance.ids.has(v.user_id));

  const unidades = effectiveUnitFilter(unitScope);
  if (unidades) {
    const { data: vu } = await fetchAll(() => admin.from("membership_units")
      .select("membership_id, unit_id").order("membership_id").order("unit_id"));
    const unidadesDoVinculo = new Map<string, string[]>();
    for (const x of vu ?? []) {
      const arr = unidadesDoVinculo.get(x.membership_id) ?? [];
      arr.push(x.unit_id);
      unidadesDoVinculo.set(x.membership_id, arr);
    }
    vinculos = vinculos.filter((v) => {
      const us = unidadesDoVinculo.get(v.id) ?? [];
      return us.length === 0 || us.some((u) => unidades.includes(u));
    });
  }

  const nomeSetor = new Map((setores ?? []).map((s) => [s.id, s.name]));
  const nomeFuncao = new Map((funcoes ?? []).map((f) => [f.id, f.name]));
  const pecas = ordenarPecas(pecasDb ?? []).filter((p) => p.ativo);
  const ativas = new Set(pecas.map((p) => p.id));

  const tamanhosDe = new Map<string, Record<string, string>>();
  const ultimaDe = new Map<string, string>();
  for (const t of tamanhosDb ?? []) {
    if (!ativas.has(t.peca_id)) continue;
    const m = tamanhosDe.get(t.user_id) ?? {};
    m[t.peca_id] = t.tamanho;
    tamanhosDe.set(t.user_id, m);
    const antes = ultimaDe.get(t.user_id);
    if (!antes || t.atualizado_em > antes) ultimaDe.set(t.user_id, t.atualizado_em);
  }

  const pessoas: PessoaComTamanhos[] = vinculos
    // o mesmo usuário com dois vínculos ativos na empresa aparece uma vez
    .filter((v, i, arr) => arr.findIndex((x) => x.user_id === v.user_id) === i)
    .map((v) => ({
      userId: v.user_id,
      nome: v.profiles?.full_name ?? "Sem nome",
      matricula: v.employee_code,
      setor: v.department_id ? nomeSetor.get(v.department_id) ?? null : null,
      funcao: v.position_id ? nomeFuncao.get(v.position_id) ?? null : null,
      tamanhos: tamanhosDe.get(v.user_id) ?? {},
      atualizadoEm: ultimaDe.get(v.user_id) ?? null,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  return (
    <div>
      <PageHeader
        title="Tamanhos"
        subtitle={alcance.empresa
          ? "Tamanhos de uniforme e EPI dos colaboradores, para a compra e a entrega."
          : "Tamanhos de uniforme e EPI da sua equipe."}
      />
      <TamanhosManager pessoas={pessoas} pecas={pecas} podeEditar={isDp} />
    </div>
  );
}
