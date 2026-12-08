"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Smile } from "lucide-react";

/**
 * Seletor de emoji para o texto da publicação e do comentário: um botão que
 * abre a grade, com busca por palavra ("festa", "obrigado"). Insere onde o
 * cursor estava. Lista de emojis da extranet Berry's (gestaoberrys-4you).
 */

type Campo = HTMLTextAreaElement | HTMLInputElement;
type Emoji = { simbolo: string; termos: string };

const grupos = [
  {
    nome: "Rostos",
    itens: `😀:feliz sorriso|😃:alegre sorriso|😄:rindo feliz|😁:sorriso dentes|😆:gargalhada|😅:suor sorriso|🤣:gargalhada chao|😂:riso lagrimas|🙂:sorriso leve|🙃:invertido|😉:piscadela|😊:timido feliz|😇:anjo|🥰:apaixonado coracao|😍:amor olhos|🤩:encantado estrelas|😘:beijo|😗:beijinho|😚:beijo olhos fechados|😋:gostoso lingua|😛:lingua|😜:brincadeira piscadela|🤪:maluco|😎:oculos legal|🤓:nerd|🥳:festa aniversario|😏:sorriso malicioso|😌:aliviado|😔:triste|😢:choro lagrima|😭:chorando|😡:bravo raiva|😱:assustado susto|😮:surpreso|😴:sono dormindo|🤔:pensando duvida|🫣:espiando|🥹:emocionado|😷:mascara|🤗:abraco`,
  },
  {
    nome: "Gestos",
    itens: `👍:joia positivo|👎:negativo|👏:palmas aplauso|🙌:celebrar maos|👋:oi tchau|🤝:aperto de maos acordo|🙏:obrigado gratidao|💪:forca|👌:perfeito ok|✌️:paz vitoria|🤞:sorte dedos cruzados|🤟:amor gesto|🤘:rock|🫶:coracao maos|👐:maos abertas|🤲:oferecer|👊:soco|✊:punho|🤛:soco esquerda|🤜:soco direita|☝️:apontar cima|👇:apontar baixo|👈:apontar esquerda|👉:apontar direita|👆:dedo cima|🫵:voce apontar|🤚:mao levantada|✋:pare mao|🖐️:mao aberta|🖖:saudacao|🤙:telefone|🤌:dedos juntos|🤏:pequeno|✍️:escrever|💅:unhas|🤳:selfie|🙋:pergunta levantar mao|🙆:ok pessoa|🙅:nao pessoa|🤦:frustracao`,
  },
  {
    nome: "Comemoração",
    itens: `🎉:festa confete|🎊:festa confete bola|🥳:festa aniversario|🎈:balao|🎂:bolo aniversario|🧁:bolinho festa|🎁:presente|🏆:trofeu conquista|🥇:medalha ouro|🥈:medalha prata|🥉:medalha bronze|🏅:medalha premio|🎖️:premio|✨:brilho|⭐:estrela|🌟:estrela brilhante|💫:brilho estrela|🎆:fogos artificio|🎇:fogos festa|🪅:pinhata festa|🎀:laco|🎗️:fita|🎤:microfone karaoke|🎶:musica|🎵:nota musical|🪩:disco festa|💃:danca|🕺:danca homem|🍾:champanhe|🥂:brinde|🍻:cerveja brinde|🎯:alvo acerto|🚀:lancamento|🎓:formatura|📣:anuncio|🔔:sino|🎡:roda gigante|🎠:carrossel|🎪:circo|🎬:estreia cinema`,
  },
  {
    nome: "Trabalho",
    itens: `💼:maleta trabalho|🧑‍💻:programador computador|👩‍💼:profissional|👨‍💼:profissional|🏢:escritorio|🏪:loja|🏬:comercio|💻:computador notebook|🖥️:computador tela|⌨️:teclado|🖱️:mouse|📱:celular|📞:telefone|📧:email|✉️:mensagem carta|📝:anotacao|📋:prancheta|📌:alfinete|📎:clipe|📁:pasta|📂:pasta aberta|📄:documento|📊:grafico barras|📈:grafico crescimento|📉:grafico queda|🗓️:calendario|⏰:relogio alarme|⌛:tempo ampulheta|🔍:busca lupa|💡:ideia|🛠️:ferramentas|🔧:chave ferramenta|⚙️:engrenagem|🧰:caixa ferramentas|📦:caixa pacote|🚚:entrega caminhao|💰:dinheiro|💳:cartao|🤝:parceria acordo|✅:concluido aprovado`,
  },
  {
    nome: "Comida",
    itens: `🍦:sorvete casquinha|🍨:sorvete taca|🍧:raspadinha gelo|🍰:bolo fatia|🎂:bolo aniversario|🧁:cupcake doce|🍩:rosquinha donut|🍪:biscoito cookie|🍫:chocolate|🍬:bala doce|🍭:pirulito|🍮:pudim|🥧:torta|🥞:panqueca|🧇:waffle|🍯:mel|🍓:morango|🍒:cereja|🍌:banana|🍍:abacaxi|🥭:manga|🍎:maca|🍉:melancia|🍇:uva|🍋:limao|🥥:coco|🥝:kiwi|🍑:pessego|🍊:laranja|🥑:abacate|🍕:pizza|🍔:hamburguer|🍟:batata frita|🌮:taco|🥐:croissant|🥨:pretzel|☕:cafe|🧋:cha bolhas|🥤:bebida canudo|🧃:suco`,
  },
  {
    nome: "Símbolos",
    itens: `❤️:coracao vermelho amor|🩷:coracao rosa|🧡:coracao laranja|💛:coracao amarelo|💚:coracao verde|💙:coracao azul|💜:coracao roxo|🤍:coracao branco|🖤:coracao preto|🤎:coracao marrom|💖:coracao brilho|💕:dois coracoes|💞:coracoes girando|💯:cem perfeito|🔥:fogo|⚡:raio energia|☀️:sol|🌙:lua|🌈:arco iris|☁️:nuvem|🌸:flor|🍀:trevo sorte|🌻:girassol|🌹:rosa flor|✅:certo confirmado|✔️:correto|❌:errado|❗:exclamacao|❓:pergunta|⚠️:atencao alerta|🔒:cadeado|🔑:chave|🔗:link|♻️:reciclagem|📍:localizacao|🎵:musica|➕:mais|➖:menos|➡️:direita seta|⬅️:esquerda seta`,
  },
].map((grupo) => ({
  nome: grupo.nome,
  emojis: grupo.itens.split("|").map((item): Emoji => {
    const [simbolo, termos] = item.split(":");
    return { simbolo, termos };
  }),
}));

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function EmojiPicker({ campoRef, onChange, desabilitado = false }: {
  campoRef: RefObject<Campo | null>;
  onChange: (valor: string) => void;
  desabilitado?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const selecao = useRef<{ inicio: number; fim: number } | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const termo = normalizar(busca.trim());

  // fecha ao clicar fora ou com Esc (é um menu, não um formulário)
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", tecla); };
  }, [aberto]);

  function abrir() {
    const campo = campoRef.current;
    if (campo) selecao.current = { inicio: campo.selectionStart ?? campo.value.length, fim: campo.selectionEnd ?? campo.value.length };
    setBusca("");
    setAberto((v) => !v);
  }

  function inserir(simbolo: string) {
    const campo = campoRef.current;
    if (!campo) return;
    const inicio = selecao.current?.inicio ?? campo.selectionStart ?? campo.value.length;
    const fim = selecao.current?.fim ?? campo.selectionEnd ?? campo.value.length;
    onChange(campo.value.slice(0, inicio) + simbolo + campo.value.slice(fim));
    const pos = inicio + simbolo.length;
    selecao.current = { inicio: pos, fim: pos };
    requestAnimationFrame(() => { campo.focus(); campo.setSelectionRange(pos, pos); });
  }

  const visiveis = grupos
    .map((g) => ({ ...g, emojis: termo ? g.emojis.filter((e) => normalizar(e.termos).includes(termo)) : g.emojis }))
    .filter((g) => g.emojis.length > 0);

  return (
    <div ref={caixa} style={{ position: "relative", display: "inline-flex" }}>
      <button type="button" className="btn btn-ghost btn-sm" onClick={abrir} disabled={desabilitado} aria-label="Inserir emoji" title="Emoji" style={{ padding: "0.25rem 0.4rem" }}>
        <Smile size={16} />
      </button>
      {aberto && (
        <div
          className="card"
          style={{ position: "absolute", bottom: "calc(100% + 6px)", left: 0, zIndex: 40, width: 300, maxWidth: "80vw", padding: "0.6rem", boxShadow: "var(--mh-shadow-e3)" }}
        >
          <input className="input" placeholder="Buscar emoji" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ marginBottom: "0.5rem" }} autoFocus />
          <div style={{ maxHeight: 240, overflowY: "auto" }}>
            {visiveis.length === 0 && <p className="soft" style={{ fontSize: "0.8rem", margin: "0.3rem 0" }}>Nenhum emoji para essa busca.</p>}
            {visiveis.map((g) => (
              <div key={g.nome} style={{ marginBottom: "0.4rem" }}>
                <div className="soft" style={{ fontSize: "0.7rem", margin: "0.2rem 0" }}>{g.nome}</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 2 }}>
                  {g.emojis.map((e) => (
                    <button key={g.nome + e.simbolo} type="button" title={e.termos} onClick={() => inserir(e.simbolo)}
                      style={{ fontSize: "1.25rem", lineHeight: 1, padding: "0.25rem", background: "none", border: "none", borderRadius: 6, cursor: "pointer" }}>
                      {e.simbolo}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
