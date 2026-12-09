"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp } from "lucide-react";
import { FormModal } from "@/components/ui/FormModal";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ordenarPecasDeTamanho, salvarPecaDeTamanho } from "@/lib/actions/tamanhos";
import type { PecaDeTamanho } from "@/lib/tamanhos";

/**
 * Configurações > Colaboradores > Tamanhos de uniforme (LUIZ, 04/12/2026).
 *
 * O DP define as peças e as opções de tamanho que o colaborador escolhe em
 * Meu perfil > Meus tamanhos. Peça não se apaga: sai de uso, e quem já tinha escolhido
 * mantém o histórico. Tirar uma opção da lista não apaga a escolha de ninguém;
 * a pessoa continua com ela, marcada como fora da lista, até trocar.
 */
export function TamanhoPecasManager({ pecas, podeEditar }: { pecas: PecaDeTamanho[]; podeEditar: boolean }) {
  const router = useRouter();
  const [movendo, start] = useTransition();

  function mover(i: number, para: number) {
    const ids = pecas.map((p) => p.id);
    [ids[i], ids[para]] = [ids[para], ids[i]];
    start(async () => {
      const r = await ordenarPecasDeTamanho(ids);
      if ("error" in r) toast.error(r.error);
      else router.refresh();
    });
  }

  // o modal da edição nasce dentro da célula da tabela (alinhada à direita e sem
  // quebra de linha, `.table-linha`): o formulário volta ao normal aqui
  const formulario = (p?: PecaDeTamanho) => (
    <div style={{ textAlign: "left", whiteSpace: "normal", display: "flex", flexDirection: "column", gap: "1rem" }}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <div>
        <label className="label" htmlFor={`peca-nome-${p?.id ?? "nova"}`}>Peça</label>
        <input id={`peca-nome-${p?.id ?? "nova"}`} name="nome" className="input" defaultValue={p?.nome ?? ""} placeholder="Ex.: Calçado / botina" required maxLength={60} />
      </div>
      <div>
        <label className="label" htmlFor={`peca-opcoes-${p?.id ?? "nova"}`}>Tamanhos</label>
        <textarea
          id={`peca-opcoes-${p?.id ?? "nova"}`}
          name="opcoes"
          className="input"
          rows={3}
          defaultValue={p?.opcoes.join(", ") ?? ""}
          placeholder="Ex.: PP, P, M, G, GG, XG"
          required
        />
        <p className="soft" style={{ margin: "0.3rem 0 0", fontSize: "0.74rem" }}>
          Separados por vírgula, na ordem em que devem aparecer. Tirar um tamanho não apaga a escolha de quem já o usa.
        </p>
      </div>
      {p && (
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.86rem" }}>
          <input type="checkbox" className="mh-switch" role="switch" name="ativo" defaultChecked={p.ativo} />
          Em uso (aparece em Meu perfil e na relação)
        </label>
      )}
    </div>
  );

  return (
    <div className="card" style={{ padding: "1rem 1.1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap", marginBottom: "0.8rem" }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Tamanhos de uniforme e EPI</h3>
          <p className="soft" style={{ margin: "0.25rem 0 0", fontSize: "0.8rem", maxWidth: 640 }}>
            As peças e os tamanhos que cada colaborador informa em Meu perfil. A relação de todos fica em Gestão de pessoas &gt; Tamanhos.
          </p>
        </div>
        {podeEditar && (
          <FormModal triggerLabel="+ Nova peça" title="Nova peça" action={salvarPecaDeTamanho} width={480}>
            {formulario()}
          </FormModal>
        )}
      </div>

      {pecas.length === 0 ? (
        <EmptyState title="Nenhuma peça cadastrada" description="Cadastre as peças de uniforme e EPI e os tamanhos de cada uma." />
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="table table-linha">
            <thead>
              <tr>
                {podeEditar && <th style={{ width: 70 }}>Ordem</th>}
                <th>Peça</th>
                <th>Tamanhos</th>
                <th>Situação</th>
                {podeEditar && <th style={{ textAlign: "right" }}>Ações</th>}
              </tr>
            </thead>
            <tbody>
              {pecas.map((p, i) => (
                <tr key={p.id} style={{ opacity: p.ativo ? 1 : 0.6 }}>
                  {podeEditar && (
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="btn btn-ghost btn-sm" aria-label={`Subir ${p.nome}`} disabled={movendo || i === 0} onClick={() => mover(i, i - 1)} style={{ padding: "0.15rem 0.3rem" }}>
                        <ArrowUp size={13} />
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" aria-label={`Descer ${p.nome}`} disabled={movendo || i === pecas.length - 1} onClick={() => mover(i, i + 1)} style={{ padding: "0.15rem 0.3rem" }}>
                        <ArrowDown size={13} />
                      </button>
                    </td>
                  )}
                  <td style={{ fontWeight: 600 }}>{p.nome}</td>
                  <td><span className="cell-trunc" style={{ maxWidth: 420 }} title={p.opcoes.join(", ")}>{p.opcoes.join(", ")}</span></td>
                  <td><Badge variant="quiet" tone={p.ativo ? "green" : "gray"}>{p.ativo ? "Em uso" : "Fora de uso"}</Badge></td>
                  {podeEditar && (
                    <td style={{ textAlign: "right" }}>
                      <FormModal triggerLabel="Editar" triggerClassName="btn btn-ghost btn-sm" title={`Editar ${p.nome}`} action={salvarPecaDeTamanho} width={480}>
                        {formulario(p)}
                      </FormModal>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
