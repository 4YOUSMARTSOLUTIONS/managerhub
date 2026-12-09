"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Tabs } from "@/components/ui/Tabs";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExportButton } from "@/components/ui/ExportButton";
import { DetailModal } from "@/components/ui/DetailModal";
import { Field, FieldGrid, DetailSection } from "@/components/ui/Field";
import { TamanhosDialog } from "@/components/TamanhosDialog";
import { tamanhosDe } from "@/lib/actions/tamanhos";
import { formatDateTime, shortName } from "@/lib/format";
import { diaDe, foraDaLista, textoDaMudanca, type PecaDeTamanho, type TamanhosDaPessoa } from "@/lib/tamanhos";

export type PessoaComTamanhos = {
  userId: string;
  nome: string;
  matricula: string | null;
  setor: string | null;
  funcao: string | null;
  /** peça → tamanho (só as peças em uso) */
  tamanhos: Record<string, string>;
  /** a última atualização de qualquer peça (ISO) */
  atualizadoEm: string | null;
};

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * A relação de tamanhos de uniforme e EPI (LUIZ, 04/12/2026).
 *
 * Duas visões: Colaboradores (uma linha por pessoa, uma coluna por peça) e
 * Resumo para compra (quantas pessoas por tamanho, no recorte dos filtros). A
 * linha abre a ficha da pessoa com o histórico; o DP edita dali.
 */
