"use client";

import { createContext, useCallback, useContext, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { ScrollText } from "lucide-react";
import { DetailModal } from "@/components/ui/DetailModal";
import { aceitarRegrasDoFeed } from "@/lib/actions/feed";

/**
 * Regras de uso do Feed (LUIZ, 08/12/2026), escritas a partir das políticas
 * de rede interna de empresas de referência (Unimed-Rio no Workplace, modelo
 * da Microsoft para o Viva Engage, políticas do LinkedIn).
 *
 * MUDOU O TEXTO? Suba a versão em `public.feed_regras_versao()` numa migração:
 * todos aceitam de novo na próxima publicação ou comentário.
 *
 * O aceite é pedido na primeira publicação e no primeiro comentário (curtir
 * não pede). O link "Regras de uso do Feed" abre o texto a qualquer momento.
 */

export type SituacaoDasRegras = { versao: number; aceitoEm: string | null };
type Acao = "publicar" | "comentar" | "ler";

type Contexto = {
  aceitas: boolean;
  /** resolve true quando a pessoa já aceitou ou aceita agora; false se cancelar */
  garantir: (acao: Exclude<Acao, "ler">) => Promise<boolean>;
  abrir: () => void;
};

const RegrasCtx = createContext<Contexto | null>(null);

export function useRegrasDeUso(): Contexto {
  const c = useContext(RegrasCtx);
  if (!c) throw new Error("useRegrasDeUso fora do RegrasDeUsoProvider");
  return c;
}

export function RegrasDeUsoProvider({ empresa, inicial, children }: { empresa: string; inicial: SituacaoDasRegras; children: React.ReactNode }) {
  const [aceitoEm, setAceitoEm] = useState<string | null>(inicial.aceitoEm);
  const [janela, setJanela] = useState<{ acao: Acao; resolver?: (ok: boolean) => void } | null>(null);
  const [aceitando, start] = useTransition();

  const garantir = useCallback((acao: Exclude<Acao, "ler">) => {
    if (aceitoEm) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => setJanela({ acao, resolver: resolve }));
  }, [aceitoEm]);

  const abrir = useCallback(() => setJanela({ acao: "ler" }), []);

  function fechar() {
    janela?.resolver?.(false);
    setJanela(null);
  }

  function aceitar() {
    start(async () => {
      const r = await aceitarRegrasDoFeed();
      if (r.error) { toast.error(r.error); return; }
      setAceitoEm(new Date().toISOString());
      janela?.resolver?.(true);
      setJanela(null);
      if (janela?.acao === "ler") toast.success("Regras de uso aceitas.");
    });
  }

  const valor = useMemo(() => ({ aceitas: !!aceitoEm, garantir, abrir }), [aceitoEm, garantir, abrir]);
  const rotulo = janela?.acao === "publicar" ? "Li e aceito, publicar" : janela?.acao === "comentar" ? "Li e aceito, comentar" : "Li e aceito";

  return (
    <RegrasCtx.Provider value={valor}>
      {children}
      {janela && (
        <DetailModal
          open
          onClose={fechar}
          title="Regras de uso do Feed"
          width="md"
          footer={aceitoEm ? (
            <>
              <span className="soft" style={{ fontSize: "0.8rem" }}>
                Você aceitou estas regras em {new Date(aceitoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}.
              </span>
              <button type="button" className="btn btn-ghost" onClick={fechar}>Fechar</button>
            </>
          ) : (
            <>
              <span className="soft" style={{ fontSize: "0.78rem", flex: "1 1 220px" }}>
                Ao clicar em &quot;Li e aceito&quot;, você declara que leu e concorda com estas Regras de uso.
              </span>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button type="button" className="btn btn-ghost" onClick={fechar} disabled={aceitando}>Cancelar</button>
                <button type="button" className="btn btn-primary" onClick={aceitar} disabled={aceitando}>
                  {aceitando ? "Registrando…" : rotulo}
                </button>
              </div>
            </>
          )}
        >
          <TextoDasRegras empresa={empresa} />
        </DetailModal>
      )}
    </RegrasCtx.Provider>
  );
}

/** O link que abre as regras a qualquer momento (embaixo da caixa de publicar). */
export function LinkRegrasDeUso() {
  const { abrir } = useRegrasDeUso();
  return (
    <button type="button" onClick={abrir} className="soft"
      style={{ background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit", fontSize: "0.74rem", display: "inline-flex", alignItems: "center", gap: 4 }}>
      <ScrollText size={12} aria-hidden /> Regras de uso do Feed
    </button>
  );
}

function Secao({ numero, titulo, children }: { numero: number; titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.35rem" }}>{numero}. {titulo}</h3>
      {children}
    </section>
  );
}

const lista: React.CSSProperties = { margin: 0, paddingLeft: "1.15rem", listStyle: "disc", display: "flex", flexDirection: "column", gap: "0.3rem" };
const sublista: React.CSSProperties = { ...lista, listStyle: "circle", marginTop: "0.3rem" };

function TextoDasRegras({ empresa }: { empresa: string }) {
  return (
    <div style={{ fontSize: "0.86rem", lineHeight: 1.55, display: "flex", flexDirection: "column", gap: "0.95rem" }}>
      <p style={{ margin: 0 }}>
        O Feed é o espaço de comunicação de todos os colaboradores da <strong>{empresa}</strong> no Manager HUB. Ele existe
        para aproximar as equipes. Para que continue sendo um ambiente seguro e agradável para todos, quem publica, comenta
        ou curte se compromete a seguir as regras abaixo, que complementam o Código de Conduta da empresa.
      </p>

      <Secao numero={1} titulo="Para que serve o Feed">
        <ul style={lista}>
          <li>Compartilhar conquistas e resultados da equipe.</li>
          <li>Reconhecer o bom trabalho de um colega.</li>
          <li>Dar boas-vindas, celebrar aniversários e tempo de casa.</li>
          <li>Divulgar campanhas, eventos, ações de segurança e dicas úteis para o trabalho.</li>
        </ul>
      </Secao>

      <Secao numero={2} titulo="Respeito acima de tudo">
        <ul style={lista}>
          <li>Trate todos com cordialidade, como faria pessoalmente. Discordar é permitido, ofender não.</li>
          <li>
            Não são aceitos:
            <ul style={sublista}>
              <li>ofensa, palavrão, deboche ou apelido pejorativo;</li>
              <li>ameaça, assédio moral ou sexual e intimidação (bullying);</li>
              <li>qualquer forma de discriminação: por cor, raça, origem, gênero, orientação sexual, religião, idade, deficiência, condição social ou cargo.</li>
            </ul>
          </li>
          <li>Elogie em público. Críticas e cobranças sobre o trabalho de alguém devem ser feitas em particular.</li>
        </ul>
      </Secao>

      <Secao numero={3} titulo="Imagem e privacidade das pessoas">
        <ul style={lista}>
          <li>Publique foto de colegas somente com a concordância deles. Se alguém pedir para retirar, retire.</li>
          <li>Fotos de crianças, somente dos seus filhos ou com autorização dos pais.</li>
          <li>Não divulgue dados pessoais de ninguém: CPF, telefone, endereço, salário, atestado, informações de saúde, situação familiar ou disciplinar.</li>
        </ul>
      </Secao>

      <Secao numero={4} titulo="Sigilo e segurança da informação">
        <ul style={lista}>
          <li>O que é publicado no Feed é interno. Não tire print nem compartilhe fora da empresa, em redes sociais ou grupos de mensagens, sem autorização.</li>
          <li>Não publique informações confidenciais: resultados financeiros, preços, negociações, dados de clientes, fornecedores e parceiros, ou projetos ainda não divulgados.</li>
          <li>Atenção ao fundo das fotos. Não devem aparecer telas de sistema, documentos, quadros de metas, crachás nem áreas de acesso restrito.</li>
          <li>Sua senha é pessoal. Não publique pela conta de outra pessoa nem permita que publiquem pela sua.</li>
        </ul>
      </Secao>

      <Secao numero={5} titulo="Conteúdo adequado ao ambiente de trabalho">
        <ul style={lista}>
          <li>
            Não são permitidos:
            <ul style={sublista}>
              <li>conteúdo sexual, violento ou que incentive drogas ou atividades ilegais;</li>
              <li>propaganda político-partidária e campanha eleitoral;</li>
              <li>provocações religiosas ou entre torcidas que possam gerar conflito;</li>
              <li>vendas, rifas, pedidos de dinheiro, correntes e propaganda de produtos ou serviços;</li>
              <li>boatos e notícias falsas. Confirme a informação antes de compartilhar.</li>
            </ul>
          </li>
          <li>Use apenas imagens e textos que sejam seus ou que você tenha direito de usar.</li>
        </ul>
      </Secao>

      <Secao numero={6} titulo="Cada assunto no canal certo">
        <ul style={lista}>
          <li>Reclamações e conflitos com colegas ou com a liderança: converse com seu gestor ou com o Departamento Pessoal.</li>
          <li>Assédio, fraude, risco à segurança ou conduta antiética: procure a Ouvidoria da empresa. Esses casos precisam de sigilo e de encaminhamento, que o Feed não oferece.</li>
          <li>Pedidos de serviço: abra um chamado. Ideias para o sistema: use Sugestões.</li>
        </ul>
      </Secao>

      <Secao numero={7} titulo="Uso fora do horário de trabalho">
        <ul style={lista}>
          <li>Fora da sua jornada, o acesso ao Feed é livre e opcional. Por ser opcional, esse acesso não configura hora extra.</li>
          <li>Ninguém pode exigir que você leia, publique ou responda algo pelo Feed fora do horário de trabalho.</li>
        </ul>
      </Secao>

      <Secao numero={8} titulo="Responsabilidade e moderação">
        <ul style={lista}>
          <li>Você é responsável pelo que publica e comenta. Tudo aparece com o seu nome e pode ser visto por todos os colaboradores.</li>
          <li>Qualquer pessoa pode denunciar uma publicação ou um comentário pelo botão &quot;Denunciar&quot;. Quem publicou não fica sabendo quem denunciou.</li>
          <li>O proprietário e os administradores do Manager HUB podem retirar do ar, sem aviso prévio, o que estiver em desacordo com estas regras. Mesmo excluída, a publicação continua registrada no sistema.</li>
          <li>O descumprimento destas regras ou do Código de Conduta da empresa pode resultar nas medidas previstas nas normas internas e na legislação trabalhista, de acordo com a gravidade e a repetição.</li>
        </ul>
      </Secao>

      <div style={{ background: "var(--mh-surface-2)", borderRadius: 10, padding: "0.7rem 0.85rem" }}>
        <strong>Na dúvida, não publique.</strong>{" "}Antes de enviar, pergunte a si mesmo: &quot;Eu diria isso em voz alta, na frente dos meus colegas e do meu gestor?&quot;
      </div>
    </div>
  );
}
