"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { DetailModal } from "@/components/ui/DetailModal";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { setUserPassword } from "@/lib/actions/users";
import { initialActionState } from "@/lib/actions/types";
import { shortName } from "@/lib/format";

/**
 * "Redefinir senha" no perfil da pessoa (16/12/2026). Pensado para a marca
 * "Redefine senha" (o TI), que não entra no cadastro de colaboradores; serve
 * também a proprietário, administrador e DP. Só aparece quando o banco diz que
 * quem está logado pode redefinir a senha DESTA pessoa (`pode_redefinir_senha`),
 * e a gravação passa pela mesma regra (`admin_set_password`).
 */
export function BotaoRedefinirSenha({ alvoId, nome }: { alvoId: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();

  function salvar(form: HTMLFormElement) {
    const fd = new FormData(form);
    fd.set("user_id", alvoId);
    setErro(null);
    iniciar(async () => {
      const r = await setUserPassword(initialActionState, fd);
      if (r.error) { setErro(r.error); return; }
      setAberto(false);
      toast.success(`Senha redefinida. ${shortName(nome)} vai criar uma senha nova no próximo acesso.`);
    });
  }

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setErro(null); setAberto(true); }} style={{ gap: "0.35rem" }}
        title="Definir uma senha provisória para esta pessoa entrar">
        <KeyRound size={14} /> Redefinir senha
      </button>
      <DetailModal
        open={aberto}
        onClose={() => setAberto(false)}
        title={`Redefinir senha · ${shortName(nome)}`}
        width="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setAberto(false)} disabled={salvando}>Cancelar</button>
            <button type="submit" form="redefinir-senha" className="btn btn-primary" disabled={salvando}>
              {salvando ? "Salvando…" : "Salvar senha"}
            </button>
          </>
        }
      >
        <form id="redefinir-senha" onSubmit={(e) => { e.preventDefault(); salvar(e.currentTarget); }}
          style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
          <p style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.5 }}>
            Passe a senha provisória para a pessoa. No primeiro acesso ela é obrigada a criar uma senha nova, e a
            redefinição fica registrada no log do sistema.
          </p>
          <div>
            <label className="label" htmlFor="nova-senha">Senha provisória</label>
            <PasswordInput id="nova-senha" autoComplete="new-password" minLength={8} placeholder="Mínimo 8 caracteres" />
          </div>
          {erro && (
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-danger)", background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
              {erro}
            </p>
          )}
        </form>
      </DetailModal>
    </>
  );
}
