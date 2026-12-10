"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardList,
  AlertTriangle, CalendarCheck, CalendarDays, ChevronDown, ClipboardCheck, DoorOpen, Lock,
  Contact, House, LayoutGrid, Layers, MessageCircle, NotebookPen, Settings, ShieldCheck, Headset, Users, Wrench,
  Boxes, BookMarked, Presentation, Store, MessageSquareWarning, HeartPulse, Triangle,
} from "lucide-react";
import { BrandLogo, BrandWordmark, BrandOwnerSignature, SHOW_BRAND_OWNER } from "./BrandLogo";
import { UserMenu } from "./UserMenu";
import { NavPending } from "./ui/NavPending";
import {
  MODULE_BY_KEY, MODULE_GROUPS, NAV_ORDER, modulesInGroup, permitidoPeloPapel,
  type GroupKey, type ModuleDef, type ModuleKey, type ModuleState,
} from "@/lib/modules";
import type { Enums } from "@/types/database";
import type { Theme } from "@/lib/theme";

const SZ = 16;

// ícones ficam no cliente; a estrutura vem do registry (src/lib/modules.ts)
const GROUP_ICONS: Record<GroupKey, React.ReactNode> = {
  g_reunioes: <CalendarCheck size={SZ} />,
  g_rotina: <NotebookPen size={SZ} />,
  g_pessoas: <Users size={SZ} />,
  g_ferramentas: <Wrench size={SZ} />,
  g_sdpo: <LayoutGrid size={SZ} />,
  g_seguranca: <ShieldCheck size={SZ} />,
};
const MODULE_ICONS: Partial<Record<ModuleKey, React.ReactNode>> = {
  acoes: <ClipboardList size={SZ} />,
  dashboard: <House size={SZ} />,
  pessoas: <Contact size={SZ} />,
  calendario: <CalendarDays size={SZ} />,
  chamados: <Headset size={SZ} />,
  chat: <MessageCircle size={SZ} />,
  venda_interna: <Store size={SZ} />,
  // cavalete de sala de aula: o módulo é de capacitação, não de diploma
  treinamentos: <Presentation size={SZ} />,
  portaria: <DoorOpen size={SZ} />,
  multas_avarias: <AlertTriangle size={SZ} />,
  cinco_s: <Boxes size={SZ} />,
  padroes: <BookMarked size={SZ} />,
  auditoria: <ClipboardCheck size={SZ} />,
  configuracoes: <Settings size={SZ} />,
  admin: <Layers size={SZ} />,
  // segurança: o balão é o relato da operação, o pulso é o acidente e o
  // triângulo é a própria pirâmide
  seg_relatos: <MessageSquareWarning size={SZ} />,
  seg_acidentes: <HeartPulse size={SZ} />,
  seg_piramide: <Triangle size={SZ} />,
};
const GROUP_LABEL = Object.fromEntries(MODULE_GROUPS.map((g) => [g.key, g.label])) as Record<GroupKey, string>;

