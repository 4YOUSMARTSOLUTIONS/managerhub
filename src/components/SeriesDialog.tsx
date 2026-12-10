"use client";

import { salasDoTexto, type SalaDaUnidade } from "@/lib/salas";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { saveSeries, parseTorPdf, parseTorExcel, getNiveisDeReuniao, type ContentRow } from "@/lib/actions/meeting-records";
import type { ParsedTor } from "@/lib/tor-parser";
import { PERIODICITY } from "@/lib/constants";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { LIMITE_SEM_CONFIRMAR, niveisComPessoas, pessoasDosNiveis, type NiveisDeReuniao } from "@/lib/reuniao-niveis";
import { PeoplePicker, type Person } from "./PeoplePicker";
import { SalasPorUnidade } from "./SalasPorUnidade";
import { Avatar } from "@/components/ui/Avatar";
import { confirmDialog } from "@/components/ui/confirm";
import { InfoHint } from "@/components/ui/InfoHint";
import { MultiSelect } from "@/components/ui/MultiSelect";

/** a sala com a unidade (25/11/2026): o seletor mostra só as das unidades da reunião */
export type Room = SalaDaUnidade;
export type Unit = { id: string; name: string };

export type SeriesData = {
  id: string;
  name: string;
  periodicity: string;
  nextDate: string | null;
  /** só quando a próxima foi movida para outro horário */
  nextTime: string | null;
  startTime: string | null;
  autoBook: boolean;
  objetivo: string | null;
  owner: string | null;
  ownerUserId: string | null;
  ownerUserName: string | null;
  /** uma sala por unidade (01/12/2026) */
  roomIds: string[];
  /** os nomes delas, com a unidade */
  salas: string[];
  isOnline: boolean;
  participantsText: string | null;
  durationMin: number | null;
  durationUnit: string;
  content: ContentRow[];
  generalRules: string[];
  howTo: string[];
  /** a lista efetiva: escolhidos um a um e quem veio pelo nível */
  participantIds: string[];
  manualIds: string[];
  hierarquiaIds: string[];
  /** tirados à mão de um nível ligado: não voltam quando a lista se atualiza */
  foraIds: string[];
  unitIds: string[];
  unitNames: string[];
  isPrivate: boolean;
  /** aparece no Calendário da empresa (as reuniões gerais) */
  noCalendario?: boolean;
};

const PERIOD_OPTS = Object.entries(PERIODICITY) as [string, string][];

/** A reunião já está salva: aqui só se lê o aviso e fecha, para não salvar duas vezes. */
function SalvoComAvisos({ nome, avisos, onClose }: { nome: string; avisos: string[]; onClose: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "8vh 1rem", zIndex: 60, overflowY: "auto" }}>
      <div className="card" role="alertdialog" aria-label="Reunião salva, com avisos" style={{ width: "100%", maxWidth: 520, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>Reunião salva. Confira os avisos</h2>
          <p className="muted" style={{ margin: "0.15rem 0 0", fontSize: "0.85rem" }}>{nome}</p>
        </div>
        <div style={{ padding: "1.1rem 1.25rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          {avisos.map((a, i) => (
            <p key={i} style={{ fontSize: "0.85rem", margin: 0, color: "var(--mh-text-1)", background: "var(--mh-warning-soft)", borderLeft: "3px solid var(--mh-warning)", padding: "0.55rem 0.7rem", borderRadius: 8 }}>{a}</p>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "0.9rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-primary" onClick={onClose}>Entendi</button>
        </div>
      </div>
    </div>
  );
}

function ListEditor({ items, onChange, placeholder }: { items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const set = (i: number, v: string) => onChange(items.map((x, idx) => (idx === i ? v : x)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
      {items.map((it, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "20px 1fr 32px", gap: "0.4rem", alignItems: "center" }}>
          <span className="soft" style={{ fontSize: "0.8rem", textAlign: "right" }}>{i + 1}.</span>
          <input className="input" value={it} onChange={(e) => set(i, e.target.value)} placeholder={placeholder} />
          <button type="button" className="icon-btn icon-btn-danger" onClick={() => onChange(items.filter((_, idx) => idx !== i))} title="Remover" style={{ width: 32, height: 32 }}>×</button>
        </div>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...items, ""])} style={{ alignSelf: "flex-start" }}>+ Adicionar</button>
    </div>
  );
}

function ContentEditor({ rows, onChange }: { rows: ContentRow[]; onChange: (v: ContentRow[]) => void }) {
  const set = (i: number, patch: Partial<ContentRow>) => onChange(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
      {rows.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "20px 1fr 90px 90px 32px", gap: "0.4rem" }} className="soft">
          <span /><span style={{ fontSize: "0.72rem", fontWeight: 600 }}>Item</span>
          <span style={{ fontSize: "0.72rem", fontWeight: 600 }}>Tempo</span>
          <span style={{ fontSize: "0.72rem", fontWeight: 600 }}>Dono</span><span />
        </div>
      )}
      {rows.map((r, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "20px 1fr 90px 90px 32px", gap: "0.4rem", alignItems: "center" }}>
          <span className="soft" style={{ fontSize: "0.8rem", textAlign: "right" }}>{i + 1}.</span>
          <input className="input" value={r.item} onChange={(e) => set(i, { item: e.target.value })} placeholder="Tema / assunto" />
          <input className="input" value={r.tempo} onChange={(e) => set(i, { tempo: e.target.value })} placeholder="15 min" />
          <input className="input" value={r.dono} onChange={(e) => set(i, { dono: e.target.value })} placeholder="GC" />
          <button type="button" className="icon-btn icon-btn-danger" onClick={() => onChange(rows.filter((_, idx) => idx !== i))} title="Remover" style={{ width: 32, height: 32 }}>×</button>
        </div>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...rows, { item: "", tempo: "", dono: "" }])} style={{ alignSelf: "flex-start" }}>+ Item da pauta</button>
    </div>
  );
}

