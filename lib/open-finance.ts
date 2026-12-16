/**
 * Regras puras do Open Finance (Pluggy) e dos avisos no WhatsApp.
 *
 * Tudo aqui é sem I/O de propósito: quem chama a API da Pluggy, o banco e a
 * Meta são `lib/pluggy.ts`, `lib/open-finance-sync.ts` e `lib/whatsapp.ts`.
 * Separar assim é o que deixa testar a parte que decide (categoria, quem pode
 * usar, que URL é confiável, o texto do aviso) sem rede nem banco — o banco de
 * desenvolvimento é o de produção, e nenhum teste pode tocar nele.
 */
import { formatMoney } from './format';

// ---------------------------------------------------------------------------
// Quem pode usar
// ---------------------------------------------------------------------------

/**
 * Open Finance é de uso pessoal do dono, não um recurso do beta: liberar para
 * outra conta significa contratar a Pluggy em escala comercial. Por isso a
 * liberação é por e-mail, numa variável de servidor, e não por flag pública.
 */
export function parseAllowedEmails(raw: string | null | undefined): string[] {
  return (raw || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailAllowed(email: string | null | undefined, raw: string | null | undefined): boolean {
  if (!email) return false;
  return parseAllowedEmails(raw).includes(email.trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// O que vem da Pluggy é confiável?
// ---------------------------------------------------------------------------

/**
 * Os links de transações chegam no corpo do webhook, e a chamada a eles leva a
 * X-API-KEY da Pluggy. Um `startsWith('https://api.pluggy.ai')` aceitaria
 * `https://api.pluggy.ai.evil.com` e `https://api.pluggy.ai@evil.com` — e a
 * chave iria junto. Por isso a comparação é no hostname já interpretado.
 */
export function isPluggyApiUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && u.hostname === 'api.pluggy.ai' && !u.username && !u.password && !u.port;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** IDs da Pluggy são UUID. Validar evita montar caminho de URL com `../`. */
export function isPluggyId(id: unknown): id is string {
  return typeof id === 'string' && UUID_RE.test(id);
}

// ---------------------------------------------------------------------------
// Transação da Pluggy -> linha de `transactions`
// ---------------------------------------------------------------------------

export interface PluggyTransactionLike {
  id: string;
  description?: string | null;
  amount: number;
  date: string;
  type: 'DEBIT' | 'CREDIT' | string;
  category?: string | null;
}

export type Kind = 'income' | 'expense';

export function kindOf(tx: PluggyTransactionLike): Kind {
  return tx.type === 'CREDIT' ? 'income' : 'expense';
}

/**
 * Traduz para as categorias que o app já usa (CONTEXTO-IA.md, "Categorias").
 * Receita: `Salário` ou `Renda Extra`. Despesa: `Cartões` quando vem de conta
 * de cartão, `Investimentos` quando a Pluggy classifica assim, e `Variáveis`
 * no resto — `Contas Fixas` não dá para inferir com segurança, e errar para
 * "fixa" distorce o diagnóstico do perfil mais do que errar para "variável".
 */
export function mapCategory(tx: PluggyTransactionLike, accountType: string): string {
  const cat = (tx.category || '').toLowerCase();
  if (kindOf(tx) === 'income') {
    if (cat.includes('salary') || cat.includes('salário') || cat.includes('salario')) return 'Salário';
    return 'Renda Extra';
  }
  if (accountType === 'CREDIT') return 'Cartões';
  if (cat.includes('investment') || cat.includes('investimento')) return 'Investimentos';
  return 'Variáveis';
}

export interface TransactionRow {
  user_id: string;
  external_id: string;
  source: 'openfinance';
  title: string;
  amount: number;
  type: Kind;
  category: string;
  date: string;
  is_paid: true;
}

export function toTransactionRow(tx: PluggyTransactionLike, userId: string, accountType: string): TransactionRow {
  return {
    user_id: userId,
    // Prefixo evita colisão se um dia houver outra fonte de importação.
    external_id: `pluggy:${tx.id}`,
    source: 'openfinance',
    title: (tx.description || '').trim().slice(0, 120) || 'Transação bancária',
    // `amount` é sempre positivo no banco; o sinal vem do `type`.
    amount: Math.abs(Number(tx.amount) || 0),
    type: kindOf(tx),
    category: mapCategory(tx, accountType),
    // A Pluggy manda ISO com hora; o app trabalha com a string AAAA-MM-DD.
    date: String(tx.date).slice(0, 10),
    is_paid: true,
  };
}

// ---------------------------------------------------------------------------
// Texto dos avisos
// ---------------------------------------------------------------------------

export interface AlertTx {
  title: string;
  amount: number;
  type: string;
  date: string;
}

/** Acima disso, um resumo em vez de uma mensagem por lançamento. */
export const MAX_ALERTAS_INDIVIDUAIS = 5;

/**
 * Só avisa o que é recente. A primeira sincronização de um banco traz meses de
 * histórico, e sem este corte o WhatsApp recebe centenas de "nova saída".
 */
export function recentOnly<T extends { date: string }>(txs: T[], desdeIso: string): T[] {
  return txs.filter((t) => t.date >= desdeIso);
}

export function buildAlertText(txs: AlertTx[], bankName: string): string | null {
  if (txs.length === 0) return null;
  if (txs.length <= MAX_ALERTAS_INDIVIDUAIS) {
    return txs
      .map((t) => `${t.type === 'income' ? '💰 Entrada' : '💸 Saída'} de ${formatMoney(t.amount)}\n${t.title}\n🏦 ${bankName}`)
      .join('\n\n');
  }
  const entradas = txs.filter((t) => t.type === 'income').reduce((a, t) => a + Number(t.amount), 0);
  const saidas = txs.filter((t) => t.type === 'expense').reduce((a, t) => a + Number(t.amount), 0);
  return `🏦 ${bankName}: ${txs.length} novas movimentações\n💰 Entradas: ${formatMoney(entradas)}\n💸 Saídas: ${formatMoney(saidas)}\nVeja tudo no Nexa.`;
}

/**
 * Resumo de todos os perfis do usuário. As pernas de transferência entre
 * perfis (RF-012) se anulam no total e não são entrada nem saída: ficam fora.
 */
export function buildMonthSummary(txs: { amount: number | string; type: string; transferencia_id?: string | null }[]): string {
  txs = txs.filter((t) => !t.transferencia_id);
  const entradas = txs.filter((t) => t.type === 'income').reduce((a, t) => a + Number(t.amount), 0);
  const saidas = txs.filter((t) => t.type === 'expense').reduce((a, t) => a + Number(t.amount), 0);
  return `📊 Resumo do mês\n💰 Entradas: ${formatMoney(entradas)}\n💸 Saídas: ${formatMoney(saidas)}\n🧮 Saldo: ${formatMoney(entradas - saidas)}`;
}

/**
 * Parâmetro de template da Meta não aceita quebra de linha, tab nem mais de
 * quatro espaços seguidos (erro 132018) — e o texto livre usa quebra de linha.
 * Sem esta limpeza, todo aviso fora da janela de 24h falharia.
 */
export function toTemplateParam(text: string, max = 1000): string {
  return text
    .replace(/\s*\n+\s*/g, ' · ')
    .replace(/\t/g, ' ')
    .replace(/ {4,}/g, '   ')
    .trim()
    .slice(0, max);
}

/** Comandos que o dono manda para o número do Nexa. */
export function isSummaryCommand(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t.startsWith('saldo') || t.startsWith('resumo');
}
