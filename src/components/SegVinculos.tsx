"use client";

type Opcao = { id: string; name: string };

/** Caixas de seleção em linha: lista curta, e marcar é mais rápido que abrir menu. */
export function SegVinculos({
  titulo, ajuda, opcoes, marcados, onChange,
}: {
  titulo: string;
  ajuda: string;
  opcoes: Opcao[];
  marcados: string[];
  onChange: (ids: string[]) => void;
}) {
  const alternar = (id: string) =>
    onChange(marcados.includes(id) ? marcados.filter((x) => x !== id) : [...marcados, id]);

  return (
    <div>
      <label className="label">{titulo}</label>
      {opcoes.length === 0 ? (
        <p className="soft" style={{ fontSize: "0.76rem", margin: 0 }}>Nada cadastrado ainda.</p>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
          {opcoes.map((o) => {
            const on = marcados.includes(o.id);
            return (
              <button
                key={o.id} type="button" onClick={() => alternar(o.id)} aria-pressed={on}
                style={{
                  padding: "0.25rem 0.6rem", fontSize: "0.76rem", cursor: "pointer",
                  background: on ? "var(--mh-primary-soft)" : "var(--surface-2)",
                  border: "1px solid " + (on ? "var(--mh-primary-500)" : "var(--border)"),
                  borderRadius: 999, color: "var(--mh-text-1)", fontWeight: on ? 600 : 400,
                }}
              >
                {o.name}
              </button>
            );
          })}
        </div>
      )}
      <p className="soft" style={{ fontSize: "0.72rem", margin: "0.3rem 0 0" }}>
        {marcados.length === 0 ? ajuda : `Aparece só em ${marcados.length} selecionado(s).`}
      </p>
    </div>
  );
}
