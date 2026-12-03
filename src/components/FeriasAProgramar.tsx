"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExportButton } from "@/components/ui/ExportButton";
import { SituacaoBadge, rotuloSituacao, type SituacaoColaborador } from "@/components/SituacaoColaborador";
import { formatDate, normalizar, shortName } from "@/lib/format";
import { periodoAquisitivo } from "@/lib/ferias";
import type { Tone } from "@/lib/constants";

/**
 * Férias a programar (LUIZ, 03/12/2026).
 *
 * A relação de quem tem período aquisitivo com saldo e ainda não programou
 * tudo: o colaborador que pede as próprias e não pediu, ou o gestor que lança as
 * do operacional e não lançou. É só a relação, sem botão de aviso: o DP toma
 * as providências.
 *
 * Uma linha por período aquisitivo (`ferias_a_programar`). Abre nos períodos
 * completos, que já podem ser gozados; "Todos" acrescenta os em curso.
 */
export type LinhaAProgramar = {
  userId: string;
  nome: string | null;
  matricula: string | null;
  unidade: string | null;
  setor: string | null;
  gestorId: string | null;
  gestor: string | null;
  /** nível programado pelo gestor (o operacional não pede as próprias) */
  peloGestor: boolean;
  aqInicio: string;
  aqFim: string;
  /** fim do prazo de concessão */
  gozarAte: string;
  direito: number;
  saldo: number;
  /** dias que a folha registrou como gozados neste aquisitivo */
  gozadosFolha: number;
  /** dias já pedidos no sistema (solicitados, aprovados ou efetivados, com abono) */
  pedidos: number;
  situacao: "em_curso" | "aberta" | "a_vencer" | "vencida";
  /** afastamento ou licença em vigor hoje */
  afastamento: SituacaoColaborador | null;
};

export const periodoCompleto = (l: LinhaAProgramar) => l.situacao !== "em_curso";

/** quantas pessoas diferentes há nas linhas (uma pessoa pode ter dois períodos) */
export const pessoasEm = (linhas: LinhaAProgramar[]) => new Set(linhas.map((l) => l.userId)).size;

// "Com saldo", o rótulo do módulo para 'aberta', não diz nada aqui: toda linha tem saldo
const SITUACAO: Record<LinhaAProgramar["situacao"], { rotulo: string; tom: Tone; tinta: boolean }> = {
  em_curso: { rotulo: "Em curso", tom: "gray", tinta: false },
  aberta: { rotulo: "Completo", tom: "blue", tinta: false },
  a_vencer: { rotulo: "Vence em 90 dias", tom: "amber", tinta: true },
  vencida: { rotulo: "Vencida", tom: "red", tinta: true },
};

const COLABORADOR = "__colaborador";
const SEM_GESTOR = "__sem_gestor";

const quemProgramaDe = (l: LinhaAProgramar) =>
  !l.peloGestor ? "Colaborador" : l.gestor ? shortName(l.gestor) : "Gestor não definido";

const chaveQuem = (l: LinhaAProgramar) => (!l.peloGestor ? COLABORADOR : l.gestorId ?? SEM_GESTOR);

/** "10 gozados na folha, 5 pedidos no sistema": a dica do que já saiu do direito */
function composicao(l: LinhaAProgramar): string {
  const partes: string[] = [];
  if (l.gozadosFolha > 0) partes.push(`${l.gozadosFolha} gozado${l.gozadosFolha > 1 ? "s" : ""} na folha`);
  if (l.pedidos > 0) partes.push(`${l.pedidos} pedido${l.pedidos > 1 ? "s" : ""} no sistema`);
  return partes.join(", ");
}

