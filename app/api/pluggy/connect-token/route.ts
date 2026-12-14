import { NextResponse } from 'next/server';
import { requireUser } from '../../../../lib/api-auth';
import { createConnectToken } from '../../../../lib/pluggy';
import { getSupabaseAdmin } from '../../../../lib/supabase-admin';
import { isEmailAllowed } from '../../../../lib/open-finance';

export const runtime = 'nodejs';

/** Diz ao cliente se esta conta vê o item "Conectar banco" do menu. */
export async function GET(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return NextResponse.json({ enabled: false });
  return NextResponse.json(
    { enabled: isEmailAllowed(auth.user.email, process.env.OPEN_FINANCE_ALLOWED_EMAILS) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

/** Gera o token de uso único que abre o widget oficial da Pluggy. */
export async function POST(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;
  const { user } = auth;
  if (!isEmailAllowed(user.email, process.env.OPEN_FINANCE_ALLOWED_EMAILS)) {
    return NextResponse.json({ error: 'Recurso não disponível para esta conta.' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { itemId?: unknown };
    let itemId: string | undefined;
    if (body.itemId !== undefined && body.itemId !== null) {
      // Reconectar só um banco que seja desta conta: sem isto, quem soubesse
      // o id de um item alheio geraria token de atualização para ele.
      if (typeof body.itemId !== 'string') {
        return NextResponse.json({ error: 'Banco inválido.' }, { status: 400 });
      }
      const { data: own } = await getSupabaseAdmin()
        .from('bank_connections')
        .select('id')
        .eq('pluggy_item_id', body.itemId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!own) return NextResponse.json({ error: 'Banco não encontrado.' }, { status: 404 });
      itemId = body.itemId;
    }
    const accessToken = await createConnectToken(user.id, itemId);
    return NextResponse.json({ accessToken });
  } catch (err) {
    console.error('connect-token:', err instanceof Error ? err.message : 'erro desconhecido');
    return NextResponse.json({ error: 'Não foi possível iniciar a conexão.' }, { status: 500 });
  }
}
