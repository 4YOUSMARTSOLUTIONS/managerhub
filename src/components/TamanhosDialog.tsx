"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { EscolhaDeTamanhos } from "@/components/EscolhaDeTamanhos";
import { meusTamanhos, salvarMeusTamanhos, salvarTamanhosDe, tamanhosDe } from "@/lib/actions/tamanhos";
import { formatDateTime, shortName } from "@/lib/format";
import { diferencas, textoDaMudanca, type TamanhosDaPessoa } from "@/lib/tamanhos";

/**
 * "Meus tamanhos" (aberta de Meu perfil) e a edição pelo DP na tela Tamanhos.
 *
 * Sem `alvo`, é a própria pessoa: lê e grava os próprios tamanhos. Com `alvo`,
 * é o DP preenchendo ou corrigindo no lugar de alguém; o histórico guarda o
 * nome de quem alterou (LUIZ, 04/12/2026).
 *
 * Fecha só pelo X ou por Cancelar, nunca por clique no fundo. No celular vira
 * folha de tela cheia, com o Salvar sempre à vista.
 */
export function TamanhosDialog({
  alvo, onClose, onSalvo, zIndex = 70,
}: {
  alvo?: { id: string; nome: string };
  onClose: () => void;
  onSalvo?: () => void;
  /** aberta de dentro de outro modal (Meu perfil é 70), vai acima */
  zIndex?: number;
}) {
  const [dados, setDados] = useState<TamanhosDaPessoa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [valores, setValores] = useState<Record<string, string | null>>({});
  const [salvando, start] = useTransition();

  // pelo id: quem abre pode passar um objeto novo a cada desenho
  const alvoId = alvo?.id ?? null;
  useEffect(() => {
    let vivo = true;
    (alvoId ? tamanhosDe(alvoId) : meusTamanhos()).then((r) => {
      if (!vivo) return;
      if ("error" in r) { setErro(r.error); return; }
      setDados(r);
      setValores(Object.fromEntries(Object.entries(r.atuais).map(([pecaId, a]) => [pecaId, a.tamanho])));
    });
    return () => { vivo = false; };
  }, [alvoId]);

  const mudancas = useMemo(() => (dados ? diferencas(valores, dados.atuais) : {}), [valores, dados]);
  const nMudancas = Object.keys(mudancas).length;

  function salvar() {
    start(async () => {
      const r = alvo ? await salvarTamanhosDe(alvo.id, mudancas) : await salvarMeusTamanhos(mudancas);
      if ("error" in r) { toast.error(r.error); return; }
      toast.success(r.alterados === 1 ? "Tamanho salvo." : "Tamanhos salvos.");
      onSalvo?.();
      onClose();
    });
  }

  const titulo = alvo ? `Tamanhos de ${shortName(alvo.nome)}` : "Meus tamanhos";

  return (
    <div
      className="mh-folha-fundo"
      style={{
        position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 1rem", zIndex, overflowY: "auto",
      }}
    >
      <div className="card mh-folha" style={{ width: "100%", maxWidth: 620, boxShadow: "var(--mh-shadow-e3)" }}>
        <div className="mh-folha-topo" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.8rem", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0 }}>{titulo}</h2>
            <div className="soft" style={{ fontSize: "0.74rem", marginTop: 2 }}>Uniforme e EPI</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)" }}>×</button>
        </div>

        <div className="mh-folha-corpo" style={{ padding: "1.1rem 1.25rem", display: "flex", flexDirection: "column", gap: "1.2rem" }}>
          {erro ? (
            <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--mh-danger)" }}>{erro}</p>
          ) : !dados ? (
            <p className="soft" style={{ margin: 0, fontSize: "0.88rem" }}>Carregando…</p>
          ) : dados.pecas.length === 0 ? (
            <p className="soft" style={{ margin: 0, fontSize: "0.88rem" }}>
              O departamento pessoal ainda não cadastrou as peças de uniforme e EPI.
            </p>
          ) : (
            <>
              <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
                {alvo
                  ? "Você está alterando no lugar do colaborador. Cada mudança fica no histórico com o seu nome."
                  : "Informe os tamanhos que você usa. Eles servem para a compra e a entrega de uniformes e EPIs. Pode atualizar quando quiser: cada mudança fica registrada."}
              </p>
              <EscolhaDeTamanhos
                pecas={dados.pecas}
                valores={valores}
                atuais={dados.atuais}
                desabilitado={salvando}
                onChange={(pecaId, t) => setValores((v) => ({ ...v, [pecaId]: t }))}
              />
              {dados.historico.length > 0 && (
                <details>
                  <summary style={{ cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 }}>
                    Histórico de alterações ({dados.historico.length})
                  </summary>
                  <ul style={{ listStyle: "none", margin: "0.6rem 0 0", padding: 0, display: "flex", flexDirection: "column" }}>
                    {dados.historico.map((h) => (
                      <li key={h.id} style={{ display: "flex", justifyContent: "space-between", gap: "0.8rem", padding: "0.45rem 0", borderTop: "1px solid var(--mh-border)", fontSize: "0.8rem" }}>
                        <span style={{ minWidth: 0 }}>
                          <strong style={{ fontWeight: 600 }}>{h.pecaNome}</strong>: {textoDaMudanca(h)}
                          {h.peloDp && h.porNome && <span className="soft"> · por {shortName(h.porNome)}</span>}
                        </span>
                        <span className="soft" style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{formatDateTime(h.em)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>

        <div className="mh-folha-rodape" style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", padding: "0.9rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={salvando}>Cancelar</button>
          {dados && dados.pecas.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={salvar} disabled={salvando || nMudancas === 0}>
              {salvando ? "Salvando…" : "Salvar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
