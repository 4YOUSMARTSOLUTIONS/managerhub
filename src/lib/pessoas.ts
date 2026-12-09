/**
 * Perfil do colaborador e diretório "Pessoas" (LUIZ, 09/12/2026): tipos e
 * formatações puras, usados pelas páginas (servidor) e pelas telas.
 *
 * O banco só devolve o que pode ser visto pela empresa toda: e-mail só o
 * corporativo, aniversário só dia e mês, desligado só nome e foto.
 */

export type PessoaResumo = { id: string; nome: string; avatar: string | null };

export type PerfilPessoa =
  | (PessoaResumo & { ativo: false })
  | (PessoaResumo & {
      ativo: true;
      souEu: boolean;
      cargo: string | null;
      setor: string | null;
      subsetor: string | null;
      unidades: string[];
      gestor: PessoaResumo | null;
      /** admissão (AAAA-MM-DD) */
      desde: string | null;
      /** "MM-DD" */
      aniversario: string | null;
      /** só o corporativo */
      email: string | null;
      ramal: string | null;
      sobreMim: string | null;
      equipe: (PessoaResumo & { cargo: string | null })[];
      publicacoes: number;
      reconhecimentos: number;
    });

export type PessoaDoDiretorio = PessoaResumo & {
  cargo: string | null;
  setor: string | null;
  subsetor: string | null;
  unidades: string[];
  email: string | null;
  ramal: string | null;
};

export const MAX_SOBRE_MIM = 300;
export const MAX_RAMAL = 20;

/** O link do perfil de uma pessoa. */
export const linkDoPerfil = (id: string) => `/pessoas/${id}`;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "MM-DD" → "12 de março". */
export function aniversarioPorExtenso(mmdd: string | null): string | null {
  const m = mmdd?.match(/^(\d{2})-(\d{2})$/);
  if (!m) return null;
  const mes = MESES[Number(m[1]) - 1];
  return mes ? `${Number(m[2])} de ${mes}` : null;
}

/** Admissão → "mar/2021 (4 anos)". `hoje` em AAAA-MM-DD, no fuso da empresa. */
export function naEmpresaDesde(admissao: string | null, hoje: string): string | null {
  const a = admissao?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const h = hoje.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!a || !h) return null;
  const [ay, am, ad] = [Number(a[1]), Number(a[2]), Number(a[3])];
  const [hy, hm, hd] = [Number(h[1]), Number(h[2]), Number(h[3])];
  let anos = hy - ay;
  if (hm < am || (hm === am && hd < ad)) anos -= 1;
  let meses = (hy - ay) * 12 + (hm - am) - (hd < ad ? 1 : 0);
  if (meses < 0) meses = 0;
  const quando = `${MESES_CURTOS[am - 1]}/${ay}`;
  const tempo = anos >= 1 ? `${anos} ${anos === 1 ? "ano" : "anos"}` : meses >= 1 ? `${meses} ${meses === 1 ? "mês" : "meses"}` : "menos de 1 mês";
  return `${quando} (${tempo})`;
}

/** O ramal aceito: começa com número; números, espaço e ( ) + . / - (até 20). */
export const RAMAL_VALIDO = /^[0-9][0-9 ()+./-]{0,19}$/;
