import 'server-only';
import { getSupabaseAdmin } from './supabase-admin';
import { getAccount, fetchTransactionsFromLink } from './pluggy';
import { sendWhatsApp } from './whatsapp';
import { toTransactionRow, recentOnly, buildAlertText, type AlertTx } from './open-finance';
import { hojeEmSaoPaulo, somarDias } from './data';

/** Janela dos avisos: a primeira importação traz meses de histórico. */
const DIAS_DE_AVISO = 3;

/**
 * Importa as transações de um evento `transactions/created` e avisa no
 * WhatsApp. Chamado pelo webhook da Pluggy, depois de o segredo conferir.
 */
export async function importCreatedTransactions(params: { itemId: string; accountId: string; link: string }) {
  const db = getSupabaseAdmin();

  // Só importa para item já vinculado — o vínculo foi conferido na Pluggy
  // (clientUserId) quando o item foi criado.
  const { data: conn } = await db
    .from('bank_connections')
    .select('user_id, connector_name')
    .eq('pluggy_item_id', params.itemId)
    .maybeSingle();
  if (!conn) {
    console.warn('Open Finance: item sem usuário vinculado; evento ignorado.');
    return { imported: 0 };
  }

  const [account, txs] = await Promise.all([getAccount(params.accountId), fetchTransactionsFromLink(params.link)]);

  // O corpo do webhook diz item e conta; confirmamos na fonte que a conta é
  // mesmo desse item, e que o link não traz transação de outra conta.
  if (account.itemId !== params.itemId) {
    console.warn('Open Finance: conta não pertence ao item; evento ignorado.');
    return { imported: 0 };
  }
  if (txs.some((tx) => tx.accountId && tx.accountId !== account.id)) {
    console.warn('Open Finance: link com transação de outra conta; evento ignorado.');
    return { imported: 0 };
  }
  if (txs.length === 0) return { imported: 0 };

  const rows = txs.map((tx) => toTransactionRow(tx, conn.user_id, account.type));

  // ignoreDuplicates: reentrega do mesmo webhook não duplica nem sobrescreve.
  // Lançamento manual tem external_id nulo e nunca colide.
  const { data: inserted, error } = await db
    .from('transactions')
    .upsert(rows, { onConflict: 'external_id', ignoreDuplicates: true })
    .select('title, amount, type, date');
  if (error) throw new Error(`Open Finance: falha ao gravar (${error.code ?? 'sem código'})`);

  await notify(conn.user_id, (inserted || []) as AlertTx[], conn.connector_name || account.name || 'Banco');
  return { imported: inserted?.length || 0 };
}

async function notify(userId: string, txs: AlertTx[], bankName: string) {
  if (txs.length === 0) return;
  const { data: profile } = await getSupabaseAdmin()
    .from('profiles')
    .select('whatsapp_phone, whatsapp_alerts')
    .eq('id', userId)
    .maybeSingle();
  if (!profile?.whatsapp_phone || profile.whatsapp_alerts === false) return;

  const desde = somarDias(hojeEmSaoPaulo(), -DIAS_DE_AVISO);
  const text = buildAlertText(recentOnly(txs, desde), bankName);
  if (text) await sendWhatsApp(profile.whatsapp_phone, text);
}
