"use client";

import { useId } from "react";
import { camposDeSala, rotuloDaSala, salasDasUnidades, type SalaDaUnidade } from "@/lib/salas";

/**
 * As salas de uma reunião, uma por unidade (LUIZ, 01/12/2026). Com uma unidade
 * só, é um seletor, como antes. Usado no cadastro, ao iniciar e em Salas, para a
 * escolha ser igual nas três telas.
 */
export function SalasPorUnidade({ salas, unidades, marcadas, value, onChange, vazio = "Sem sala", rotulo = "Sala", disabled }: {
  salas: SalaDaUnidade[];
  /** todas as da empresa: dão o nome de cada campo, mesmo da unidade que a pessoa não vê */
  unidades: { id: string; name: string }[];
  /** as unidades da reunião */
  marcadas: string[];
  value: string[];
  onChange: (salas: string[]) => void;
  /** texto da opção sem sala */
  vazio?: string;
  /** nome do campo para leitor de tela, quando há um só */
  rotulo?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const campos = camposDeSala(salas, unidades, marcadas, value);
  const trocar = (posicao: number, sala: string) =>
    onChange(campos.map((c, i) => (i === posicao ? sala : c.roomId)).filter(Boolean));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      {campos.map((c, i) => {
        const outras = new Set(campos.filter((_, n) => n !== i).map((o) => o.roomId));
        const opcoes = salasDasUnidades(salas, c.unitId ? [c.unitId] : [], c.roomId).filter((s) => !outras.has(s.id));
        const campoId = `${id}-${i}`;
        const seletor = (
          <select
            id={campoId}
            className="select"
            value={c.roomId}
            onChange={(e) => trocar(i, e.target.value)}
            disabled={disabled}
            aria-label={c.rotulo ? undefined : rotulo}
            style={{ minWidth: 0 }}
          >
            <option value="">{vazio}</option>
            {opcoes.map((s) => (
              <option key={s.id} value={s.id}>
                {/* com a unidade ao lado, o sufixo só importa quando a sala é de outra */}
                {c.rotulo && s.unitId === c.unitId ? s.name : rotuloDaSala(s)}{s.inativa ? " (desativada)" : ""}
              </option>
            ))}
          </select>
        );
        if (!c.rotulo) return <div key={campoId}>{seletor}</div>;
        return (
          <div key={campoId} style={{ display: "grid", gridTemplateColumns: "minmax(70px, 92px) minmax(0, 1fr)", gap: "0.6rem", alignItems: "center" }}>
            <label
              htmlFor={campoId}
              title={c.rotulo}
              style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--mh-text-2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {c.rotulo}
            </label>
            {seletor}
          </div>
        );
      })}
    </div>
  );
}
