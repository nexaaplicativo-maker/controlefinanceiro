import 'server-only';
import { isPluggyApiUrl, isPluggyId, type PluggyTransactionLike } from './open-finance';

/**
 * Cliente mínimo da API da Pluggy (Open Finance, somente leitura).
 * Nada aqui movimenta dinheiro: a Pluggy só lê extrato.
 */
const PLUGGY_API = 'https://api.pluggy.ai';

/** Erro sem o corpo da resposta: ele pode trazer dado bancário, e iria para o log. */
export class PluggyError extends Error {
  constructor(public status: number, endpoint: string) {
    super(`Pluggy ${endpoint} -> ${status}`);
  }
}

let cachedKey: { value: string; expiresAt: number } | null = null;

async function getApiKey(): Promise<string> {
  if (cachedKey && cachedKey.expiresAt > Date.now()) return cachedKey.value;
  const res = await fetch(`${PLUGGY_API}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: process.env.PLUGGY_CLIENT_ID,
      clientSecret: process.env.PLUGGY_CLIENT_SECRET,
    }),
  });
  if (!res.ok) throw new PluggyError(res.status, '/auth');
  const { apiKey } = (await res.json()) as { apiKey: string };
  // A apiKey vale 2h; renovamos com folga. Em serverless o cache vive só
  // enquanto a instância vive — no pior caso, um /auth a mais.
  cachedKey = { value: apiKey, expiresAt: Date.now() + 90 * 60 * 1000 };
  return apiKey;
}

export async function pluggyFetch<T = unknown>(pathOrUrl: string, init: RequestInit = {}): Promise<T> {
  const raw = pathOrUrl.startsWith('http') ? pathOrUrl : `${PLUGGY_API}${pathOrUrl}`;
  // Links vêm do corpo do webhook e levam a nossa X-API-KEY: só para a Pluggy.
  if (!isPluggyApiUrl(raw)) throw new Error('URL fora da API da Pluggy');
  const url = new URL(raw);
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': await getApiKey(),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) throw new PluggyError(res.status, url.pathname);
  return (await res.json()) as T;
}

export interface PluggyItem {
  id: string;
  clientUserId?: string | null;
  status?: string;
  connector?: { name?: string };
}

export interface PluggyAccount {
  id: string;
  itemId?: string;
  type: 'BANK' | 'CREDIT' | string;
  name?: string;
}

export interface PluggyTransaction extends PluggyTransactionLike {
  accountId?: string;
}

function assertId(id: unknown): string {
  if (!isPluggyId(id)) throw new Error('ID da Pluggy inválido');
  return id;
}

export const getItem = (id: string) => pluggyFetch<PluggyItem>(`/items/${assertId(id)}`);
export const getAccount = (id: string) => pluggyFetch<PluggyAccount>(`/accounts/${assertId(id)}`);

export async function createConnectToken(clientUserId: string, itemId?: string): Promise<string> {
  const body: Record<string, unknown> = { options: { clientUserId, avoidDuplicates: true } };
  if (itemId) body.itemId = assertId(itemId);
  const data = await pluggyFetch<{ accessToken: string }>('/connect_token', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return data.accessToken;
}

interface TransactionsPage {
  results?: PluggyTransaction[];
  next?: string | null;
  page?: number;
  totalPages?: number;
}

/**
 * Busca todas as páginas de um link de transações do webhook.
 * Cobre os dois formatos: v1 (page/totalPages) e v2 (next).
 * Cada página passa pela validação de domínio em `pluggyFetch`.
 */
export async function fetchTransactionsFromLink(link: string): Promise<PluggyTransaction[]> {
  const all: PluggyTransaction[] = [];
  let next: string | null = link;
  let guard = 0;
  while (next && guard++ < 50) {
    const data: TransactionsPage = await pluggyFetch<TransactionsPage>(next);
    all.push(...(data.results || []));
    if (data.next) {
      next = data.next;
    } else if (data.totalPages && data.page && data.page < data.totalPages) {
      const u: URL = new URL(next);
      u.searchParams.set('page', String(data.page + 1));
      next = u.toString();
    } else {
      next = null;
    }
  }
  return all;
}
