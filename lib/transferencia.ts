import { parseValorBR, type TipoPerfil } from './whatsapp-lancamento';

/**
 * Transferência entre perfis no WhatsApp (RF-012). As duas formas valem
 * (decisão de 16/12/2026):
 *
 *   "transferi 1000 pj pf", "transferi 1.000,50 do pj para o mei"
 *   "tirei 500 do mei"            → destino Pessoal
 *   "tirei 500 do mei para o pj"  → destino explícito
 *
 * Devolve `null` quando a frase não é transferência (segue para o lançamento
 * comum, ex.: "tirei 50 do caixa"), e `{ erro }` quando é, mas não dá para fazer.
 */
export interface TransferenciaLida {
  origem: TipoPerfil;
  destino: TipoPerfil;
  centavos: number;
}

export type ResultadoTransferencia = TransferenciaLida | { erro: string } | null;

const PERFIL = '(pf|mei|pj)';
const VALOR = '((?:r\\$\\s*)?[\\d.,]+)';
const PARA = '(?:(?:para|pra|pro)\\s+(?:o\\s+|a\\s+)?)?';

const RE_TRANSFERI = new RegExp(`^transferi\\s+${VALOR}\\s+(?:d[oa]\\s+)?${PERFIL}\\s+${PARA}${PERFIL}$`, 'i');
const RE_TIREI = new RegExp(`^tirei\\s+${VALOR}\\s+d[oa]\\s+${PERFIL}(?:\\s+${PARA}${PERFIL})?$`, 'i');

export const MSG_TRANSFERENCIA_MESMO_PERFIL =
  'A origem e o destino são o mesmo perfil. Ex.: "transferi 1000 pj pf".';

export function parseTransferencia(texto: string): ResultadoTransferencia {
  const t = texto.trim().replace(/\s+/g, ' ').toLowerCase();
  const m = t.match(RE_TRANSFERI) ?? t.match(RE_TIREI);
  if (!m) return null;

  const centavos = parseValorBR(m[1].replace(/[.,]+$/, ''));
  if (centavos === null) return { erro: 'Não entendi o valor. Ex.: "transferi 1.000,50 pj pf".' };

  const origem = m[2] as TipoPerfil;
  const destino = (m[3] ?? 'pf') as TipoPerfil;
  if (origem === destino) {
    return {
      erro: m[3]
        ? MSG_TRANSFERENCIA_MESMO_PERFIL
        : 'Para tirar do Pessoal, diga para onde vai. Ex.: "tirei 500 do pf para o mei".',
    };
  }
  return { origem, destino, centavos };
}

const NOME: Record<TipoPerfil, string> = { pf: 'Pessoal', mei: 'MEI', pj: 'PJ' };

/** "🔁 Transferência de R$ 1.000,00 do PJ para o Pessoal registrada." */
export function msgTransferenciaRegistrada(t: TransferenciaLida, formatar: (v: number) => string): string {
  return `🔁 Transferência de ${formatar(t.centavos / 100)} do ${NOME[t.origem]} para o ${NOME[t.destino]} registrada. Não conta como faturamento nem como gasto.`;
}

/** Perfil citado que a pessoa ainda não tem. */
export function msgPerfilFaltando(tipo: TipoPerfil, url: string): string {
  return `Você ainda não tem o perfil ${NOME[tipo]}. Crie no painel (${url}) e mande de novo.`;
}
