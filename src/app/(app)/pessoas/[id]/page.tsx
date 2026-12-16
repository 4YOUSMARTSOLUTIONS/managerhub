import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireContext, getMembers } from "@/lib/tenant";
import { exigirTelaBase } from "@/lib/module-gate";
import { verComoAtivo } from "@/lib/auth-cache";
import { createClient } from "@/lib/supabase/server";
import { paginaDaPessoaNoFeed } from "@/lib/actions/feed";
import { hojeEmSaoPaulo } from "@/lib/inicio";
import type { PaginaDoFeed } from "@/lib/feed";
import type { PerfilPessoa } from "@/lib/pessoas";
import type { SituacaoDasRegras } from "@/components/inicio/RegrasDeUso";
import { PerfilDaPessoa } from "@/components/pessoas/PerfilDaPessoa";

/**
 * O perfil de um colaborador (LUIZ, 09/12/2026), aberto pelo nome ou pela
 * foto no Feed e pelo diretório Pessoas. O banco devolve só o que a empresa
 * toda pode ver (pessoa_perfil).
 */
export default async function PerfilPage({ params }: { params: Promise<{ id: string }> }) {
  await exigirTelaBase("pessoas");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  const { tenant, user, role } = await requireContext();
  const supabase = await createClient();
  const [{ data, error }, membros, { data: regrasDb }, pagina, { data: podeSenha }] = await Promise.all([
    supabase.rpc("pessoa_perfil", { p_tenant: tenant.id, p_user: id }),
    getMembers(tenant.id),
    supabase.rpc("feed_minhas_regras", { p_tenant: tenant.id }),
    paginaDaPessoaNoFeed(id, "autor", null),
    // "Redefinir senha" (16/12/2026): owner/admin, DP ou a marca "Redefine senha",
    // com as exceções no banco; a própria senha se troca em Meu perfil
    id === user.id ? Promise.resolve({ data: false }) : supabase.rpc("pode_redefinir_senha", { p_user: id }),
  ]);
  if (error || !data) notFound();

  const bruto = data as unknown as PerfilPessoa;
  const perfil: PerfilPessoa = bruto.ativo
    ? { ...bruto, unidades: bruto.unidades ?? [], equipe: bruto.equipe ?? [], publicacoes: Number(bruto.publicacoes ?? 0), reconhecimentos: Number(bruto.reconhecimentos ?? 0) }
    : bruto;

  // quem dá para marcar e mencionar nos comentários (as publicações aparecem aqui também)
  const porId = new Map<string, string>();
  for (const m of membros) if (m.profile?.id && m.profile.full_name) porId.set(m.profile.id, m.profile.full_name);
  const pessoas = [...porId].map(([pid, n]) => ({ id: pid, nome: n })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const inicial: PaginaDoFeed = "error" in pagina ? { fixadas: [], itens: [], cursor: null, haMais: false } : pagina;

  return (
    <div>
      <Link href="/pessoas" className="soft" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.82rem", marginBottom: "0.75rem", textDecoration: "none" }}>
        <ChevronLeft size={15} aria-hidden /> Colaboradores
      </Link>
      <PerfilDaPessoa
        perfil={perfil}
        hoje={hojeEmSaoPaulo()}
        meuId={user.id}
        pessoas={pessoas}
        empresa={tenant.name}
        regras={(regrasDb as SituacaoDasRegras | null) ?? { versao: 1, aceitoEm: null }}
        inicial={inicial}
        podeVerComo={role === "owner" && !(await verComoAtivo())}
        podeRedefinirSenha={podeSenha === true && !(await verComoAtivo())}
      />
    </div>
  );
}
