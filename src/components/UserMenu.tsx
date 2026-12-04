"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellOff, BookOpen, ChevronDown, Download, Lightbulb, LogOut, Moon, Shirt, Smartphone, Sun, UserRound, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/Avatar";
import { useAvatars } from "@/components/AvatarProvider";
import { ProfileDialog } from "@/components/ProfileDialog";
import { TamanhosDialog } from "@/components/TamanhosDialog";
import { STATUS_COR, STATUS_ROTULO, useChatStatus } from "@/components/chat/ChatPresenceProvider";
import { useChatVivo } from "@/components/chat/ChatLiveProvider";
import { StatusDropdown } from "@/components/chat/StatusDropdown";
import { useInstalacao } from "@/components/pwa/useInstalacao";
import { desligarPushAoSair, usePush, type EstadoPush } from "@/components/pwa/usePush";
import { setTheme } from "@/lib/actions/theme";
import { signOut } from "@/lib/actions/auth";
import { ROLE } from "@/lib/constants";
import type { Enums } from "@/types/database";
import type { Theme } from "@/lib/theme";

/** Menu do usuário: nome/avatar como gatilho; dentro, troca de tema e sair. */
export function UserMenu({
  userName,
  role,
  theme,
  variant = "topbar",
  mostrarConhecimento = false,
  mostrarSugestoes = false,
  onNavigate,
}: {
  userName: string | null | undefined;
  role: Enums<"member_role">;
  theme: Theme;
  /** "sidebar" = gatilho largo no rodapé, menu abre para cima */
  variant?: "topbar" | "sidebar";
  /** falso para quem o nível não libera a tela */
  mostrarConhecimento?: boolean;
  /** falso para quem não está numa empresa (owner de plataforma) */
  mostrarSugestoes?: boolean;
  /** fecha o menu lateral no celular ao trocar de tela */
  onNavigate?: () => void;
}) {
  const isSidebar = variant === "sidebar";
  const [open, setOpen] = useState(false);
  const [perfil, setPerfil] = useState(false);
  const [tamanhos, setTamanhos] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const { currentUserId } = useAvatars();
  // presença e alertas do chat: bolinha no avatar, troca de status e os
  // liga/desliga de som e prévia valem em qualquer tela, não só no /chat
  const { meuStatus, mudarStatus, ativo: chatAtivo } = useChatStatus();
  const { som, alternarSom, notificacoes, alternarNotificacoes } = useChatVivo();
  // aberto pelo ícone instalado, o atalho de instalar some
  const app = useInstalacao();

  /**
   * Onde o navegador instala direto (Chrome e Edge), um clique basta. Nos
   * outros (iPhone, Safari), a página /instalar mostra o passo a passo.
   */
  // notificações no celular deste aparelho (com o app fechado)
  const push = usePush();
  const rotuloPush: Partial<Record<EstadoPush, string>> = {
    ligado: "Ligadas", desligado: "Desligadas", bloqueado: "Bloqueadas", instalar: "Instale o app",
  };
  const alternarPush = async () => {
    if (push.estado === "instalar") { setOpen(false); router.push("/instalar"); return; }
    if (push.estado === "bloqueado") {
      toast.info("As notificações estão bloqueadas neste aparelho. Libere nas configurações do navegador (no iPhone, em Ajustes > Notificações) e tente de novo.");
      return;
    }
    if (push.estado === "ligado") {
      await push.desativar();
      toast.success("Notificações desligadas neste aparelho.");
      return;
    }
    const r = await push.ativar();
    if (r.ok) toast.success("Notificações ligadas. Um aviso de teste chega em instantes.");
    else if (r.motivo === "bloqueado") toast.info("As notificações não foram liberadas. Para ligar depois, libere nas configurações do navegador.");
    else toast.error(r.motivo);
  };
  const sair = () => start(async () => {
    // o aparelho deixa de receber os avisos de quem saiu
    await desligarPushAoSair();
    await signOut();
  });

  const instalarApp = async () => {
    setOpen(false);
    if (!app.podeInstalar) { router.push("/instalar"); return; }
    const r = await app.instalar();
    if (r === "aceito") toast.success("Aplicativo instalado.");
    else if (r === "indisponivel") router.push("/instalar");
  };

  // a chave do push vem antes do toque: no iPhone o pedido precisa sair do próprio toque
  const prepararPush = push.preparar;
  useEffect(() => { if (open) void prepararPush(); }, [open, prepararPush]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // compacto de propósito: no sidebar o menu abre para cima e não pode
  // engolir a navegação inteira
  const itemStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    width: "100%",
    padding: "0.35rem 0.6rem",
    background: "none",
    border: "none",
    borderRadius: "var(--mh-radius-sm)",
    fontSize: "0.78rem",
    color: "var(--mh-text-1)",
    cursor: "pointer",
    textAlign: "left",
    whiteSpace: "nowrap",
  };

  return (
    <div ref={ref} style={{ position: "relative", width: isSidebar ? "100%" : undefined }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={isSidebar ? "user-menu-trigger" : undefined}
        style={isSidebar ? {
          display: "flex", alignItems: "center", gap: "0.6rem", width: "100%",
          background: "none", border: "none", cursor: "pointer",
          padding: "0.5rem 0.6rem", borderRadius: "var(--mh-radius-md)", color: "inherit",
        } : {
          display: "flex", alignItems: "center", gap: "0.55rem",
          background: "none", border: "none", cursor: "pointer",
          padding: "0.2rem 0.3rem", borderRadius: "var(--mh-radius-md)", color: "inherit",
        }}
      >
        <span style={{ position: "relative", display: "flex", flexShrink: 0 }}>
          <Avatar name={userName} userId={currentUserId} />
          {chatAtivo && (
            <span
              aria-hidden
              title={`Chat: ${STATUS_ROTULO[meuStatus]}`}
              style={{
                position: "absolute", right: -1, bottom: -1, width: 11, height: 11,
                borderRadius: "50%", border: "2px solid var(--mh-surface-1)",
                background: STATUS_COR[meuStatus],
              }}
            />
          )}
        </span>
        {isSidebar && (
          <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
            <span style={{ display: "block", fontSize: "0.83rem", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{userName ?? "Usuário"}</span>
            <span className="soft" style={{ display: "block", fontSize: "0.7rem" }}>{ROLE[role]}</span>
          </span>
        )}
        <ChevronDown size={15} style={{ color: "var(--mh-text-3)", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s", flexShrink: 0 }} />
      </button>

      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            zIndex: 60,
            ...(isSidebar
              // pelo conteúdo: o menu lateral é mais estreito que a linha mais longa
              ? { left: 0, minWidth: "100%", width: "max-content", bottom: "calc(100% + 8px)" }
              : { minWidth: 210, right: 0, top: "calc(100% + 8px)" }),
            background: "var(--mh-surface-1)",
            border: "1px solid var(--mh-border)",
            boxShadow: "var(--mh-shadow-e2)",
            borderRadius: "var(--mh-radius-md)",
            padding: "0.3rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.05rem",
          }}
        >
          {/* no sidebar o gatilho logo abaixo já mostra nome e papel; repetir
              aqui só empurrava o menu para cima da navegação */}
          {!isSidebar && (
            <div style={{ padding: "0.3rem 0.6rem 0.45rem", borderBottom: "1px solid var(--mh-border)", marginBottom: "0.15rem" }}>
              <div style={{ fontSize: "0.8rem", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {userName ?? "Usuário"}
              </div>
              <div className="soft" style={{ fontSize: "0.68rem" }}>{ROLE[role]}</div>
            </div>
          )}

          {chatAtivo && (
            <>
              {/* o status num dropdown: rótulo à esquerda, pílula colorida à
                  direita, o mesmo controle da coluna do chat */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", padding: "0.2rem 0.6rem 0.3rem" }}>
                <span style={{ fontSize: "0.75rem", fontWeight: 600 }}>Status no chat</span>
                <StatusDropdown status={meuStatus} onMudar={mudarStatus} />
              </div>

              {/* som e prévia independentes: qualquer combinação, e com os
                  dois desligados fica só o contador do balão */}
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={som}
                style={itemStyle}
                onClick={alternarSom}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
              >
                {som ? <Volume2 size={14} /> : <VolumeX size={14} style={{ color: "var(--mh-text-3)" }} />}
                <span style={{ flex: 1 }}>Som de mensagem</span>
                <span className="soft" style={{ fontSize: "0.68rem" }}>{som ? "Ligado" : "Desligado"}</span>
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={notificacoes}
                style={itemStyle}
                onClick={alternarNotificacoes}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
              >
                {notificacoes ? <Bell size={14} /> : <BellOff size={14} style={{ color: "var(--mh-text-3)" }} />}
                <span style={{ flex: 1 }}>Prévia da mensagem</span>
                <span className="soft" style={{ fontSize: "0.68rem" }}>{notificacoes ? "Ligada" : "Desligada"}</span>
              </button>
              <div style={{ borderTop: "1px solid var(--mh-border)", margin: "0.15rem 0" }} />
            </>
          )}

          <button
            type="button"
            role="menuitem"
            style={itemStyle}
            onClick={() => { setPerfil(true); setOpen(false); }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
          >
            <UserRound size={14} />
            Meu perfil
          </button>

          {/* tamanhos de uniforme e EPI (LUIZ, 04/12/2026): todo colaborador
              informa e atualiza os próprios, inclusive quem só vê Férias */}
          <button
            type="button"
            role="menuitem"
            style={itemStyle}
            onClick={() => { setTamanhos(true); setOpen(false); }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
          >
            <Shirt size={14} />
            Meus tamanhos
          </button>

          {/* os dois saíram do menu lateral (LUIZ, 23/11/2026). O Banco segue o
              acesso por nível; Sugestões é de todos */}
          {mostrarConhecimento && (
            <Link
              href="/conhecimento"
              role="menuitem"
              style={{ ...itemStyle, textDecoration: "none" }}
              onClick={() => { setOpen(false); onNavigate?.(); }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <BookOpen size={14} />
              Banco de conhecimento
            </Link>
          )}

          {mostrarSugestoes && (
            <Link
              href="/sugestoes"
              role="menuitem"
              style={{ ...itemStyle, textDecoration: "none" }}
              onClick={() => { setOpen(false); onNavigate?.(); }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <Lightbulb size={14} />
              Sugestões
            </Link>
          )}

          <button
            type="button"
            role="menuitem"
            style={itemStyle}
            disabled={pending}
            onClick={() => start(async () => { await setTheme(next); router.refresh(); setOpen(false); })}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            {next === "dark" ? "Tema escuro" : "Tema claro"}
          </button>

          {app.pronto && !app.instalado && (
            <button
              type="button"
              role="menuitem"
              style={itemStyle}
              onClick={instalarApp}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <Download size={14} />
              Instalar aplicativo
            </button>
          )}

          {rotuloPush[push.estado] && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={push.estado === "ligado"}
              style={itemStyle}
              disabled={pending}
              onClick={() => start(alternarPush)}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <Smartphone size={14} style={push.estado === "ligado" ? undefined : { color: "var(--mh-text-3)" }} />
              <span style={{ flex: 1 }}>Notificações no aparelho</span>
              <span className="soft" style={{ fontSize: "0.68rem" }}>{rotuloPush[push.estado]}</span>
            </button>
          )}

          <form action={signOut} onSubmit={(e) => { e.preventDefault(); sair(); }}>
            <button
              type="submit"
              role="menuitem"
              disabled={pending}
              style={{ ...itemStyle, color: "var(--mh-danger)" }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <LogOut size={14} />
              Sair
            </button>
          </form>
        </div>
      )}

      {perfil && <ProfileDialog onClose={() => setPerfil(false)} />}
      {tamanhos && <TamanhosDialog onClose={() => setTamanhos(false)} />}
    </div>
  );
}