export function Sidebar({
  role,
  isHr = false,
  isGente = false,
  isAjustaEquipe = false,
  isSeguranca = false,
  veAusentes = false,
  isSuperAdmin = false,
  moduleState,
  construction,
  platformOnly = false,
  userName,
  theme,
  open = false,
  onNavigate,
}: {
  role: Enums<"member_role">;
  /** marca do Departamento Pessoal (`memberships.is_hr`): atribuição, combina com qualquer perfil */
  isHr?: boolean;
  /** marca da Área de Gente (`memberships.is_gente`): só leitura do pessoal */
  isGente?: boolean;
  /** marca "Ajusta equipes do setor" (`memberships.is_ajusta_equipe`) */
  isAjustaEquipe?: boolean;
  /** Equipe de Segurança (`seg_equipe`): entra na tela Tamanhos */
  isSeguranca?: boolean;
  /** marca "Vê os ausentes do momento" (`is_ve_ausentes`) */
  veAusentes?: boolean;
  isSuperAdmin?: boolean;
  /** estado resolvido no servidor (entitlement por unidade) */
  moduleState: Record<ModuleKey, ModuleState>;
  /** módulos marcados como "em construção" (global) */
  construction: ModuleKey[];
  /** owner de plataforma (sem empresa): mostra só o Painel ADM */
  platformOnly?: boolean;
  userName?: string | null;
  theme?: Theme;
  open?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const underWork = new Set(construction);
  /**
   * Papel primeiro (regra comum em `permitidoPeloPapel`), depois o estado do
   * módulo, que já traz a venda da unidade e o acesso por nível da pessoa.
   */
  const visible = (m: ModuleDef) => {
    // owner de plataforma sem empresa: só o Painel ADM
    if (platformOnly) return m.key === "admin";
    if (!permitidoPeloPapel(m, { role, isHr, isGente, isAjustaEquipe, isSeguranca, veAusentes, isSuperAdmin })) return false;
    return moduleState[m.key] !== "hidden";
  };

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const groupChildren = (g: GroupKey) => modulesInGroup(g).filter(visible);

  // Um grupo aberto por vez (sanfona): abrir outro fecha o anterior. Começa
  // aberto o grupo da tela atual (LUIZ, 18/11/2026).
  const [openGroup, setOpenGroup] = useState<GroupKey | null>(
    () => MODULE_GROUPS.find((g) => groupChildren(g.key).some((c) => isActive(c.href)))?.key ?? null,
  );

  return (
    <aside className={`app-sidebar${open ? " app-sidebar-open" : ""}`}>
      <Link href="/dashboard" className="brand-block" onClick={onNavigate}>
        <BrandLogo size={32} radius={9} />
        <span>
          <BrandWordmark />
          {SHOW_BRAND_OWNER && <span className="brand-sub"><BrandOwnerSignature /></span>}
        </span>
        <NavPending />
      </Link>

      <nav className="nav-list">
        {NAV_ORDER.map((entry) => {
          if (entry.type === "module") {
            const m = MODULE_BY_KEY[entry.key];
            if (!visible(m)) return null;
            const active = isActive(m.href);
            const locked = moduleState[m.key] === "locked";
            // cadeado ganha do capacete: mesma precedência do moduleGate
            const building = !locked && underWork.has(m.key);
            return (
              <Link
                key={m.key}
                href={m.href}
                onClick={onNavigate}
                className={`nav-item${active ? " nav-item-active" : ""}${locked || building ? " nav-locked" : ""}`}
                aria-current={active ? "page" : undefined}
                title={locked ? "Módulo não contratado" : building ? "Em construção" : undefined}
              >
                {MODULE_ICONS[m.key]}
                <span style={{ flex: 1 }}>{m.label}</span>
                {locked && <Lock size={12} aria-label="Não contratado" />}
                <NavPending />
              </Link>
            );
          }

          // grupo: só aparece se algum filho estiver visível
          const children = groupChildren(entry.key);
          if (children.length === 0) return null;
          const active = children.some((c) => isActive(c.href));
          const isOpen = openGroup === entry.key;
          return (
            <div key={entry.key}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenGroup(isOpen ? null : entry.key)}
                className={`nav-item nav-group${active ? " nav-group-active" : ""}`}
              >
                {GROUP_ICONS[entry.key]}
                <span style={{ flex: 1, textAlign: "left" }}>{GROUP_LABEL[entry.key]}</span>
                <ChevronDown size={14} className={`nav-chevron${isOpen ? " nav-chevron-open" : ""}`} />
              </button>
              {isOpen && (
                <div className="nav-children">
                  {children.map((child) => {
                    const cActive = isActive(child.href);
                    const locked = moduleState[child.key] === "locked";
                    const building = !locked && underWork.has(child.key);
                    return (
                      <Link
                        key={child.key}
                        href={child.href}
                        onClick={onNavigate}
                        className={`nav-child${cActive ? " nav-child-active" : ""}${locked || building ? " nav-locked" : ""}`}
                        aria-current={cActive ? "page" : undefined}
                        title={locked ? "Módulo não contratado" : building ? "Em construção" : undefined}
                      >
                        <span className="nav-dot" />
                        <span style={{ flex: 1 }}>{child.label}</span>
                        {locked && <Lock size={11} aria-label="Não contratado" />}
                        <NavPending />
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {userName !== undefined && theme && (
        <div style={{ flexShrink: 0, marginTop: "0.5rem", paddingTop: "0.5rem", borderTop: "1px solid var(--mh-border)" }}>
          <UserMenu
            userName={userName}
            role={role}
            theme={theme}
            variant="sidebar"
            mostrarConhecimento={visible(MODULE_BY_KEY.conhecimento)}
            mostrarSugestoes={visible(MODULE_BY_KEY.sugestoes)}
            mostrarComunicados={visible(MODULE_BY_KEY.comunicados)}
            onNavigate={onNavigate}
          />
        </div>
      )}
    </aside>
  );
}
