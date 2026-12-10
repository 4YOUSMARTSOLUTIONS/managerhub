"use client";

import { shortName } from "@/lib/format";
import { diaDe, foraDaLista, type PecaDeTamanho, type TamanhoAtual } from "@/lib/tamanhos";
import { tabelaDaPeca } from "@/lib/tamanhos-medidas";
import { MedidasDoTamanho } from "@/components/MedidasDoTamanho";

/**
 * A escolha dos tamanhos: uma caixa de seleção por peça (LUIZ, 04/12/2026:
 * a grade de botões punha informação demais na tela; a lista suspensa mostra
 * só o escolhido). "Selecione…" limpa.
 *
 * Usada em "Meus tamanhos" (a própria pessoa) e na edição pelo DP. Debaixo de
 * cada caixa, quando foi a última atualização e, se não foi a própria pessoa,
 * por quem.
 */
export function EscolhaDeTamanhos({
  pecas, valores, atuais, onChange, desabilitado = false,
}: {
  pecas: PecaDeTamanho[];
  valores: Record<string, string | null>;
  atuais: Record<string, TamanhoAtual>;
  onChange: (pecaId: string, tamanho: string | null) => void;
  desabilitado?: boolean;
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", gap: "1rem" }}>
      {pecas.map((peca) => {
        const valor = valores[peca.id] ?? null;
        const atual = atuais[peca.id];
        const fora = foraDaLista(peca, valor);
        const campoId = `tamanho-${peca.id}`;
        // a tabela de referência da peça (LUIZ, 10/12/2026), quando há
        const tabela = tabelaDaPeca(peca.nome);
        return (
          <div key={peca.id} style={{ minWidth: 0 }}>
            <label className="label" htmlFor={campoId}>{peca.nome}</label>
            <select
              id={campoId}
              className="select"
              value={valor ?? ""}
              disabled={desabilitado}
              onChange={(e) => onChange(peca.id, e.target.value || null)}
              style={{ width: "100%" }}
            >
              <option value="">Selecione…</option>
              {peca.opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
              {/* o valor que saiu da lista continua à vista, marcado, até a pessoa trocar */}
              {fora && valor && <option value={valor}>{valor} (fora da lista)</option>}
            </select>
            <div className="soft" style={{ fontSize: "0.72rem", marginTop: "0.3rem" }}>
              {atual
                ? `Atualizado em ${diaDe(atual.em)}${atual.porOutro ? ` por ${shortName(atual.porOutro)}` : ""}`
                : "Não informado"}
            </div>
            {tabela && (
              <div style={{ marginTop: "0.25rem" }}>
                <MedidasDoTamanho tabela={tabela} escolhido={valor} />
              </div>
            )}
            {fora && (
              <p style={{ margin: "0.25rem 0 0", fontSize: "0.74rem", color: "var(--mh-warning)" }}>
                Este tamanho saiu da lista. Escolha um dos atuais.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
