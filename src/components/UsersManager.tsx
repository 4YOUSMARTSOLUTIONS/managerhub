"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { confirmDialog } from "@/components/ui/confirm";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormModal } from "@/components/ui/FormModal";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { setUserPassword, removeUser, setMemberActive, enviarLinkDeRecuperacao } from "@/lib/actions/users";
import type { Tone } from "@/lib/constants";
import { formatCpf, onlyDigits } from "@/lib/cpf";
import { EmployeeDialog, type EmployeeData, type Option, type SubdeptOption, type UnitOption } from "./EmployeeDialog";
import { ImportEmployeesDialog, type ContextoImportacao } from "./ImportEmployeesDialog";
import { EmployeeViewDialog } from "./EmployeeViewDialog";
import { IconImport } from "@/components/ui/ImpExpIcons";
import { ExportButton } from "@/components/ui/ExportButton";
import { detalheSituacao, rotuloSituacao, type SituacaoColaborador } from "./SituacaoColaborador";
import {
  COLUNAS_PLANILHA_COLABORADORES, linhaDaPlanilhaDeColaboradores, rotuloPerfil,
} from "@/lib/planilha-colaboradores";

export type EmployeeRow = EmployeeData & {
  /** nome do sindicato atual (importação do Domínio) */
  sindicatoName?: string | null;
  departmentName: string | null;
  subdepartmentName: string | null;
  positionName: string | null;
  levelName: string | null;
  hierarchyName: string | null;
  managerName: string | null;
  /** matrícula do gestor: é ela que a reimportação usa como chave */
  managerCode: string | null;
  unitNames: string[];
  active: boolean;
  dismissedAt: string | null;
  /**
   * afastamento ou licença em vigor hoje (vem dos afastamentos lançados em
   * Absenteísmos e afastamentos); nulo = trabalhando normalmente
   */
  situacao: SituacaoColaborador | null;
};

const roleLabel = rotuloPerfil;

/** Cor do selo por perfil. Exportada porque a ficha do colaborador usa a mesma. */
export function roleTone(role: string): Tone {
  if (role === "owner") return "purple";
  if (role === "admin") return "blue";
  if (role === "manager") return "amber";
  // Gestor puxa para o verde: é alçada de equipe, não de empresa, e o contraste
  // com o âmbar do Gerencial evita a troca de um pelo outro na leitura rápida.
  if (role === "team_lead") return "green";
  return "gray";
}

const ICON = {
  edit: "M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z|m15 5 4 4",
  power: "M12 2v10|M18.36 6.64a9 9 0 1 1-12.73 0",
  lock: "M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2z|M7 11V7a5 5 0 0 1 10 0v4",
  trash: "M3 6h18|M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6|M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2|M10 11v6|M14 11v6",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z|M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  mail: "M22 6 12 13 2 6|M2 6h20v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z",
};

function Ico({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {d.split("|").map((p, i) => <path key={i} d={p.trim()} />)}
    </svg>
  );
}

const PAGE_SIZE = 50;

