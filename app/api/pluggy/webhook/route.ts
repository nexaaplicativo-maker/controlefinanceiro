import { NextResponse, after } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { getItem, PluggyError } from '../../../../lib/pluggy';
import { getSupabaseAdmin } from '../../../../lib/supabase-admin';
import { importCreatedTransactions } from '../../../../lib/open-finance-sync';
import { isEmailAllowed, isPluggyId } from '../../../../lib/open-finance';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * A Pluggy não assina o webhook. A autenticação é um header secreto que nós
 * configuramos no painel dela (Webhooks > Custom headers), comparado em tempo
 * constante. Mesmo com o segredo certo, nada do corpo é aceito sem conferir na
 * própria API da Pluggy.
 */
function validSecret(received: string | null) {
  const expected = process.env.PLUGGY_WEBHOOK_SECRET;
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function linkItemToUser(itemId: string) {
  const item = await getItem(itemId);
  if (!item.clientUserId) return;
  const db = getSupabaseAdmin();
  const { data } = await db.auth.admin.getUserById(item.clientUserId);
  if (!isEmailAllowed(data?.user?.email, process.env.OPEN_FINANCE_ALLOWED_EMAILS)) return;
  await db.from('bank_connections').upsert(
    {
      user_id: item.clientUserId,
      pluggy_item_id: item.id,
      connector_name: item.connector?.name ?? null,
      status: item.status ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'pluggy_item_id' },
  );
}

async function unlinkIfGone(itemId: string) {
  // Só apaga se a Pluggy confirmar que o item não existe mais.
  try {
    await getItem(itemId);
    return;
  } catch (e) {
    if (!(e instanceof PluggyError) || e.status !== 404) throw e;
  }
  await getSupabaseAdmin().from('bank_connections').delete().eq('pluggy_item_id', itemId);
}

interface PluggyEvent {
  event?: string;
  itemId?: unknown;
  accountId?: unknown;
  createdTransactionsLink?: unknown;
  createdTransactionsLinkV2?: unknown;
}

export async function POST(req: Request) {
  if (!validSecret(req.headers.get('x-nexa-secret'))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const event = (await req.json().catch(() => null)) as PluggyEvent | null;
  if (!event?.event || !isPluggyId(event.itemId)) return NextResponse.json({ ok: true });
  const itemId = event.itemId;

  // A Pluggy espera resposta rápida; o trabalho roda depois dela.
  after(async () => {
    try {
      switch (event.event) {
        case 'item/created':
        case 'item/updated':
          await linkItemToUser(itemId);
          break;
        case 'transactions/created': {
          const link = event.createdTransactionsLinkV2 || event.createdTransactionsLink;
          if (typeof link === 'string' && isPluggyId(event.accountId)) {
            await importCreatedTransactions({ itemId, accountId: event.accountId, link });
          }
          break;
        }
        case 'item/deleted':
          await unlinkIfGone(itemId);
          break;
      }
    } catch (err) {
      console.error('webhook Pluggy', event.event, err instanceof Error ? err.message : 'erro desconhecido');
    }
  });

  return NextResponse.json({ ok: true });
}