export function SeriesDialog({
  open,
  onClose,
  people,
  rooms,
  units,
  todasUnidades,
  series,
}: {
  open: boolean;
  onClose: () => void;
  people: Person[];
  rooms: Room[];
  /** as que a pessoa vê: são as que ela pode marcar */
  units: Unit[];
  /** todas as da empresa: dão nome às unidades que a reunião já tem */
  todasUnidades: Unit[];
  series?: SeriesData;
}) {
  const editing = !!series;
  const [name, setName] = useState("");
  const [periodicity, setPeriodicity] = useState("mensal");
  const [nextDate, setNextDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [autoBook, setAutoBook] = useState(false);
  const [objetivo, setObjetivo] = useState("");
  const [owner, setOwner] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [roomIds, setRoomIds] = useState<string[]>([]);
  const [isOnline, setIsOnline] = useState(false);
  const [participantsText, setParticipantsText] = useState("");
  const [durationMin, setDurationMin] = useState("");
  const [durationUnit, setDurationUnit] = useState("min");
  const [content, setContent] = useState<ContentRow[]>([]);
  const [generalRules, setGeneralRules] = useState<string[]>([]);
  const [howTo, setHowTo] = useState<string[]>([]);
  const [manuais, setManuais] = useState<string[]>([]);
  const [niveis, setNiveis] = useState<string[]>([]);
  const [fora, setFora] = useState<string[]>([]);
  const [dadosNiveis, setDadosNiveis] = useState<NiveisDeReuniao | null>(null);
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [isPrivate, setIsPrivate] = useState(false);
  const [noCalendario, setNoCalendario] = useState(false);
  const [error, setError] = useState("");
  /** salvou, e há o que a pessoa precise saber: a tela fica aberta com os avisos */
  const [avisos, setAvisos] = useState<string[]>([]);
  const [imported, setImported] = useState("");
  const [pending, start] = useTransition();
  const [importing, startImport] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (open) {
      setName(series?.name ?? "");
      setPeriodicity(series?.periodicity ?? "mensal");
      setNextDate(series?.nextDate ?? "");
      setStartTime(series?.startTime ? series.startTime.slice(0, 5) : "");
      setAutoBook(series?.autoBook ?? false);
      setObjetivo(series?.objetivo ?? "");
      setOwner(series?.owner ?? "");
      setOwnerUserId(series?.ownerUserId ?? "");
      setRoomIds(series?.roomIds ?? []);
      setIsOnline(series?.isOnline ?? false);
      setParticipantsText(series?.participantsText ?? "");
      setDurationMin(series?.durationMin != null ? String(series.durationMin) : "");
      setDurationUnit(series?.durationUnit ?? "min");
      setContent(series?.content ?? []);
      setGeneralRules(series?.generalRules ?? []);
      setHowTo(series?.howTo ?? []);
      setManuais(series?.manualIds ?? []);
      setNiveis(series?.hierarquiaIds ?? []);
      setFora(series?.foraIds ?? []);
      setUnitIds(series?.unitIds ?? []);
      setIsPrivate(series?.isPrivate ?? false);
      setNoCalendario(series?.noCalendario ?? false);
      setError(""); setImported(""); setAvisos([]);
    }
    // só ao abrir: com a tela aberta, a página pode se atualizar sozinha, e isso
    // não pode desfazer o que a pessoa já preencheu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, series?.id]);

  // a cada abertura: quem está em cada nível pode ter mudado desde a última
  useEffect(() => {
    if (!open) return;
    let vivo = true;
    getNiveisDeReuniao().then((d) => { if (vivo) setDadosNiveis(d); }).catch(() => {});
    return () => { vivo = false; };
  }, [open]);

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  // enquanto os níveis não chegam, vale o que estava gravado
  const doNivel = useMemo(
    () => (dadosNiveis
      ? pessoasDosNiveis(dadosNiveis, niveis, unitIds)
      : (series?.participantIds ?? []).filter((id) => !(series?.manualIds ?? []).includes(id))),
    [dadosNiveis, niveis, unitIds, series],
  );
  const lista = useMemo(() => {
    const tirados = new Set(fora);
    const ids = [...new Set([...manuais, ...doNivel.filter((id) => !tirados.has(id))])];
    return ids.sort((a, b) => (byId.get(a)?.name ?? "").localeCompare(byId.get(b)?.name ?? "", "pt-BR"));
  }, [manuais, doNivel, fora, byId]);
  const nomeDoNivel = useMemo(() => {
    const nomes = new Map((dadosNiveis?.niveis ?? []).map((n) => [n.id, n.nome]));
    const marcados = new Set(niveis);
    return new Map((dadosNiveis?.pessoas ?? [])
      .filter((p) => marcados.has(p.nivel))
      .map((p) => [p.id, nomes.get(p.nivel) ?? ""]));
  }, [dadosNiveis, niveis]);
  const opcoesNiveis = useMemo(() => {
    const comPessoas = new Map(niveisComPessoas(dadosNiveis, unitIds).map((n) => [n.id, n.pessoas.length]));
    return (dadosNiveis?.niveis ?? [])
      // marcado continua na lista mesmo sem ninguém, para poder desmarcar
      .filter((n) => comPessoas.has(n.id) || niveis.includes(n.id))
      .map((n) => ({ value: n.id, label: `${n.nome} (${comPessoas.get(n.id) ?? 0})` }));
  }, [dadosNiveis, unitIds, niveis]);

  if (!open) return null;

  // quem só vê a Matriz também edita reunião conjunta: a unidade que a reunião
  // já tem aparece, senão "Todas" a tiraria em silêncio
  const daReuniao = new Set([...units.map((u) => u.id), ...(series?.unitIds ?? [])]);
  const unidadesDaTela = todasUnidades.filter((u) => daReuniao.has(u.id));
  // desmarcar a unidade tira a sala dela
  const mudarUnidades = (novas: string[]) => {
    const sairam = new Set(unitIds.filter((id) => !novas.includes(id)));
    const unidadeDaSala = new Map(rooms.map((r) => [r.id, r.unitId]));
    setUnitIds(novas);
    setRoomIds((atuais) => atuais.filter((id) => !sairam.has(unidadeDaSala.get(id) ?? "")));
  };

  const retirados = fora.filter((id) => doNivel.includes(id)).length;

  // busca e X da lista: quem sai de um nível ligado fica em `fora`, senão voltaria
  const mudarLista = (ids: string[]) => {
    const novos = new Set(ids);
    const atuais = new Set(lista);
    const entrou = ids.filter((id) => !atuais.has(id));
    const saiu = lista.filter((id) => !novos.has(id));
    setManuais((prev) => [...prev.filter((id) => !saiu.includes(id)), ...entrou]);
    setFora((prev) => [...prev.filter((id) => !entrou.includes(id)), ...saiu.filter((id) => doNivel.includes(id))]);
  };

  const mudarNiveis = async (novos: string[]) => {
    const acrescentados = novos.filter((n) => !niveis.includes(n));
    if (acrescentados.length > 0) {
      const atuais = new Set(lista);
      const chegam = pessoasDosNiveis(dadosNiveis, acrescentados, unitIds).filter((id) => !atuais.has(id));
      if (chegam.length > LIMITE_SEM_CONFIRMAR) {
        const ok = await confirmDialog({
          title: `Adicionar ${chegam.length} pessoas?`,
          message: autoBook
            ? "Elas entram na reunião e quem tem e-mail recebe o convite ao salvar."
            : "Elas entram na lista de participantes desta reunião.",
          confirmLabel: "Adicionar",
        });
        if (!ok) return;
      }
    }
    setNiveis(novos);
  };

  // aplica o TOR interpretado (PDF ou Excel) aos campos do formulário
  const applyParsed = (d: ParsedTor) => {
    if (d.name) setName(d.name);
    if (d.objetivo) setObjetivo(d.objetivo);
    if (d.owner) setOwner(d.owner);
    if (d.participantsText) setParticipantsText(d.participantsText);
    if (d.periodicity) setPeriodicity(d.periodicity);
    if (d.durationValue != null) { setDurationMin(String(d.durationValue)); setDurationUnit(d.durationUnit ?? "min"); }
    if (d.content?.length) setContent(d.content);
    if (d.generalRules?.length) setGeneralRules(d.generalRules);
    if (d.howTo?.length) setHowTo(d.howTo);
    // local: interpreta texto -> online + sala
    if (d.locationText) {
      if (/online|zoom|teams|meet|remoto|h[ií]brid/i.test(d.locationText)) setIsOnline(true);
      const achadas = salasDoTexto(d.locationText, rooms, todasUnidades, unitIds);
      if (achadas.length > 0) setRoomIds(achadas);
    }
    setImported("Campos preenchidos a partir do arquivo. Revise e selecione os usuários participantes.");
  };

  const onImport = (file: File) => {
    setError(""); setImported("");
    const fd = new FormData();
    const isExcel = /\.xlsx?$/i.test(file.name) || /sheet|excel/i.test(file.type);
    startImport(async () => {
      const naoFoi = await juntarArquivos(fd, [{ campo: "file", arquivos: [file] }]);
      if (naoFoi) { setError(naoFoi); return; }
      const res = isExcel ? await parseTorExcel(fd) : await parseTorPdf(fd);
      if (!res.ok) { setError(res.error); return; }
      applyParsed(res.data);
    });
  };

  const submit = () => {
    setError("");
    if (!name.trim()) { setError("Informe o nome da reunião."); return; }
    if (!objetivo.trim()) { setError("Informe o objetivo da reunião."); return; }
    if (!owner.trim()) { setError("Informe o dono (cargo/descrição)."); return; }
    if (!periodicity) { setError("Selecione a frequência."); return; }
    if (!nextDate) { setError("Informe a data da próxima reunião."); return; }
    if (!startTime) { setError("Informe o horário de início."); return; }
    if (!durationMin || Number(durationMin) <= 0) { setError("Informe a duração da reunião."); return; }
    if (!ownerUserId) { setError("Selecione o usuário responsável (dono)."); return; }
    if (unitIds.length === 0) { setError("Selecione ao menos uma unidade."); return; }
    if (!isOnline && roomIds.length === 0) {
      setError(unitIds.length > 1
        ? "Escolha a sala de ao menos uma unidade ou marque a reunião como online."
        : "Selecione uma sala ou marque a reunião como online.");
      return;
    }
    if (!participantsText.trim()) { setError("Descreva os participantes (ex.: “Todos os gerentes do comercial”)."); return; }
    if (lista.length === 0) { setError("Selecione ao menos um usuário participante."); return; }
    if (content.filter((c) => c.item.trim()).length === 0) { setError("Adicione ao menos um item no Conteúdo / Pauta."); return; }
    if (generalRules.filter((r) => r.trim()).length === 0) { setError("Informe ao menos uma Regra Geral."); return; }
    if (howTo.filter((r) => r.trim()).length === 0) { setError("Informe ao menos um item em Como Realizar."); return; }
    start(async () => {
      const res = await saveSeries({
        id: series?.id,
        name, periodicity, next_date: nextDate, next_date_antes: series ? series.nextDate ?? "" : undefined,
        start_time: startTime, auto_book: autoBook,
        is_private: isPrivate,
        no_calendario: noCalendario && !isPrivate,
        objetivo, owner, owner_user_id: ownerUserId,
        room_ids: roomIds, is_online: isOnline, participants_text: participantsText,
        duration_min: durationMin, duration_unit: durationUnit,
        content: content.filter((c) => c.item.trim()),
        general_rules: generalRules.filter((r) => r.trim()),
        how_to: howTo.filter((r) => r.trim()),
        participants: manuais,
        units: unitIds,
        hierarquias: niveis,
        // quem já não está nos níveis marcados não precisa continuar barrado
        fora: dadosNiveis ? fora.filter((id) => doNivel.includes(id)) : fora,
      });
      if (res.error) { setError(res.error); return; }
      router.refresh();
      if (res.avisos?.length) setAvisos(res.avisos);
      else onClose();
    });
  };

  if (avisos.length > 0) return <SalvoComAvisos nome={name} avisos={avisos} onClose={onClose} />;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 1rem", zIndex: 60, overflowY: "auto" }}>
      <div className="card" style={{ width: "100%", maxWidth: 680, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>{editing ? "Editar reunião (TOR)" : "Nova reunião (TOR)"}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)" }}>×</button>
        </div>

        <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>
          {/* Importar TOR (PDF ou Excel) */}
          <div style={{ background: "var(--surface-2)", borderRadius: 9, padding: "0.8rem 1rem", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
            <div style={{ fontSize: "0.85rem" }}>
              <strong>Importar TOR de um PDF ou Excel padrão</strong>
              <div className="muted" style={{ fontSize: "0.8rem" }}>Preenche os campos automaticamente se o arquivo estiver no padrão SDPO.</div>
            </div>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
            <button type="button" className="btn btn-ghost btn-sm" disabled={importing} onClick={() => fileRef.current?.click()}>
              {importing ? "Lendo arquivo…" : "↑ Importar TOR"}
            </button>
          </div>
          {imported && <p style={{ color: "var(--mh-success)", fontSize: "0.82rem", margin: 0, background: "var(--mh-success-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>{imported}</p>}

          {/* Privacidade */}
          <div>
            <label className="label">Privacidade <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <div style={{ display: "inline-flex", border: "1px solid var(--mh-border)", borderRadius: "var(--mh-radius-md)", overflow: "hidden" }}>
              <button type="button" onClick={() => setIsPrivate(false)}
                className={`btn btn-sm ${!isPrivate ? "btn-primary" : "btn-ghost"}`} style={{ borderRadius: 0 }}>Pública</button>
              <button type="button" onClick={() => setIsPrivate(true)}
                className={`btn btn-sm ${isPrivate ? "btn-primary" : "btn-ghost"}`} style={{ borderRadius: 0 }}>Privada</button>
            </div>
            <p className="soft" style={{ fontSize: "0.78rem", margin: "0.3rem 0 0" }}>
              {isPrivate
                ? "Privada: apenas os participantes, o dono e gerentes veem esta reunião e as ações vinculadas a ela."
                : "Pública: todos os usuários da empresa podem ver esta reunião e suas ações."}
            </p>
            {/* Calendário da empresa (LUIZ, 10/12/2026): só as reuniões gerais
                (Kick off, CIPA, OBZ); as do dia a dia ficam fora */}
            {!isPrivate && (
              <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", fontSize: "0.85rem", cursor: "pointer", marginTop: "0.6rem" }}>
                <input type="checkbox" className="mh-switch" role="switch" checked={noCalendario} onChange={(e) => setNoCalendario(e.target.checked)} />
                <span>
                  Mostrar no Calendário da empresa
                  <span className="soft" style={{ display: "block", fontSize: "0.76rem" }}>
                    Para as reuniões gerais (Kick off, CIPA, OBZ). As do dia a dia ficam só em Reuniões e Salas.
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* Unidades */}
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.35rem" }}>
              <label className="label" style={{ margin: 0 }}>Unidades <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              {unidadesDaTela.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => mudarUnidades(unitIds.length === unidadesDaTela.length ? [] : unidadesDaTela.map((u) => u.id))}
                >
                  {unitIds.length === unidadesDaTela.length ? "Limpar" : "Todas"}
                </button>
              )}
            </div>
            {unidadesDaTela.length === 0 ? (
              <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>Nenhuma unidade cadastrada. Cadastre em Configurações → Empresa.</p>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem 0.9rem" }}>
                {unidadesDaTela.map((u) => {
                  const checked = unitIds.includes(u.id);
                  return (
                    <label key={u.id} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => mudarUnidades(e.target.checked ? [...unitIds, u.id] : unitIds.filter((x) => x !== u.id))}
                      />
                      {u.name}
                    </label>
                  );
                })}
              </div>
            )}
            <p className="soft" style={{ fontSize: "0.78rem", margin: "0.3rem 0 0" }}>
              Marque todas se a reunião reúne as unidades juntas, ou selecione apenas a(s) unidade(s) específica(s).
            </p>
          </div>

          <div>
            <label className="label">Nome da reunião <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Reunião de Planejamento do Mês" />
          </div>

          <div>
            <label className="label">Objetivo <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <textarea className="textarea" value={objetivo} onChange={(e) => setObjetivo(e.target.value)} placeholder="Para que serve esta reunião…" style={{ minHeight: 60 }} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
            <div>
              <label className="label">Dono <span style={{ color: "var(--mh-danger)" }}>*</span> <span className="soft">(cargo/descrição)</span></label>
              <input className="input" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Ex.: Gerente Comercial" />
            </div>
            <div>
              <label className="label">Frequência <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              <select className="select" value={periodicity} onChange={(e) => setPeriodicity(e.target.value)}>
                {PERIOD_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Usuário responsável <span style={{ color: "var(--mh-danger)" }}>*</span> <span className="soft">(dono)</span></label>
            <PeoplePicker
              people={people}
              selected={ownerUserId ? [ownerUserId] : []}
              onChange={(ids) => setOwnerUserId(ids[0] ?? "")}
              single
              placeholder="Buscar o usuário responsável…"
            />
          </div>

          {/* Local: uma sala por unidade marcada acima + online */}
          <div>
            <label className="label">Local <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem 0.8rem", alignItems: "center" }}>
              <div style={{ flex: "1 1 250px", minWidth: 0 }}>
                <SalasPorUnidade
                  salas={rooms}
                  unidades={todasUnidades}
                  marcadas={unitIds}
                  value={roomIds}
                  onChange={setRoomIds}
                  vazio={unitIds.length > 1 ? "Sem sala" : isOnline ? "Sem sala física (somente online)" : "Selecione a sala…"}
                />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.85rem", whiteSpace: "nowrap" }}>
                <input type="checkbox" className="mh-switch" role="switch" checked={isOnline} onChange={(e) => setIsOnline(e.target.checked)} />
                {roomIds.length > 0 ? "Também online" : "Online"}
              </label>
            </div>
            <p className="soft" style={{ fontSize: "0.78rem", margin: "0.3rem 0 0" }}>
              {unitIds.length > 1
                ? "Escolha uma sala por unidade, ou deixe uma delas sem sala. Se a equipe de alguma unidade participar online, marque “Também online”. Sem nenhuma sala, marque “Online”."
                : "Presencial: escolha a sala. Marque “Também online” para híbrida. Para uma reunião somente online, deixe sem sala e marque “Online”."}
            </p>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "0.8rem", alignItems: "end" }}>
            <div>
              <label className="label">Duração <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              <input type="number" min={1} step="any" className="input" value={durationMin} onChange={(e) => setDurationMin(e.target.value)} placeholder="120" />
            </div>
            <div>
              <label className="label">Unidade</label>
              <select className="select" value={durationUnit} onChange={(e) => setDurationUnit(e.target.value)}>
                <option value="min">Minutos</option>
                <option value="h">Horas</option>
              </select>
            </div>
            <div>
              <label className="label" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                Próxima reunião <span style={{ color: "var(--mh-danger)" }}>*</span>
                <InfoHint label="Sobre a próxima reunião">
                  As datas seguintes contam a partir desta. Se a reunião atrasar ou for antecipada, a próxima continua no dia de sempre. Em domingo, feriado ou dia não trabalhado, ela passa para o próximo dia útil, e a seguinte volta ao dia de sempre. Para mudar o dia de vez, altere esta data.
                </InfoHint>
              </label>
              <input type="date" className="input" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
            </div>
            <div>
              <label className="label">Horário <span style={{ color: "var(--mh-danger)" }}>*</span></label>
              <input type="time" className="input" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
          </div>

          {/* Auto-reserva + convite recorrente */}
          <div style={{ background: "var(--surface-2)", borderRadius: 9, padding: "0.7rem 1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "0.55rem", cursor: "pointer" }}>
                <input type="checkbox" className="mh-switch" role="switch" checked={autoBook} onChange={(e) => setAutoBook(e.target.checked)} />
                <strong>Reservar sala e enviar convites automaticamente (Outlook)</strong>
              </label>
              <InfoHint label="Sobre a reserva e os convites automáticos">
                Reserva a sala de cada unidade no calendário de salas e envia um convite recorrente por e-mail aos participantes. Reserva 12 meses à frente, ou 30 dias quando a frequência for diária. Se uma sala já estiver ocupada numa data, as outras são reservadas e você é avisado. Mudar a sala, a duração ou o nome também atualiza as próximas reservas, menos as editadas uma a uma.
              </InfoHint>
            </div>
          </div>

          <div>
            <label className="label">Participantes <span style={{ color: "var(--mh-danger)" }}>*</span> <span className="soft">(descrição — ex.: “Todos os gerentes do comercial”)</span></label>
            <input className="input" value={participantsText} onChange={(e) => setParticipantsText(e.target.value)} placeholder="Descrição dos participantes (vem do PDF ou manual)" />
          </div>

          <div>
            <label className="label">
              Usuários participantes <span style={{ color: "var(--mh-danger)" }}>*</span>{" "}
              <span className="soft">{lista.length > 0 ? `(${lista.length} na lista)` : "(selecione no sistema)"}</span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "flex-start" }}>
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <PeoplePicker people={people} selected={lista} onChange={mudarLista} ocultarSelecionados />
              </div>
              {unitIds.length > 0 && (
                <div style={{ paddingTop: "0.3rem" }}>
                  <MultiSelect
                    inline
                    label="Adicionar por hierarquia"
                    allLabel="nenhuma"
                    options={opcoesNiveis}
                    selected={niveis}
                    onChange={(v) => { void mudarNiveis(v); }}
                    carregando={!dadosNiveis}
                  />
                </div>
              )}
            </div>
            {unitIds.length === 0 && (
              <p className="soft" style={{ fontSize: "0.78rem", margin: "0.3rem 0 0" }}>
                Marque ao menos uma unidade para adicionar por hierarquia.
              </p>
            )}
            {lista.length > 0 && (
              <div style={{ border: "1px solid var(--border)", borderRadius: 9, maxHeight: 220, overflowY: "auto", marginTop: "0.5rem" }}>
                {lista.map((id) => {
                  const p = byId.get(id);
                  const nivel = manuais.includes(id) ? null : nomeDoNivel.get(id);
                  return (
                    <div key={id} style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.3rem 0.3rem 0.3rem 0.6rem", borderBottom: "1px solid var(--border)", fontSize: "0.85rem" }}>
                      <Avatar name={p?.name ?? "?"} userId={id} />
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p?.name}>{p?.name ?? "—"}</span>
                      {nivel && <span className="soft" style={{ fontSize: "0.75rem", flexShrink: 0 }}>{nivel}</span>}
                      <button
                        type="button"
                        aria-label={`Remover ${p?.name ?? "participante"} da reunião`}
                        title="Remover da reunião"
                        onClick={() => mudarLista(lista.filter((x) => x !== id))}
                        style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", width: 26, height: 26, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 6, flexShrink: 0 }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {niveis.length > 0 && (
              <p className="soft" style={{ fontSize: "0.78rem", margin: "0.35rem 0 0" }}>
                A lista acompanha a hierarquia nas unidades marcadas: quem entrar ou sair desses níveis entra ou sai da reunião.
                {retirados > 0 && (
                  <>
                    {" "}{retirados === 1 ? "1 pessoa retirada à mão não volta." : `${retirados} pessoas retiradas à mão não voltam.`}{" "}
                    <button
                      type="button"
                      onClick={() => setFora([])}
                      style={{ background: "none", border: "none", padding: 0, color: "var(--mh-primary-500)", cursor: "pointer", fontSize: "inherit", textDecoration: "underline" }}
                    >
                      Trazer de volta
                    </button>
                  </>
                )}
              </p>
            )}
          </div>

          <div>
            <label className="label">Regras Gerais <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <ListEditor items={generalRules} onChange={setGeneralRules} placeholder="Ex.: Não interrompa quem estiver falando." />
          </div>

          <div>
            <label className="label">Como Realizar <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <ListEditor items={howTo} onChange={setHowTo} placeholder="Ex.: O dono deve definir o calendário do mês…" />
          </div>

          <div>
            <label className="label">Conteúdo / Pauta <span style={{ color: "var(--mh-danger)" }}>*</span></label>
            <ContentEditor rows={content} onChange={setContent} />
          </div>

          {error && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0, background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>{error}</p>}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={submit}>
            {pending ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}
