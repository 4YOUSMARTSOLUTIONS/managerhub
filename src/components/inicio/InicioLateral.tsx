"use client";

import { useState } from "react";
import Link from "next/link";
import { BriefcaseBusiness, Cake, CalendarDays, ChevronRight, Megaphone, Sparkles, Video } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { ComunicadoModal } from "@/components/comunicados/ComunicadoModal";
import { shortName } from "@/lib/format";
import type { ComunicadoRecente, DataProxima, ParaVoce, ReuniaoProxima } from "@/lib/inicio";

const DATAS_NA_LISTA = 6;

/**
 * A coluna da direita do Início (LUIZ, 07/12/2026): o que espera a pessoa,
 * as próximas reuniões dela, os comunicados recentes, os aniversariantes da
 * semana e, separado, quem completa tempo de casa. Cada bloco some quando não tem nada.
 */
export function InicioLateral({
  paraVoce, reunioes, comunicados, datas,
}: {
  /** null quando a pessoa não vê a tela de Ações */
  paraVoce: ParaVoce | null;
  /** null quando a pessoa não vê a tela de Reuniões */
  reunioes: ReuniaoProxima[] | null;
  comunicados: ComunicadoRecente[];
  datas: DataProxima[];
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const [vistos, setVistos] = useState<Set<string>>(new Set());
  // aniversário (nascimento) e tempo de casa (admissão) em quadros separados (LUIZ, 08/12/2026)
  const aniversarios = datas.filter((d) => d.tipo === "aniversario");
  const tempoDeCasa = datas.filter((d) => d.tipo === "empresa");

  const pendencias = paraVoce
    ? [
        { n: paraVoce.acoesAtrasadas, rotulo: paraVoce.acoesAtrasadas === 1 ? "ação atrasada" : "ações atrasadas", href: "/acoes", atraso: true },
        { n: paraVoce.acoesNoPrazo, rotulo: paraVoce.acoesNoPrazo === 1 ? "ação no prazo" : "ações no prazo", href: "/acoes", atraso: false },
        { n: paraVoce.comunicadosNaoVistos, rotulo: paraVoce.comunicadosNaoVistos === 1 ? "comunicado por abrir" : "comunicados por abrir", href: "/comunicados", atraso: false },
      ].filter((p) => p.n > 0)
    : [];

  return (
    <aside style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      {pendencias.length > 0 && (
        <Bloco icone={<Sparkles size={15} />} titulo="Para você">
          {pendencias.map((p) => (
            <Link key={p.rotulo} href={p.href} className="inicio-linha">
              <strong style={{ fontSize: "1.05rem", minWidth: 28, color: p.atraso ? "var(--mh-danger)" : "var(--mh-text-1)" }}>{p.n}</strong>
              <span style={{ flex: 1 }}>{p.rotulo}</span>
              <ChevronRight size={14} className="soft" aria-hidden />
            </Link>
          ))}
        </Bloco>
      )}

      {reunioes && reunioes.length > 0 && (
        <Bloco icone={<CalendarDays size={15} />} titulo="Próximas reuniões" link={{ href: "/reunioes", rotulo: "Ver todas" }}>
          {reunioes.map((r) => (
            <Link key={r.id} href="/reunioes" className="inicio-linha" title={r.nome}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="cell-trunc" style={{ display: "block", fontWeight: 600 }}>{r.nome}</span>
                <span className="soft" style={{ fontSize: "0.76rem", display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {r.quando}{r.online && <><span>·</span><Video size={12} aria-hidden /> on-line</>}
                </span>
              </span>
            </Link>
          ))}
        </Bloco>
      )}

      {comunicados.length > 0 && (
        <Bloco icone={<Megaphone size={15} />} titulo="Comunicados recentes" link={{ href: "/comunicados", rotulo: "Ver todos" }}>
          {comunicados.map((c) => {
            const novo = !c.visto && !vistos.has(c.id);
            return (
              <button key={c.id} type="button" className="inicio-linha" onClick={() => { setAberto(c.id); setVistos((v) => new Set(v).add(c.id)); }} title={c.titulo}>
                {novo
                  ? <span aria-label="Ainda não aberto" style={{ width: 7, height: 7, borderRadius: 999, background: "var(--mh-primary-500)", flexShrink: 0 }} />
                  : <span style={{ width: 7, flexShrink: 0 }} />}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="cell-trunc" style={{ display: "block", fontWeight: novo ? 700 : 500 }}>{c.titulo}</span>
                  <span className="soft" style={{ fontSize: "0.76rem" }}>{c.quando}</span>
                </span>
              </button>
            );
          })}
        </Bloco>
      )}

      {aniversarios.length > 0 && (
        <ListaDeDatas icone={<Cake size={15} />} titulo="Aniversariantes da semana" datas={aniversarios} />
      )}

      {tempoDeCasa.length > 0 && (
        <ListaDeDatas icone={<BriefcaseBusiness size={15} />} titulo="Tempo de casa" datas={tempoDeCasa} />
      )}

      {aberto && <ComunicadoModal id={aberto} onClose={() => setAberto(null)} />}
    </aside>
  );
}

/**
 * Uma lista de datas da semana (aniversariantes ou tempo de casa). Os de hoje
 * sempre aparecem; dos outros dias, até completar a lista curta, com "Ver mais".
 */
function ListaDeDatas({ icone, titulo, datas }: { icone: React.ReactNode; titulo: string; datas: DataProxima[] }) {
  const [todas, setTodas] = useState(false);
  const curtas = datas.filter((d, i) => d.hoje || i < DATAS_NA_LISTA);
  const visiveis = todas ? datas : curtas;
  return (
    <Bloco icone={icone} titulo={titulo}>
      {visiveis.map((d) => (
        <div key={d.userId} className="inicio-linha" style={{ cursor: "default" }} title={d.nome}>
          <Avatar name={d.nome} userId={d.userId} path={d.avatar} size={30} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="cell-trunc" style={{ display: "block", fontWeight: 600 }}>{shortName(d.nome)}</span>
            {d.tipo === "empresa" && <span className="soft" style={{ fontSize: "0.76rem" }}>{d.motivo}</span>}
          </span>
          <span style={{ fontSize: "0.76rem", fontWeight: d.hoje ? 700 : 500, color: d.hoje ? "var(--mh-primary-500)" : "var(--mh-text-2)", whiteSpace: "nowrap" }}>{d.quando}</span>
        </div>
      ))}
      {datas.length > curtas.length && (
        <button type="button" className="inicio-linha soft" onClick={() => setTodas((v) => !v)} style={{ justifyContent: "center", fontSize: "0.78rem" }}>
          {todas ? "Ver menos" : `Ver mais ${datas.length - curtas.length}`}
        </button>
      )}
    </Bloco>
  );
}

function Bloco({ icone, titulo, link, children }: { icone: React.ReactNode; titulo: string; link?: { href: string; rotulo: string }; children: React.ReactNode }) {
  return (
    <section className="card" style={{ padding: "0.75rem 0.6rem 0.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0 0.4rem 0.4rem", fontSize: "0.82rem", fontWeight: 700 }}>
        <span style={{ color: "var(--mh-primary-500)", display: "inline-flex" }}>{icone}</span>
        {titulo}
        <span style={{ flex: 1 }} />
        {link && <Link href={link.href} className="soft" style={{ fontSize: "0.74rem", fontWeight: 500 }}>{link.rotulo}</Link>}
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>{children}</div>
    </section>
  );
}
