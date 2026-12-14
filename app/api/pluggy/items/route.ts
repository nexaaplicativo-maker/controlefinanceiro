import { NextResponse } from 'next/server';
import { requireUser } from '../../../../lib/api-auth';
import { getItem } from '../../../../lib/pluggy';
import { getSupabaseAdmin } from '../../../../lib/supabase-admin';
import { isEmailAllowed, isPluggyId } from '../../../../lib/open-finance';

export const runtime = 'nodejs';

/**
 * Chamado pelo cliente quando o widget termina com sucesso: vincula o banco à
 * conta. O webhook `item/created` faz o mesmo vínculo; os dois caminhos
 * existem porque nenhum deles é garantido de chegar primeiro.
 */
export async function POST(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;
  const { user } = auth;
  if (!isEmailAllowed(user.email, process.env.OPEN_FINANCE_ALLOWED_EMAILS)) {
    return NextResponse.json({ error: 'Recurso não disponível para esta conta.' }, { status: 403 });
  }

  const { itemId } = (await req.json().catch(() => ({}))) as { itemId?: unknown };
  if (!isPluggyId(itemId)) return NextResponse.json({ error: 'Banco inválido.' }, { status: 400 });

  try {
    // Confere na Pluggy que o item foi criado por ESTA conta (clientUserId é
    // definido por nós no connect-token, não pelo cliente).
    const item = await getItem(itemId);
    if (item.clientUserId !== user.id) {
      return NextResponse.json({ error: 'Este banco não pertence a você.' }, { status: 403 });
    }

    const { error } = await getSupabaseAdmin().from('bank_connections').upsert(
      {
        user_id: user.id,
        pluggy_item_id: item.id,
        connector_name: item.connector?.name ?? null,
        status: item.status ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'pluggy_item_id' },
    );
    if (error) throw new Error(`bank_connections (${error.code ?? 'sem código'})`);
    return NextResponse.json({ ok: true, bank: item.connector?.name ?? null });
  } catch (err) {
    console.error('pluggy/items:', err instanceof Error ? err.message : 'erro desconhecido');
    return NextResponse.json({ error: 'Não foi possível salvar a conexão.' }, { status: 500 });
  }
}