export function TamanhosManager({
  pessoas, pecas, podeEditar,
}: {
  pessoas: PessoaComTamanhos[];
  pecas: PecaDeTamanho[];
  podeEditar: boolean;
}) {
  const router = useRouter();
  const [busca, setBusca] = useState("");
  const [setores, setSetores] = useState<string[]>([]);
  const [funcoes, setFuncoes] = useState<string[]>([]);
  const [soFaltando, setSoFaltando] = useState(false);
  const [aberta, setAberta] = useState<PessoaComTamanhos | null>(null);

  const faltam = (p: PessoaComTamanhos) => pecas.filter((x) => !p.tamanhos[x.id]).length;

  const opcoesSetor = useMemo(() => [...new Set(pessoas.map((p) => p.setor).filter((s): s is string => !!s))]
    .sort((a, b) => a.localeCompare(b, "pt-BR")).map((s) => ({ value: s, label: s })), [pessoas]);
  const opcoesFuncao = useMemo(() => [...new Set(pessoas.map((p) => p.funcao).filter((s): s is string => !!s))]
    .sort((a, b) => a.localeCompare(b, "pt-BR")).map((s) => ({ value: s, label: s })), [pessoas]);

  const termo = normalizar(busca.trim());
  const filtradas = useMemo(() => pessoas.filter((p) => {
    if (setores.length && !setores.includes(p.setor ?? "")) return false;
    if (funcoes.length && !funcoes.includes(p.funcao ?? "")) return false;
    if (soFaltando && pecas.every((x) => p.tamanhos[x.id])) return false;
    if (termo && !normalizar(p.nome).includes(termo) && !(p.matricula ?? "").includes(termo)) return false;
    return true;
  }), [pessoas, pecas, setores, funcoes, soFaltando, termo]);

  const completas = filtradas.filter((p) => faltam(p) === 0).length;
  const nenhuma = filtradas.filter((p) => pecas.length > 0 && faltam(p) === pecas.length).length;

  if (pecas.length === 0) {
    return (
      <EmptyState
        title="Nenhuma peça cadastrada"
        description="O departamento pessoal cadastra as peças e os tamanhos em Configurações > Colaboradores > Tamanhos de uniforme."
      />
    );
  }

  const filtros = (
    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginBottom: "0.8rem" }}>
      <input
        className="input"
        placeholder="Nome ou matrícula…"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        style={{ maxWidth: 240 }}
        aria-label="Buscar por nome ou matrícula"
      />
      <MultiSelect inline searchable label="Setor" options={opcoesSetor} selected={setores} onChange={setSetores} />
      <MultiSelect inline searchable label="Função" options={opcoesFuncao} selected={funcoes} onChange={setFuncoes} />
      <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", cursor: "pointer" }}>
        <input type="checkbox" className="mh-switch" role="switch" checked={soFaltando} onChange={(e) => setSoFaltando(e.target.checked)} />
        Só quem falta preencher
      </label>
      <span style={{ flex: 1 }} />
      {podeEditar && (
        <Link href="/configuracoes?aba=usuarios&sub=tamanhos" className="btn btn-ghost btn-sm">Peças e tamanhos</Link>
      )}
      <ExportButton
        filename="tamanhos_de_uniforme.xlsx"
        sheetName="Tamanhos"
        headers={["Matrícula", "Colaborador", "Setor", "Função", ...pecas.map((x) => x.nome), "Atualizado em"]}
        rows={filtradas.map((p) => [
          p.matricula, p.nome, p.setor, p.funcao,
          ...pecas.map((x) => p.tamanhos[x.id] ?? null),
          p.atualizadoEm ? diaDe(p.atualizadoEm) : null,
        ])}
      />
    </div>
  );

  const resumo = (
    <p className="soft" style={{ margin: "0 0 0.8rem", fontSize: "0.8rem" }}>
      {filtradas.length} {filtradas.length === 1 ? "colaborador" : "colaboradores"} · {completas} com todos os tamanhos · {nenhuma} sem nenhum
    </p>
  );

  const lista = filtradas.length === 0 ? (
    <EmptyState title="Ninguém no filtro" description="Ajuste a busca ou os filtros." />
  ) : (
    <>
      {/* computador: uma linha por pessoa, uma coluna por peça */}
      <div className="card so-desktop" style={{ overflowX: "auto" }}>
        <table className="table table-linha">
          <thead>
            <tr>
              <th>Matrícula</th>
              <th>Colaborador</th>
              <th>Setor</th>
              <th>Função</th>
              {pecas.map((x) => <th key={x.id} style={{ textAlign: "center" }} title={x.nome}><span className="cell-trunc" style={{ maxWidth: 110 }}>{x.nome}</span></th>)}
              <th>Atualizado em</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.map((p) => (
              <tr key={p.userId} onClick={() => setAberta(p)} style={{ cursor: "pointer" }}>
                <td className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>{p.matricula ?? ""}</td>
                <td style={{ fontWeight: 600 }}><span className="cell-trunc" style={{ maxWidth: 200 }} title={p.nome}>{shortName(p.nome)}</span></td>
                <td className="muted"><span className="cell-trunc" style={{ maxWidth: 150 }} title={p.setor ?? undefined}>{p.setor ?? ""}</span></td>
                <td className="muted"><span className="cell-trunc" style={{ maxWidth: 170 }} title={p.funcao ?? undefined}>{p.funcao ?? ""}</span></td>
                {pecas.map((x) => {
                  const t = p.tamanhos[x.id];
                  const fora = foraDaLista(x, t);
                  return (
                    <td key={x.id} style={{ textAlign: "center", fontVariantNumeric: "tabular-nums" }} title={fora ? "Este tamanho saiu da lista de opções" : undefined}>
                      {t ? <span style={fora ? { textDecoration: "underline dotted" } : undefined}>{t}</span> : <span className="soft">—</span>}
                    </td>
                  );
                })}
                <td className="muted">{p.atualizadoEm ? diaDe(p.atualizadoEm) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* celular: um cartão por pessoa */}
      <div className="so-celular" style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {filtradas.map((p) => (
          <button
            key={p.userId}
            type="button"
            className="card"
            onClick={() => setAberta(p)}
            style={{ textAlign: "left", padding: "0.75rem 0.9rem", cursor: "pointer", color: "var(--mh-text-1)", font: "inherit" }}
          >
            <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{shortName(p.nome)}</div>
            <div className="soft" style={{ fontSize: "0.74rem", marginTop: 2 }}>{[p.matricula, p.funcao].filter(Boolean).join(" · ")}</div>
            <div style={{ fontSize: "0.8rem", marginTop: "0.4rem", display: "flex", flexWrap: "wrap", gap: "0.2rem 0.8rem" }}>
              {pecas.map((x) => (
                <span key={x.id}>
                  <span className="soft">{x.nome}:</span> {p.tamanhos[x.id] ?? <span className="soft">—</span>}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
    </>
  );

  // quantas pessoas por tamanho, no recorte dos filtros: é o que vai para o pedido
  const paraCompra = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "0.8rem" }}>
      {pecas.map((x) => {
        const cont = new Map<string, number>();
        let sem = 0;
        for (const p of filtradas) {
          const t = p.tamanhos[x.id];
          if (t) cont.set(t, (cont.get(t) ?? 0) + 1);
          else sem += 1;
        }
        // as opções na ordem da lista; o que saiu dela vem no fim
        const linhas = [...x.opcoes, ...[...cont.keys()].filter((t) => !x.opcoes.includes(t))]
          .filter((t) => cont.has(t));
        return (
          <div key={x.id} className="card" style={{ padding: "0.8rem 0.9rem" }}>
            <div style={{ fontWeight: 700, fontSize: "0.88rem", marginBottom: "0.5rem" }}>{x.nome}</div>
            {linhas.length === 0 ? (
              <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>Ninguém informou ainda.</p>
            ) : (
              <table className="table table-linha" style={{ fontSize: "0.82rem" }}>
                <thead><tr><th>Tamanho</th><th style={{ textAlign: "right" }}>Pessoas</th></tr></thead>
                <tbody>
                  {linhas.map((t) => (
                    <tr key={t}>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {t}{!x.opcoes.includes(t) && <span className="soft"> (fora da lista)</span>}
                      </td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{cont.get(t)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="soft" style={{ margin: "0.5rem 0 0", fontSize: "0.76rem" }}>
              Sem tamanho informado: {sem}
            </p>
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      {filtros}
      {resumo}
      <Tabs
        variant="sub"
        tabs={[
          { id: "colaboradores", label: "Colaboradores", content: lista },
          { id: "compra", label: "Resumo para compra", content: paraCompra },
        ]}
      />
      {aberta && (
        <FichaDeTamanhos
          pessoa={aberta}
          podeEditar={podeEditar}
          onClose={() => setAberta(null)}
          onSalvo={() => router.refresh()}
        />
      )}
    </>
  );
}

/** A ficha de uma pessoa: tamanhos atuais e histórico; o DP edita daqui. */
function FichaDeTamanhos({
  pessoa, podeEditar, onClose, onSalvo,
}: {
  pessoa: PessoaComTamanhos;
  podeEditar: boolean;
  onClose: () => void;
  onSalvo: () => void;
}) {
  const [dados, setDados] = useState<TamanhosDaPessoa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    tamanhosDe(pessoa.userId).then((r) => {
      if (!vivo) return;
      if ("error" in r) setErro(r.error);
      else setDados(r);
    });
    return () => { vivo = false; };
  }, [pessoa.userId, versao]);

  return (
    <>
      <DetailModal
        open
        onClose={onClose}
        title={pessoa.nome}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
            {podeEditar && (
              <button type="button" className="btn btn-primary" onClick={() => setEditando(true)} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                <Pencil size={14} /> Editar tamanhos
              </button>
            )}
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <FieldGrid>
            <Field label="Matrícula">{pessoa.matricula}</Field>
            <Field label="Setor">{pessoa.setor}</Field>
            <Field label="Função">{pessoa.funcao}</Field>
          </FieldGrid>
          {erro ? (
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--mh-danger)" }}>{erro}</p>
          ) : !dados ? (
            <p className="soft" style={{ margin: 0, fontSize: "0.86rem" }}>Carregando…</p>
          ) : (
            <>
              <DetailSection title="Tamanhos">
                <FieldGrid min={140}>
                  {dados.pecas.map((x) => {
                    const a = dados.atuais[x.id];
                    return (
                      <Field key={x.id} label={x.nome}>
                        {a ? (
                          <span title={`Atualizado em ${diaDe(a.em)}${a.porOutro ? ` por ${shortName(a.porOutro)}` : ""}`}>
                            {a.tamanho}{foraDaLista(x, a.tamanho) && <span className="soft"> (fora da lista)</span>}
                          </span>
                        ) : null}
                      </Field>
                    );
                  })}
                </FieldGrid>
              </DetailSection>
              <DetailSection title="Histórico">
                {dados.historico.length === 0 ? (
                  <p className="soft" style={{ margin: 0, fontSize: "0.84rem" }}>Nenhuma alteração ainda.</p>
                ) : (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {dados.historico.map((h) => (
                      <li key={h.id} style={{ display: "flex", justifyContent: "space-between", gap: "0.8rem", padding: "0.4rem 0", borderTop: "1px solid var(--mh-border)", fontSize: "0.82rem" }}>
                        <span style={{ minWidth: 0 }}>
                          <strong style={{ fontWeight: 600 }}>{h.pecaNome}</strong>: {textoDaMudanca(h)}
                          <span className="soft"> · {h.peloDp && h.porNome ? `por ${shortName(h.porNome)}` : "pelo colaborador"}</span>
                        </span>
                        <span className="soft" style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{formatDateTime(h.em)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </DetailSection>
            </>
          )}
        </div>
      </DetailModal>
      {editando && (
        <TamanhosDialog
          alvo={{ id: pessoa.userId, nome: pessoa.nome }}
          onClose={() => setEditando(false)}
          onSalvo={() => { setVersao((v) => v + 1); onSalvo(); }}
        />
      )}
    </>
  );
}