export function UsersManager({
  employees,
  units,
  departments,
  subdepartments,
  positions,
  levels,
  hierarchies,
  people,
  currentUserId,
  isSuperAdmin = false,
  canEdit = true,
  canManageAccess = true,
  importacao,
  podeVerComo = false,
  sindicatos = [],
}: {
  employees: EmployeeRow[];
  units: UnitOption[];
  departments: Option[];
  subdepartments: SubdeptOption[];
  positions: Option[];
  levels: Option[];
  hierarchies: Option[];
  people: Option[];
  currentUserId: string;
  /** dono do SaaS: pode gerir o papel Proprietário e agir sobre owners */
  isSuperAdmin?: boolean;
  /**
   * `false` deixa a ficha em consulta. A busca, os filtros, a tabela, a ficha
   * completa e a exportação continuam: quem só lê precisa exatamente disso. O
   * que some é cadastrar, importar, editar, inativar, redefinir senha e remover.
   */
  canEdit?: boolean;
  /**
   * O recorte do RH, um degrau dentro do `canEdit`: ele cadastra e corrige a
   * ficha, mas não mexe no ACESSO. Some a remoção e o seletor de perfil de
   * acesso na ficha. A redefinição de senha fica (15/12/2026), menos para conta
   * de proprietário e administrador.
   *
   * A tela é só a primeira camada: a remoção para no `adminActionContext`, a
   * senha de proprietário e administrador para em `admin_set_password`, e o
   * perfil para no trigger `memberships_rh_nao_define_papel`, dentro do banco.
   */
  canManageAccess?: boolean;
  /** "Ver como" na ficha (09/12/2026): só o Proprietário */
  podeVerComo?: boolean;
  /** os sindicatos da empresa, para o campo da ficha (09/12/2026) */
  sindicatos?: Option[];
  /**
   * Regras e parâmetros da importação (Configurações > Colaboradores > Regras
   * da importação): é com eles que o arquivo do Domínio é lido e completado.
   */
  importacao?: {
    empresasDominio: Record<string, string>;
    regrasFuncao: { positionId: string; hierarchyId: string }[];
    regrasSubsetor: { subdepartmentId: string; unitId: string; managerId: string }[];
  };
}) {
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | undefined>(undefined);
  const [viewing, setViewing] = useState<EmployeeRow | null>(null);
  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [posFilter, setPosFilter] = useState("");
  const [hierFilter, setHierFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "afastado">("all");
  // A página vale para um conjunto de filtros: quando eles mudam, volta para a
  // primeira sem precisar de efeito (a chave muda e a página guardada é ignorada).
  const chaveDosFiltros = [query, deptFilter, posFilter, hierFilter, statusFilter].join("|");
  const [pagina, setPagina] = useState({ chave: chaveDosFiltros, n: 1 });
  const page = pagina.chave === chaveDosFiltros ? pagina.n : 1;
  const setPage = (f: (p: number) => number) => setPagina({ chave: chaveDosFiltros, n: f(page) });

  const router = useRouter();
  const [, startTransition] = useTransition();

  // `people` são todos os perfis da empresa, desligados inclusive. A ficha só
  // oferece ativos como gestor, então cada pessoa leva a marca de ativa.
  const pessoasComStatus = useMemo(() => {
    const ativos = new Set(employees.filter((e) => e.active).map((e) => e.userId));
    return people.map((p) => ({ ...p, active: ativos.has(p.id) }));
  }, [people, employees]);

  // o que a importação precisa para ler o arquivo da folha e sugerir o que falta
  const contextoImportacao = useMemo((): ContextoImportacao | undefined => {
    if (!importacao) return undefined;
    const ativos = employees.filter((e) => e.active && !e.dismissedAt);
    // quem está fora da folha não vem no arquivo do Domínio: não entra no aviso
    // de "ativos que não vieram no arquivo" (LUIZ, 27/11/2026)
    const daFolha = ativos.filter((e) => !e.foraDaFolha);
    const posNome = new Map(positions.map((x) => [x.id, x.name]));
    const unNome = new Map(units.map((x) => [x.id, x.name]));
    const deptNome = new Map(departments.map((x) => [x.id, x.name]));
    return {
      empresasDominio: importacao.empresasDominio,
      ativos: daFolha.map((e) => ({
        userId: e.userId, nome: e.fullName ?? "", cpf: e.cpf ? onlyDigits(e.cpf) : null,
        codigo: e.employeeCode, unidades: e.unitNames,
        gestorId: e.managerId ?? null, gestorNome: e.managerName ?? null,
        hierarquiaId: e.hierarchyLevelId ?? null, hierarquiaNome: e.hierarchyName ?? null,
      })),
      regrasFuncao: importacao.regrasFuncao
        .map((r) => ({ funcao: posNome.get(r.positionId) ?? "", hierarquiaId: r.hierarchyId }))
        .filter((r) => r.funcao),
      regrasSubsetor: importacao.regrasSubsetor
        .map((r) => ({ subsetorId: r.subdepartmentId, unidade: unNome.get(r.unitId) ?? "", gestorId: r.managerId }))
        .filter((r) => r.unidade),
      opcoes: {
        subsetores: subdepartments
          .filter((x) => x.active !== false)
          .map((x) => ({ id: x.id, name: x.name, departmentName: deptNome.get(x.department_id) ?? "" }))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
        hierarquias: hierarchies.filter((x) => x.active !== false).map((x) => ({ id: x.id, name: x.name })),
        gestores: ativos
          .map((e) => ({ id: e.userId, name: e.fullName ?? "Sem nome" }))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      },
    };
  }, [importacao, employees, positions, units, departments, subdepartments, hierarchies]);

  const openCreate = () => { setEditing(undefined); setOpen(true); };
  const openEdit = (e: EmployeeRow) => { setEditing(e); setOpen(true); };

  async function toggleActive(userId: string, makeActive: boolean, name: string | null) {
    // inativar corta o acesso da pessoa: confirma antes. Reativar é direto.
    if (!makeActive) {
      const ok = await confirmDialog({
        title: "Inativar colaborador",
        message: `Inativar ${name ?? "este colaborador"}? Ele perde o acesso ao sistema até ser reativado.`,
        confirmLabel: "Inativar",
        tone: "danger",
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("user_id", userId);
    fd.set("active", String(makeActive));
    startTransition(async () => {
      const res = await setMemberActive(fd);
      if (res?.error) { toast.error(res.error); return; }
      toast.success(makeActive ? "Colaborador ativado." : "Colaborador inativado.");
      router.refresh();
    });
  }

  /**
   * O link vai para o e-mail do cadastro, e não para a mão do RH: assim quem
   * escolhe a senha é o dono dela. Para quem não tem e-mail, a action recusa com
   * mensagem — aqui dizer isso é correto, é a ficha do colaborador e não a tela
   * de acesso.
   */
  async function enviarRecuperacao(userId: string, name: string | null) {
    const ok = await confirmDialog({
      title: "Enviar link de recuperação",
      message: `${name ?? "O colaborador"} vai receber um e-mail para definir a própria senha. O link vale por 1 hora.`,
      confirmLabel: "Enviar link",
    });
    if (!ok) return;
    const fd = new FormData();
    fd.set("user_id", userId);
    startTransition(async () => {
      const res = await enviarLinkDeRecuperacao(fd);
      if (res?.error) { toast.error(res.error); return; }
      toast.success(res?.message ?? "Link enviado.");
    });
  }

  async function remove(userId: string, name: string | null) {
    const ok = await confirmDialog({
      title: "Excluir usuário",
      message: `Excluir ${name ?? "este usuário"}? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      tone: "danger",
    });
    if (!ok) return;
    const fd = new FormData();
    fd.set("user_id", userId);
    startTransition(async () => {
      const res = await removeUser(fd);
      if (res?.error) { toast.error(res.error); return; }
      toast.success(`${name ?? "Usuário"} removido.`);
      router.refresh();
    });
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qd = onlyDigits(q);
    return employees.filter((e) => {
      if (q && !(
        (e.fullName ?? "").toLowerCase().includes(q) ||
        (e.employeeCode ?? "").toLowerCase().includes(q) ||
        (qd.length >= 3 && (e.cpf ?? "").includes(qd))
      )) return false;
      if (deptFilter && e.departmentId !== deptFilter) return false;
      if (posFilter && e.positionId !== posFilter) return false;
      if (hierFilter && e.hierarchyLevelId !== hierFilter) return false;
      if (statusFilter === "active" && !e.active) return false;
      if (statusFilter === "inactive" && e.active) return false;
      // afastado continua com vínculo ativo: entra em "Ativos" também
      if (statusFilter === "afastado" && !(e.active && e.situacao)) return false;
      return true;
    });
  }, [employees, query, deptFilter, posFilter, hierFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageClamped = Math.min(page, totalPages);
  const start = (pageClamped - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);
  const hasFilters = !!(query || deptFilter || posFilter || hierFilter || statusFilter !== "all");

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", padding: "0.9rem 1.1rem", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
        <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Colaboradores · {employees.length}</h2>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <input
            className="input"
            placeholder="Buscar por nome, CPF ou matrícula…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 280, padding: "0.4rem 0.7rem", fontSize: "0.85rem" }}
          />
          {/* Importar em lote segue `canEdit` (owner, admin e RH), e não o
              `canManageAccess`: cadastrar colaborador um por um o RH já faz, e
              as RPCs de criar e atualizar sempre aceitaram `hr`. O que a
              planilha NÃO dá a ele é perfil de acesso, e isso o diálogo avisa. */}
          {canEdit && <button className="btn btn-ghost btn-sm" onClick={() => setImportOpen(true)}><IconImport /> Importar em lote</button>}
          <ExportButton
            filename="colaboradores.xlsx"
            sheetName="Colaboradores"
            // as MESMAS colunas do modelo de importação (o formato mora em
            // planilha-colaboradores.ts, que a exportação de Minha equipe também usa)
            headers={COLUNAS_PLANILHA_COLABORADORES}
            rows={employees.map(linhaDaPlanilhaDeColaboradores)}
          />
          {canEdit && <button className="btn btn-primary btn-sm" onClick={openCreate}>+ Novo colaborador</button>}
        </div>
      </div>

      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", padding: "0.75rem 1.1rem", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
        <select className="select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} style={{ width: 200, padding: "0.4rem 0.7rem", fontSize: "0.85rem" }}>
          <option value="">Todos os setores</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="select" value={posFilter} onChange={(e) => setPosFilter(e.target.value)} style={{ width: 200, padding: "0.4rem 0.7rem", fontSize: "0.85rem" }}>
          <option value="">Todas as funções</option>
          {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select" value={hierFilter} onChange={(e) => setHierFilter(e.target.value)} style={{ width: 180, padding: "0.4rem 0.7rem", fontSize: "0.85rem" }}>
          <option value="">Toda a hierarquia</option>
          {hierarchies.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive" | "afastado")} style={{ width: 160, padding: "0.4rem 0.7rem", fontSize: "0.85rem" }}>
          <option value="all">Todos os status</option>
          <option value="active">Ativos</option>
          <option value="afastado">Afastados</option>
          <option value="inactive">Inativos</option>
        </select>
        {hasFilters && (
          <button className="btn btn-ghost btn-sm" onClick={() => { setQuery(""); setDeptFilter(""); setPosFilter(""); setHierFilter(""); setStatusFilter("all"); }}>Limpar filtros</button>
        )}
      </div>

      {visible.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th>Matrícula</th>
              <th>CPF</th>
              <th>Colaborador</th>
              <th>Setor / Função</th>
              <th>Tipo</th>
              <th>Status</th>
              <th style={{ textAlign: "right" }}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((e) => {
              const isSelf = e.userId === currentUserId;
              // owner só pode ser inativado/removido pelo dono do SaaS (super admin)
              const canAct = !isSelf && (e.role !== "owner" || isSuperAdmin);
              return (
                <tr key={e.userId} style={{ opacity: e.active ? 1 : 0.6 }}>
                  <td className="muted">{e.employeeCode ?? "—"}</td>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{e.cpf ? formatCpf(e.cpf) : "—"}</td>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", fontWeight: 600 }}>
                      <Avatar name={e.fullName} userId={e.userId} />
                      {e.fullName ?? "—"}
                      {isSelf && <span className="soft" style={{ fontSize: "0.72rem" }}>(você)</span>}
                    </span>
                  </td>
                  <td className="muted">
                    {e.departmentName ?? "—"}
                    {e.positionName && <div className="soft" style={{ fontSize: "0.75rem" }}>{e.positionName}{e.levelName ? ` · ${e.levelName}` : ""}</div>}
                    {e.hierarchyName && <div className="soft" style={{ fontSize: "0.72rem" }}>{e.hierarchyName}</div>}
                  </td>
                  <td>
                    <span style={{ display: "inline-flex", gap: "0.3rem", flexWrap: "wrap", alignItems: "center" }}>
                      <Badge tone={roleTone(e.role)}>{roleLabel(e.role)}</Badge>
                      {/* DP e Área de Gente são atribuições: selo neutro ao lado do perfil */}
                      {e.isHr && e.role !== "hr" && <Badge variant="quiet">DP</Badge>}
                      {e.isGente && <Badge variant="quiet">Área de Gente</Badge>}
                      {e.isAjustaEquipe && <Badge variant="quiet">Ajusta equipes</Badge>}
                      {e.isVeAusentes && <Badge variant="quiet">Vê ausentes</Badge>}
                      {e.isEnviaComunicados && <Badge variant="quiet">Envia comunicados</Badge>}
                      {e.isRedefineSenha && <Badge variant="quiet">Redefine senha</Badge>}
                      {e.foraDaFolha && <Badge variant="quiet">Fora da folha</Badge>}
                    </span>
                  </td>
                  <td>
                    {!e.active ? (
                      <Badge tone="red">Inativo</Badge>
                    ) : e.situacao ? (
                      <span title={detalheSituacao(e.situacao) || undefined}>
                        <Badge tone="amber">{rotuloSituacao(e.situacao)}</Badge>
                      </span>
                    ) : (
                      <Badge tone="green">Ativo</Badge>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <div style={{ display: "inline-flex", gap: "0.3rem", justifyContent: "flex-end" }}>
                      <button className="icon-btn" type="button" title="Ver ficha completa" onClick={() => setViewing(e)}><Ico d={ICON.eye} /></button>
                      {canEdit && (
                        <>
                          <button className="icon-btn" title="Editar" onClick={() => openEdit(e)}><Ico d={ICON.edit} /></button>
                          {canAct && (
                            <button className="icon-btn" type="button" title={e.active ? "Inativar" : "Ativar"} onClick={() => toggleActive(e.userId, !e.active, e.fullName)}><Ico d={ICON.power} /></button>
                          )}
                          {canAct && (
                            <button className="icon-btn" type="button" title="Enviar link de recuperação de senha" onClick={() => enviarRecuperacao(e.userId, e.fullName)}><Ico d={ICON.mail} /></button>
                          )}
                          {/* o DP redefine também (15/12/2026), menos a de proprietário e administrador */}
                          {(canManageAccess || (e.role !== "owner" && e.role !== "admin")) && (
                            <FormModal triggerLabel={<Ico d={ICON.lock} />} triggerClassName="icon-btn" triggerTitle="Redefinir senha" title={`Redefinir senha · ${e.fullName ?? ""}`} action={setUserPassword} submitLabel="Salvar senha">
                              <input type="hidden" name="user_id" value={e.userId} />
                              <div>
                                <label className="label">Nova senha</label>
                                <PasswordInput autoComplete="new-password" minLength={8} placeholder="Mínimo 8 caracteres" />
                              </div>
                            </FormModal>
                          )}
                          {canAct && canManageAccess && (
                            <button className="icon-btn icon-btn-danger" type="button" title="Remover" onClick={() => remove(e.userId, e.fullName)}><Ico d={ICON.trash} /></button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <EmptyState title={hasFilters ? "Nenhum colaborador encontrado" : "Nenhum colaborador"} description={hasFilters ? "Tente outros filtros ou termo de busca." : undefined} />
      )}

      {filtered.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", padding: "0.75rem 1.1rem", fontSize: "0.82rem", borderTop: "1px solid var(--border)", flexWrap: "wrap" }}>
          <span className="soft">
            {start + 1}–{Math.min(start + PAGE_SIZE, filtered.length)} de {filtered.length}
            {filtered.length !== employees.length ? ` (${employees.length} no total)` : ""}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <button className="btn btn-ghost btn-sm" disabled={pageClamped <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Anterior</button>
            <span className="muted">Página {pageClamped} de {totalPages}</span>
            <button className="btn btn-ghost btn-sm" disabled={pageClamped >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Próxima</button>
          </div>
        </div>
      )}

      {canEdit && (
        <>
          <EmployeeDialog
            open={open}
            onClose={() => setOpen(false)}
            employee={editing}
            units={units}
            departments={departments}
            subdepartments={subdepartments}
            positions={positions}
            levels={levels}
            hierarchies={hierarchies}
            people={pessoasComStatus}
            canSetOwner={isSuperAdmin}
            canSetRole={canManageAccess}
            // ao desligar um gestor, a equipe dele continua apontando para ele
            subordinadosAtivos={editing ? employees.filter((e) => e.active && e.managerId === editing.userId).length : 0}
            sindicatos={sindicatos}
          />

          {canEdit && <ImportEmployeesDialog open={importOpen} onClose={() => setImportOpen(false)} podeDefinirPerfil={canManageAccess} contexto={contextoImportacao} />}
        </>
      )}

      {viewing && (
        <EmployeeViewDialog employee={viewing} onClose={() => setViewing(null)} podeVerComo={podeVerComo} meuId={currentUserId} />
      )}
    </div>
  );
}