export function FeriasAProgramar({ linhas }: { linhas: LinhaAProgramar[] }) {
  const completos = useMemo(() => linhas.filter(periodoCompleto), [linhas]);
  const [modo, setModo] = useState<"completos" | "todos">("completos");
  const [quem, setQuem] = useState("");
  const [busca, setBusca] = useState("");

  const doModo = modo === "completos" ? completos : linhas;

  // Quem programa: o próprio colaborador ou cada gestor que lança pelos
  // operacionais, com a quantidade de pessoas no modo escolhido
  const opcoesQuem = useMemo(() => {
    const porChave = new Map<string, { rotulo: string; pessoas: Set<string> }>();
    for (const l of doModo) {
      const k = chaveQuem(l);
      const item = porChave.get(k) ?? {
        rotulo: k === COLABORADOR ? "O próprio colaborador" : k === SEM_GESTOR ? "Gestor não definido" : `Gestor: ${shortName(l.gestor)}`,
        pessoas: new Set<string>(),
      };
      item.pessoas.add(l.userId);
      porChave.set(k, item);
    }
    return [...porChave.entries()]
      .map(([valor, x]) => ({ valor, rotulo: `${x.rotulo} (${x.pessoas.size})` }))
      .sort((a, b) => (a.valor === COLABORADOR ? -1 : b.valor === COLABORADOR ? 1 : a.rotulo.localeCompare(b.rotulo, "pt-BR")));
  }, [doModo]);
  // a escolha some quando o modo muda e aquele gestor não tem ninguém nele
  const quemValido = opcoesQuem.some((o) => o.valor === quem) ? quem : "";

  const q = normalizar(busca.trim());
  const lista = doModo.filter((l) =>
    (!quemValido || chaveQuem(l) === quemValido)
    && (!q || normalizar(`${l.nome ?? ""} ${l.matricula ?? ""}`).includes(q)));

  const pessoas = pessoasEm(lista);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", paddingTop: "0.9rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>Férias a programar</div>
          <p className="soft" style={{ fontSize: "0.82rem", margin: "0.2rem 0 0" }}>
            Quem tem saldo num período aquisitivo e ainda não programou. O colaborador pede as próprias férias;
            as dos níveis operacionais o gestor lança.
          </p>
        </div>
        <ExportButton
          filename="ferias-a-programar"
          sheetName="A programar"
          headers={[
            "Matrícula", "Nome", "Unidade", "Setor", "Início do aquisitivo", "Fim do aquisitivo", "Situação",
            "Direito", "Gozados na folha", "Pedidos no sistema", "Saldo", "Gozar até", "Quem programa", "Gestor",
            "Afastamento",
          ]}
          colunasDeData={["Início do aquisitivo", "Fim do aquisitivo", "Gozar até"]}
          rows={lista.map((l) => [
            l.matricula ?? "", l.nome ?? "", l.unidade ?? "", l.setor ?? "", l.aqInicio, l.aqFim,
            SITUACAO[l.situacao].rotulo, l.direito, l.gozadosFolha, l.pedidos, l.saldo, l.gozarAte,
            l.peloGestor ? "Gestor" : "Colaborador", l.gestor ?? "",
            l.afastamento ? rotuloSituacao(l.afastamento) : "",
          ])}
        />
      </div>

      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <input
          type="search" className="input" aria-label="Buscar colaborador"
          placeholder="Buscar colaborador por nome ou matrícula…"
          value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 320 }}
        />
        <div role="group" aria-label="Períodos" style={{ display: "inline-flex", gap: "0.35rem", flexWrap: "wrap" }}>
          {([
            ["completos", `Períodos completos (${pessoasEm(completos)})`, "Quem já pode tirar férias"],
            ["todos", `Todos (${pessoasEm(linhas)})`, "Inclui os períodos aquisitivos ainda em curso"],
          ] as const).map(([id, rotulo, dica]) => (
            <button
              key={id} type="button" aria-pressed={modo === id} title={dica}
              className={`btn btn-xs ${modo === id ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setModo(id)}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <select className="input" value={quemValido} onChange={(e) => setQuem(e.target.value)}
          aria-label="Quem programa" style={{ width: 260, fontSize: "0.82rem" }}>
          <option value="">Quem programa: todos</option>
          {opcoesQuem.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
        </select>
        {lista.length > 0 && (
          <span className="soft" style={{ fontSize: "0.8rem" }}>
            {pessoas} pessoa{pessoas > 1 ? "s" : ""}
            {lista.length > pessoas ? `, ${lista.length} períodos` : ""}
          </span>
        )}
      </div>

      {lista.length === 0 ? (
        q ? (
          <EmptyState title="Ninguém encontrado" description={`Nenhum colaborador desta lista corresponde a "${busca.trim()}".`} />
        ) : (
          <EmptyState
            title={modo === "completos" ? "Nenhum período completo a programar" : "Nada a programar"}
            description={modo === "completos"
              ? "Todos com período aquisitivo completo já programaram o saldo. Em \"Todos\" aparecem os períodos em curso."
              : "Ninguém neste recorte tem saldo de férias sem programar."}
          />
        )
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table table-linha">
            <thead>
              <tr>
                <th style={{ width: 70 }}>Matrícula</th>
                <th>Colaborador</th>
                <th>Unidade</th>
                <th>Setor</th>
                <th>Período aquisitivo</th>
                <th style={{ textAlign: "right" }}>Saldo</th>
                <th style={{ textAlign: "right" }}>Programado</th>
                <th>Gozar até</th>
                <th>Quem programa</th>
                <th>Situação</th>
                <th>Afastamento</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((l) => {
                const s = SITUACAO[l.situacao];
                const usado = l.direito - l.saldo;
                return (
                  <tr key={`${l.userId}|${l.aqInicio}`}>
                    <td className="tabular">{l.matricula ?? ""}</td>
                    <td style={{ fontWeight: 600 }}>
                      <span className="cell-trunc" style={{ maxWidth: 200 }} title={l.nome ?? undefined}>{shortName(l.nome)}</span>
                    </td>
                    <td className="muted">{l.unidade ?? ""}</td>
                    <td className="muted">
                      <span className="cell-trunc" style={{ maxWidth: 160 }} title={l.setor ?? undefined}>{l.setor ?? ""}</span>
                    </td>
                    <td className="muted">{periodoAquisitivo(l.aqInicio, l.aqFim)}</td>
                    <td className="tabular" style={{ textAlign: "right", fontWeight: 600 }}>{l.saldo}</td>
                    <td className="tabular muted" style={{ textAlign: "right" }} title={composicao(l) || undefined}>
                      {usado > 0 ? `${usado} de ${l.direito}` : ""}
                    </td>
                    <td className="muted">{formatDate(l.gozarAte)}</td>
                    <td>
                      <span className="cell-trunc" style={{ maxWidth: 170 }} title={l.peloGestor ? l.gestor ?? undefined : undefined}>
                        {quemProgramaDe(l)}
                      </span>
                    </td>
                    <td><Badge tone={s.tom} variant={s.tinta ? "tint" : "quiet"}>{s.rotulo}</Badge></td>
                    <td>{l.afastamento && <SituacaoBadge situacao={l.afastamento} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
