"use client";

import { shortName } from "@/lib/format";
import { diaDe, foraDaLista, type PecaDeTamanho, type TamanhoAtual } from "@/lib/tamanhos";

/**
 * A escolha dos tamanhos, peça a peça: um botão por opção, em grade (o LUIZ
 * prefere botões a lista suspensa no celular: um toque e tudo à vista). Tocar
 * de novo no escolhido limpa.
 *
 * Usada em "Meus tamanhos" (a própria pessoa) e na edição pelo DP. Debaixo do
 * nome de cada peça, quando foi a última atualização e, se não foi a própria
 * pessoa, por quem.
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
    <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
      {pecas.map((peca) => {
        const valor = valores[peca.id] ?? null;
        const atual = atuais[peca.id];
        const fora = foraDaLista(peca, valor);
        // o valor que saiu da lista continua à vista, marcado, até a pessoa trocar
        const opcoes = fora && valor ? [...peca.opcoes, valor] : peca.opcoes;
        const rotuloId = `tamanho-${peca.id}`;
        return (
          <div key={peca.id}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.4rem" }}>
              <span id={rotuloId} style={{ fontSize: "0.86rem", fontWeight: 600 }}>{peca.nome}</span>
              <span className="soft" style={{ fontSize: "0.72rem" }}>
                {atual
                  ? `Atualizado em ${diaDe(atual.em)}${atual.porOutro ? ` por ${shortName(atual.porOutro)}` : ""}`
                  : "Não informado"}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-labelledby={rotuloId}
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(54px, 1fr))", gap: "0.4rem" }}
            >
              {opcoes.map((o) => {
                const on = valor === o;
                const saiu = fora && o === valor;
                return (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={desabilitado}
                    title={saiu ? "Este tamanho saiu da lista. Escolha um dos atuais." : on ? "Toque de novo para limpar" : undefined}
                    onClick={() => onChange(peca.id, on ? null : o)}
                    style={{
                      minHeight: 42, padding: "0.35rem 0.4rem", cursor: desabilitado ? "default" : "pointer",
                      borderRadius: 8, fontSize: "0.88rem", fontWeight: on ? 700 : 500,
                      fontVariantNumeric: "tabular-nums",
                      background: on ? "var(--mh-primary-soft)" : "var(--surface-2)",
                      border: `1px ${saiu ? "dashed" : "solid"} ${on ? "var(--mh-primary-500)" : "var(--border)"}`,
                      color: "var(--mh-text-1)",
                    }}
                  >
                    {o}
                  </button>
                );
              })}
            </div>
            {fora && (
              <p className="soft" style={{ margin: "0.35rem 0 0", fontSize: "0.74rem" }}>
                O tamanho {valor} saiu da lista de opções. Escolha um dos atuais.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
