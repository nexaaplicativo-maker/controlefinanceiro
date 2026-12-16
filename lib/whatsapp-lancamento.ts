/**
 * Leitura de lançamento por texto no WhatsApp (RF-006) e confirmação (RF-007).
 *
 * Regras puras, sem I/O: quem grava no banco é `lib/whatsapp-bot.ts`. A leitura
 * é por regex de propósito — a IA só entra (Entrega 2) quando a frase não casa.
 */
import { formatMoney } from './format';

export type TipoPerfil = 'pf' | 'mei' | 'pj';
export type Kind = 'expense' | 'income';

export const TIPOS_PERFIL: readonly TipoPerfil[] = ['pf', 'mei', 'pj'];

const VERBOS_SAIDA = ['gastei', 'paguei', 'comprei'];
const VERBOS_ENTRADA = ['recebi', 'ganhei', 'vendi'];

export interface LancamentoLido {
  /** Prefixo escrito pelo usuário; `null` = vai para o perfil padrão. */
  prefixo: TipoPerfil | null;
  type: Kind;
  /** Em centavos, para não somar erro de ponto flutuante. */
  centavos: number;
  descricao: string;
}

/**
 * Valor no jeito brasileiro: `45`, `45,90`, `45.90`, `R$ 45`, `1.200`,
 * `1.200,50`, `1200,50`. Com vírgula, a vírgula é o decimal e os pontos são
 * milhar. Sem vírgula, ponto seguido de exatamente 3 dígitos é milhar
 * (`1.200`); de 1 ou 2 dígitos é decimal (`45.90`).
 */
export function parseValorBR(raw: string): number | null {
  const s = raw.trim().replace(/^r\$\s*/i, '');
  // "1,200" pode ser mil e duzentos (jeito americano) ou 1,20: não adivinha.
  if (/^\d{1,3},\d{3}$/.test(s)) return null;
  let normal: string;
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) {
    normal = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normal = s.replace(/\./g, '');
  } else if (/^\d+(\.\d{1,2})?$/.test(s)) {
    normal = s;
  } else {
    return null;
  }
  const centavos = Math.round(Number(normal) * 100);
  return Number.isFinite(centavos) && centavos > 0 ? centavos : null;
}

export function capitalizar(texto: string): string {
  const t = texto.trim().replace(/\s+/g, ' ');
  return t ? t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1) : t;
}

/** Valor que aceita `R$ 45` com espaço: o `R$` vira parte do mesmo token. */
const VALOR_RE = /^(r\$\s*)?[\d.,]+/i;

/**
 * Formato: `[pf|mei|pj] verbo valor descrição`. Devolve `null` quando a frase
 * não é um lançamento — aí o bot responde com a ajuda, sem gravar nada.
 */
export function parseLancamento(texto: string): LancamentoLido | null {
  let resto = texto.trim().replace(/\s+/g, ' ');
  if (!resto) return null;

  let prefixo: TipoPerfil | null = null;
  const primeira = resto.split(' ')[0].toLowerCase();
  if ((TIPOS_PERFIL as readonly string[]).includes(primeira)) {
    prefixo = primeira as TipoPerfil;
    resto = resto.slice(primeira.length).trim();
  }

  const verbo = resto.split(' ')[0]?.toLowerCase() || '';
  let type: Kind;
  if (VERBOS_SAIDA.includes(verbo)) type = 'expense';
  else if (VERBOS_ENTRADA.includes(verbo)) type = 'income';
  else return null;
  resto = resto.slice(verbo.length).trim();

  const m = resto.match(VALOR_RE);
  if (!m) return null;
  // Pontuação final (`45.` ou `45,`) não faz parte do valor.
  const tokenValor = m[0].replace(/[.,]+$/, '');
  const centavos = parseValorBR(tokenValor);
  if (centavos === null) return null;
  const depois = resto.slice(m[0].length);
  // `45mercado` não é aceito: o valor precisa terminar num espaço ou no fim.
  if (depois && !/^\s/.test(depois)) return null;

  const descricao = capitalizar(depois.replace(/^\s*(de|no|na|em|com|do|da)\s+/i, '')).slice(0, 120);
  return { prefixo, type, centavos, descricao: descricao || 'Sem descrição' };
}

/** Provisório até a pergunta 6 do PRD (categorias por perfil). */
export function categoriaProvisoria(type: Kind): string {
  return type === 'income' ? 'Renda Extra' : 'Variáveis';
}

/** Data AAAA-MM-DD da mensagem no fuso de São Paulo (timestamp da Meta, em segundos). */
export function dataSP(timestampSegundos: number | string): string {
  const ms = Number(timestampSegundos) * 1000;
  const d = Number.isFinite(ms) && ms > 0 ? new Date(ms) : new Date();
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function rotuloPerfil(tipo: TipoPerfil): string {
  return tipo.toUpperCase();
}

/** "✅ Saída de R$ 45,00 – Mercado (PF) registrada" (RF-007). */
export function formatConfirmacao(l: Pick<LancamentoLido, 'type' | 'centavos' | 'descricao'>, tipo: TipoPerfil): string {
  const valor = formatMoney(l.centavos / 100).replace(/ /g, ' ');
  const rotulo = l.type === 'income' ? 'Entrada' : 'Saída';
  return `✅ ${rotulo} de ${valor} – ${l.descricao} (${rotuloPerfil(tipo)}) registrada`;
}

export const MSG_ERRO_GRAVAR = 'Não consegui registrar, tente de novo.';

export const MSG_AJUDA =
  'Não entendi. Exemplos:\n• gastei 45 mercado\n• pj recebi 800 cliente\n• mei paguei 200 fornecedor\n• transferi 1000 pj pf\n• paguei das\nMande "saldo" para ver o resumo do mês.';

export function perguntaCriarPerfil(tipo: TipoPerfil, l: Pick<LancamentoLido, 'type' | 'centavos' | 'descricao'>): string {
  const valor = formatMoney(l.centavos / 100).replace(/\u00a0/g, ' ');
  const rotulo = l.type === 'income' ? 'entrada' : 'saída';
  return `Você ainda não tem o perfil ${rotuloPerfil(tipo)}. Quer criar agora? Responda "sim" e eu registro nele a ${rotulo} de ${valor} – ${l.descricao}.`;
}

export interface LinhaTransacao {
  user_id: string;
  perfil_id: string;
  external_id: string;
  source: 'whatsapp';
  title: string;
  amount: number;
  type: Kind;
  category: string;
  date: string;
  is_paid: true;
}

/**
 * `external_id = wa:<id da mensagem>` é a segunda barreira contra a Meta
 * reentregar a mesma mensagem: o índice único do banco recusa a repetição.
 */
export function toLinhaTransacao(
  l: LancamentoLido,
  ids: { userId: string; perfilId: string; messageId: string; timestamp: number | string },
): LinhaTransacao {
  return {
    user_id: ids.userId,
    perfil_id: ids.perfilId,
    external_id: `wa:${ids.messageId}`,
    source: 'whatsapp',
    title: l.descricao,
    amount: l.centavos / 100,
    type: l.type,
    category: categoriaProvisoria(l.type),
    date: dataSP(ids.timestamp),
    is_paid: true,
  };
}
