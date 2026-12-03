import { requireContext, effectiveUnitFilter } from "@/lib/tenant";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { MeetingsBoard } from "@/components/MeetingsBoard";
import type { CalMeeting } from "@/components/RoomCalendar";
import type { Person } from "@/components/PeoplePicker";
import { moduleGate } from "@/lib/module-gate";
import { rotuloDaSala, salaNoEscopo, salasParaSeletor } from "@/lib/salas";

export default async function MeetingsPage() {
  const gate = await moduleGate("salas");
  if (gate) return gate;

  const { tenant, user, role, unitScope } = await requireContext();
  const supabase = await createClient();
  const scopeUnitIds = effectiveUnitFilter(unitScope);

  // Janela de datas para o calendário (evita carregar histórico inteiro e a
  // truncagem silenciosa do antigo limit(500)). Cobre folga p/ trás + horizonte
  // das séries (12 meses) p/ frente.
  const nowRef = new Date();
  const winStart = new Date(nowRef.getFullYear(), nowRef.getMonth() - 2, 1).toISOString();
  const winEnd = new Date(nowRef.getFullYear(), nowRef.getMonth() + 15, 1).toISOString();

  const [{ data: meetings }, { data: rooms }, { data: series }, { data: members }, { data: holidays }, { data: links }] = await Promise.all([
    // Os participantes vem ANINHADOS na reuniao, e nao numa consulta a parte.
    // Antes `meeting_participants` era lida sem empresa, sem limite e sem recorte
    // de data: as reunioes estavam cuidadosamente janeladas em ~17 meses e presas
    // a 5000, mas os participantes vinham do historico INTEIRO, para sempre, e a
    // maior parte era descartada logo depois. Aninhado, o recorte da reuniao vale
    // para eles tambem, e some uma ida ao banco.
    //
    // Paginado (LUIZ, 18/11/2026): o `.limit(5000)` de antes parava em 1000 sem
    // avisar, que é o teto do PostgREST (ver fetch-all.ts). O `id` desempata a
    // ordem, senão uma página pode repetir reunião e pular outra.
    fetchAll(() => supabase
      .from("meetings")
      .select("*, creator:profiles!created_by(full_name), meeting_participants(user_id)")
      .eq("tenant_id", tenant.id)
      .gte("starts_at", winStart)
      .lt("starts_at", winEnd)
      .order("starts_at", { ascending: false })
      .order("id")),
    // faltava o filtro de empresa: dependia so da RLS, diferente das demais
    // as desativadas vêm junto só para dar nome às reservas que já as usam
    supabase.from("rooms").select("id, name, color, capacity, location, resources, unit_id, is_active").eq("tenant_id", tenant.id).order("name"),
    // mesma ideia nas series: os participantes vem junto, ja escopados
    supabase.from("meeting_series").select("id, name, meeting_series_participants(user_id)").eq("tenant_id", tenant.id).eq("is_active", true).is("deleted_at", null).order("name"),
    fetchAll(() => supabase.from("memberships").select("user_id, profiles!memberships_user_id_fkey(full_name)").eq("tenant_id", tenant.id).eq("is_active", true).order("id")),
    supabase.from("holidays").select("day, name, unit_id").eq("tenant_id", tenant.id),
    // escopo de unidade: depende do unitScope (que ja veio do requireContext), nao
    // do resultado das consultas acima. Estava numa segunda onda sem precisar.
    scopeUnitIds
      ? supabase.from("meeting_series_units").select("series_id").in("unit_id", scopeUnitIds)
      : Promise.resolve({ data: null as { series_id: string }[] | null }),
  ]);
  // o feriado de uma unidade só aparece no recorte dela, com o nome da unidade
  const nomeDaUnidade = new Map(unitScope.todas.map((u) => [u.id, u.name]));
  const customHolidays = (holidays ?? [])
    .filter((h) => !h.unit_id || !scopeUnitIds || scopeUnitIds.includes(h.unit_id))
    .map((h) => ({ day: h.day, name: h.unit_id ? `${h.name} (${nomeDaUnidade.get(h.unit_id) ?? "unidade"})` : h.name }));

  // Salas por unidade (LUIZ, 25/11/2026): a sala e a reserva dela seguem o
  // seletor do topo; sala ainda sem unidade aparece em qualquer recorte. Com mais
  // de uma unidade, o nome leva a unidade ("Principal · MATRIZ"), inclusive a da
  // unidade que a pessoa não vê: numa reunião conjunta, as duas salas aparecem.
  const salasDoForm = salasParaSeletor(rooms ?? [], unitScope.todas);
  const rotulo = new Map(salasDoForm.map((s) => [s.id, rotuloDaSala(s)]));
  const salaPorId = new Map((rooms ?? []).map((r) => [r.id, r]));
  const comoCalRoom = (r: NonNullable<typeof rooms>[number]) => ({
    id: r.id, name: rotulo.get(r.id) ?? r.name, color: r.color, capacity: r.capacity, location: r.location, resources: r.resources ?? [],
  });

  // séries ligadas às unidades do escopo
  const scopeSeriesIds: Set<string> | null = links ? new Set(links.map((l) => l.series_id)) : null;

  const partsByMeeting = new Map<string, string[]>();
  for (const m of meetings ?? []) {
    const ps = (m.meeting_participants ?? []) as unknown as { user_id: string }[];
    partsByMeeting.set(m.id, ps.map((x) => x.user_id));
  }
  const localFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const toLocalInput = (iso: string) => localFmt.format(new Date(iso)).replace(" ", "T");

  const routines = (series ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    participantIds: ((s.meeting_series_participants ?? []) as unknown as { user_id: string }[]).map((x) => x.user_id),
  }));
  const people: Person[] = (members ?? [])
    .map((m) => ({ id: m.user_id, name: (m.profiles as { full_name: string | null } | null)?.full_name ?? "—" }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  /**
   * A reserva entra no recorte se ocupa uma sala da unidade, seja a reunião de
   * quem for, ou se a reunião é da unidade, mesmo com a sala em outra (a conjunta
   * aparece nas duas). A avulsa sem sala aparece sempre.
   */
  const noRecorte = (m: { room_ids: string[]; series_id: string | null }) =>
    !scopeUnitIds
    || m.room_ids.some((id) => salaPorId.has(id) && salaNoEscopo(salaPorId.get(id)?.unit_id, scopeUnitIds))
    || (m.series_id ? scopeSeriesIds?.has(m.series_id) ?? true : m.room_ids.length === 0);

  const calMeetings: CalMeeting[] = (meetings ?? [])
    .filter(noRecorte)
    .map((m) => {
    // as salas do recorte primeiro: a cor no calendário é a da unidade escolhida
    const salas = m.room_ids
      .map((id) => salaPorId.get(id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .sort((a, b) => Number(salaNoEscopo(b.unit_id, scopeUnitIds)) - Number(salaNoEscopo(a.unit_id, scopeUnitIds)));
    const creator = m.creator as { full_name: string | null } | null;
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      starts_at: m.starts_at,
      ends_at: m.ends_at,
      status: m.status,
      rooms: salas.map(comoCalRoom),
      salasFaltando: m.salas_faltando.map((id) => rotulo.get(id)).filter((n): n is string => !!n),
      created_by: m.created_by,
      creatorName: creator?.full_name ?? null,
      seriesId: m.series_id,
      participantIds: partsByMeeting.get(m.id) ?? [],
      startInput: toLocalInput(m.starts_at),
      endInput: toLocalInput(m.ends_at),
    };
  });
  const calRooms = (rooms ?? []).filter((r) => r.is_active && salaNoEscopo(r.unit_id, scopeUnitIds)).map(comoCalRoom);
  // detalhes (lugares, recursos) de qualquer sala que o formulário possa mostrar
  const detalhes = (rooms ?? []).map(comoCalRoom);

  return (
    <div>
      <MeetingsBoard meetings={calMeetings} rooms={calRooms} salasDoForm={salasDoForm} detalhes={detalhes} unidades={unitScope.units} todasUnidades={unitScope.todas} routines={routines} people={people} userId={user.id} role={role} customHolidays={customHolidays} />
    </div>
  );
}
