"use client";

import { useMemo, useState } from "react";
import { Mail, Phone, Search } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { LinkDaPessoa } from "@/components/pessoas/LinkDaPessoa";
import { shortName } from "@/lib/format";
import { plural } from "@/lib/feed";
import type { PessoaDoDiretorio } from "@/lib/pessoas";

const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Quantas pessoas aparecem antes de "Ver mais" (a lista toda passa de 300). */
const POR_VEZ = 60;

/**
 * O diretório "Pessoas" (LUIZ, 09/12/2026): quem é quem na empresa toda, com
 * cargo, setor, unidade, ramal e e-mail corporativo. A busca acha por nome,
 * cargo, setor, unidade, ramal ou e-mail; o cartão leva ao perfil.
 */
export function DiretorioPessoas({ pessoas }: { pessoas: PessoaDoDiretorio[] }) {
  const [busca, setBusca] = useState("");
  const [setor, setSetor] = useState("");
  const [limite, setLimite] = useState(POR_VEZ);

  const setores = useMemo(
    () => [...new Set(pessoas.map((p) => p.setor).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [pessoas],
  );

  const filtradas = useMemo(() => {
    const palavras = normalizar(busca.trim()).split(/\s+/).filter(Boolean);
    return pessoas.filter((p) => {
      if (setor && p.setor !== setor) return false;
      if (palavras.length === 0) return true;
      const texto = normalizar([p.nome, p.cargo, p.setor, p.subsetor, p.unidades.join(" "), p.ramal, p.email].filter(Boolean).join(" "));
      return palavras.every((w) => texto.includes(w));
    });
  }, [pessoas, busca, setor]);

  const visiveis = filtradas.slice(0, limite);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 420 }}>
          <Search size={15} aria-hidden className="soft" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} />
          <input className="input" placeholder="Buscar por nome, cargo, setor, ramal…" value={busca}
            onChange={(e) => { setBusca(e.target.value); setLimite(POR_VEZ); }} style={{ paddingLeft: 32 }} aria-label="Buscar pessoas" />
        </div>
        <select className="input" value={setor} onChange={(e) => { setSetor(e.target.value); setLimite(POR_VEZ); }}
          aria-label="Setor" style={{ flex: "0 1 220px" }}>
          <option value="">Todos os setores</option>
          {setores.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <span className="soft" style={{ fontSize: "0.8rem" }}>{plural(filtradas.length, "pessoa", "pessoas")}</span>
      </div>

      {filtradas.length === 0 ? (
        <div className="card"><EmptyState title="Ninguém encontrado" description="Tente outro nome ou tire o filtro de setor." /></div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 270px), 1fr))", gap: "0.65rem" }}>
          {visiveis.map((p) => <CartaoDaPessoa key={p.id} p={p} />)}
        </div>
      )}

      {filtradas.length > limite && (
        <button type="button" className="btn btn-ghost" onClick={() => setLimite((n) => n + POR_VEZ)} style={{ alignSelf: "center" }}>
          Ver mais ({filtradas.length - limite})
        </button>
      )}
    </div>
  );
}

function CartaoDaPessoa({ p }: { p: PessoaDoDiretorio }) {
  const onde = [p.setor, p.unidades.join(", ")].filter(Boolean).join(" · ");
  const linha = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;
  return (
    <div className="card" style={{ padding: "0.75rem 0.85rem", display: "flex", gap: "0.7rem", alignItems: "flex-start", minWidth: 0 }}>
      <LinkDaPessoa id={p.id} title={`Ver o perfil de ${p.nome}`} style={{ flexShrink: 0, display: "inline-flex" }}>
        <Avatar name={p.nome} userId={p.id} path={p.avatar} size={44} />
      </LinkDaPessoa>
      <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 1 }}>
        <LinkDaPessoa id={p.id} title={p.nome} style={{ fontWeight: 600, fontSize: "0.9rem", ...linha }}>{shortName(p.nome)}</LinkDaPessoa>
        {p.cargo && <span style={{ fontSize: "0.8rem", ...linha }} title={p.cargo}>{p.cargo}</span>}
        {onde && <span className="soft" style={{ fontSize: "0.76rem", ...linha }} title={onde}>{onde}</span>}
        {(p.ramal || p.email) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 1, marginTop: "0.25rem", fontSize: "0.78rem" }}>
            {p.ramal && <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Phone size={12} aria-hidden className="soft" /> Ramal {p.ramal}</span>}
            {p.email && (
              <a href={`mailto:${p.email}`} title={p.email} style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--mh-primary-500)", minWidth: 0 }}>
                <Mail size={12} aria-hidden style={{ flexShrink: 0 }} /> <span style={linha}>{p.email}</span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
