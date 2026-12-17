import { parseValorBR } from './whatsapp-lancamento';

/**
 * Regras do DAS-MEI no painel (RF-016). Datas como texto `AAAA-MM-DD`, para não
 * depender do fuso do aparelho. Competência = mês de referência, sempre dia 1;
 * o DAS dela vence no dia 20 do mês seguinte ou, sem expediente bancário
 * nesse dia, no PRÓXIMO DIA ÚTIL (Manual do PGMEI, Receita Federal). Os
 * feriados bancários nacionais vêm da `config_oficial` (chave
 * `feriado_bancario`); feriado municipal não entra (decisão do dono, 17/12/2026).
 */

/** Dia a partir do qual o painel avisa (decisão de 16/12/2026). */
export const DIA_AVISO_DAS = 15;
export const DIA_VENCIMENTO_DAS = 20;

/**
 * Competências que o perdão de dívidas do MEI exige em dia: jan a jun/2027
 * (vencimentos de fev a jul/2027). Fonte: Portaria Conjunta RFB/PGFN 740/2026,
 * art. 10, e PGFN. Atraso cancela o perdão. Até 17/12/2026 o app dizia
 * nov/2026–abr/2027 — corrigido após a auditoria do especialista-financas.
 * Texto informativo; não é orientação tributária.
 */
export const JANELA_PERDAO = ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01'] as const;

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function somarMes(competencia: string, delta: number): string {
  const [a, m] = competencia.split('-').map(Number);
  const total = a * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

/** Competência que vence neste mês: a do mês anterior a `hoje`. */
export function competenciaPadrao(hoje: string): string {
  return somarMes(`${hoje.slice(0, 7)}-01`, -1);
}

/** `true` em sábado, domingo ou feriado da lista. */
function semExpediente(data: string, feriados: readonly string[]): boolean {
  const [a, m, d] = data.split('-').map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dia === 0 || dia === 6 || feriados.includes(data);
}

function somarDia(data: string, delta: number): string {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Dia 20 do mês seguinte, empurrado para o próximo dia útil. */
export function vencimentoDas(competencia: string, feriados: readonly string[] = []): string {
  let data = `${somarMes(competencia, 1).slice(0, 8)}${DIA_VENCIMENTO_DAS}`;
  // Teto de segurança: nunca há mais que alguns dias seguidos sem expediente.
  for (let i = 0; i < 10 && semExpediente(data, feriados); i++) data = somarDia(data, 1);
  return data;
}

/** "nov/26". */
export function rotuloCompetencia(competencia: string): string {
  return `${MESES[Number(competencia.slice(5, 7)) - 1]}/${competencia.slice(2, 4)}`;
}

export interface AvisoDas {
  competencia: string;
  vencimento: string;
  atrasado: boolean;
}

/**
 * Aviso do painel: a partir do dia 15, se a competência que vence neste mês
 * não está paga. Antes do dia 15 não avisa.
 */
export function avisoDas(hoje: string, pagas: readonly string[], feriados: readonly string[] = []): AvisoDas | null {
  if (Number(hoje.slice(8, 10)) < DIA_AVISO_DAS) return null;
  const competencia = competenciaPadrao(hoje);
  if (pagas.includes(competencia)) return null;
  const vencimento = vencimentoDas(competencia, feriados);
  return { competencia, vencimento, atrasado: hoje > vencimento };
}

export type SituacaoDas = 'pago' | 'pendente' | 'a_vencer';

/** Situação de cada mês da janela do perdão. "pendente" = já venceu e não está pago. */
export function statusJanelaPerdao(
  hoje: string,
  pagas: readonly string[],
  feriados: readonly string[] = [],
): { competencia: string; rotulo: string; situacao: SituacaoDas }[] {
  return JANELA_PERDAO.map((competencia) => ({
    competencia,
    rotulo: rotuloCompetencia(competencia),
    situacao: pagas.includes(competencia) ? 'pago' : hoje > vencimentoDas(competencia, feriados) ? 'pendente' : 'a_vencer',
  }));
}

export interface ComandoDas {
  /** Valor digitado; `null` = usar o sugerido. */
  centavos: number | null;
}

const RE_DAS = /^(?:mei\s+)?paguei\s+(?:o\s+)?das(?:\s+((?:r\$\s*)?[\d.,]+))?$/i;

/**
 * "paguei das", "mei paguei o das", "paguei das 86,05". Qualquer outra frase
 * (ex.: "paguei 50 das compras") devolve `null` e segue como lançamento comum.
 */
export function parseComandoDas(texto: string): ComandoDas | null {
  const m = texto.trim().replace(/\s+/g, ' ').match(RE_DAS);
  if (!m) return null;
  if (!m[1]) return { centavos: null };
  const centavos = parseValorBR(m[1].replace(/[.,]+$/, ''));
  return centavos === null ? null : { centavos };
}

/** Competências para marcar como pagas: a que vence agora e as `n - 1` anteriores, da mais nova à mais velha. */
export function competenciasRecentes(hoje: string, n = 6): string[] {
  const atual = competenciaPadrao(hoje);
  return Array.from({ length: n }, (_, i) => somarMes(atual, -i));
}

/** Sem valor digitado: mostra a sugestão e pede a confirmação com o valor (editável). */
export function msgDasSugestao(competencia: string, valorFormatado: string | null, conferir: boolean): string {
  const rot = rotuloCompetencia(competencia);
  if (!valorFormatado) return `Qual foi o valor do DAS de ${rot}? Mande assim: paguei das 86,05`;
  const extra = conferir ? ' Confira no app MEI: sem a atividade do MEI, usei o valor de comércio e serviço.' : '';
  return `O DAS de ${rot} deve ser ${valorFormatado}.${extra} Para registrar, mande: paguei das ${valorFormatado.replace(/^R\$\s*/, '')}`;
}

export function msgDasRegistrado(competencia: string, valorFormatado: string): string {
  return `✅ DAS de ${rotuloCompetencia(competencia)} (${valorFormatado}) lançado no MEI e marcado como pago. Informativo; confira com seu contador.`;
}

export function msgDasJaPago(competencia: string): string {
  return `O DAS de ${rotuloCompetencia(competencia)} já está marcado como pago.`;
}
