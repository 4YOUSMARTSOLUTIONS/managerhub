"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { RoomCalendar, type CalMeeting, type CalRoom, type View } from "./RoomCalendar";
import { NewMeetingDialog, type Prefill, type Routine } from "./NewMeetingDialog";
import { MeetingsTable } from "./MeetingsTable";
import type { Person } from "./PeoplePicker";
import type { SalaDaUnidade } from "@/lib/salas";
import type { Enums } from "@/types/database";

export function MeetingsBoard({
  meetings,
  rooms,
  salasDoForm,
  detalhes,
  unidades,
  todasUnidades,
  routines,
  people,
  userId,
  role,
  customHolidays = [],
}: {
  meetings: CalMeeting[];
  /** as do recorte do topo: filtro e legenda do calendário */
  rooms: CalRoom[];
  /** todas, com a unidade: o formulário escolhe uma por unidade */
  salasDoForm: SalaDaUnidade[];
  /** lugares e recursos de cada sala */
  detalhes: CalRoom[];
  /** as unidades que a pessoa vê */
  unidades: { id: string; name: string }[];
  todasUnidades: { id: string; name: string }[];
  routines: Routine[];
  people: Person[];
  userId: string;
  role: Enums<"member_role">;
  customHolidays?: { day: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<Prefill | undefined>(undefined);
  const [editing, setEditing] = useState<CalMeeting | null>(null);
  const [roomFilter, setRoomFilter] = useState<string>("all");
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState<Date>(() => new Date());

  const openNew = (p?: Prefill) => {
    setEditing(null);
    setPrefill(p);
    setOpen(true);
  };
  const openEdit = (m: CalMeeting) => {
    setEditing(m);
    setPrefill(undefined);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        title="Salas de reuniões"
        subtitle="Agende e acompanhe a ocupação das salas."
        action={
          <button className="btn btn-primary" onClick={() => openNew()}>
            Agendar reunião
          </button>
        }
      />

      <div style={{ marginBottom: "1.5rem" }}>
        <RoomCalendar
          meetings={meetings}
          rooms={rooms}
          onNew={openNew}
          onEdit={openEdit}
          roomFilter={roomFilter}
          onRoomFilterChange={setRoomFilter}
          view={view}
          onViewChange={setView}
          cursor={cursor}
          onCursorChange={setCursor}
          customHolidays={customHolidays}
        />
      </div>

      <MeetingsTable
        meetings={meetings}
        roomFilter={roomFilter}
        view={view}
        cursor={cursor}
        userId={userId}
        role={role}
        onEdit={openEdit}
      />

      <NewMeetingDialog open={open} onClose={() => setOpen(false)} initial={prefill} editing={editing} salas={salasDoForm} detalhes={detalhes} unidades={unidades} todasUnidades={todasUnidades} routines={routines} people={people} customHolidays={customHolidays} />
    </>
  );
}
