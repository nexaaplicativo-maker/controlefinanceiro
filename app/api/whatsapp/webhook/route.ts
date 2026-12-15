import { NextResponse, after } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { getSupabaseAdmin } from '../../../../lib/supabase-admin';
import { sendWhatsApp } from '../../../../lib/whatsapp';
import { buildMonthSummary, isSummaryCommand } from '../../../../lib/open-finance';
import { mesAtual } from '../../../../lib/data';

export const runtime = 'nodejs';

function safeEqual(received: string | null | undefined, expected: string | null | undefined) {
  if (!received || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 1) Verificação do webhook pela Meta, ao salvar a URL no painel dela. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  if (p.get('hub.mode') === 'subscribe' && safeEqual(p.get('hub.verify_token'), process.env.WHATSAPP_VERIFY_TOKEN)) {
    return new Response(p.get('hub.challenge') || '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

/** A Meta assina o corpo BRUTO com o App Secret; por isso `req.text()` antes de qualquer parse. */
function validSignature(raw: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header) return false;
  return safeEqual(header, 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex'));
}

interface MetaWebhook {
  entry?: { changes?: { value?: { messages?: { from?: string; type?: string; text?: { body?: string } }[] } }[] }[];
}

/**
 * 2) Mensagens que o dono manda para o número do Nexa.
 * Qualquer mensagem abre a janela de 24h (avisos de graça). "saldo" ou
 * "resumo" devolvem o resumo do mês. Número desconhecido é ignorado em
 * silêncio — responder confirmaria a um estranho que o número existe.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get('x-hub-signature-256'))) {
    return new Response('Invalid signature', { status: 401 });
  }

  let body: MetaWebhook;
  try {
    body = JSON.parse(raw) as MetaWebhook;
  } catch {
    return NextResponse.json({ ok: true });
  }
  const msg = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  if (!msg?.from || msg.type !== 'text') return NextResponse.json({ ok: true });
  const from = msg.from;
  const text = msg.text?.body || '';

  after(async () => {
    try {
      const db = getSupabaseAdmin();
      const { data: profile } = await db.from('profiles').select('id').eq('whatsapp_phone', from).maybeSingle();
      if (!profile) return;

      if (isSummaryCommand(text)) {
        const { data: txs } = await db
          .from('transactions')
          .select('amount, type')
          .eq('user_id', profile.id)
          .gte('date', `${mesAtual()}-01`);
        await sendWhatsApp(from, buildMonthSummary(txs || []));
      } else {
        await sendWhatsApp(from, '✅ Nexa ativo. Você vai receber os avisos de entrada e saída. Mande "saldo" para ver o resumo do mês.');
      }
    } catch (err) {
      console.error('webhook WhatsApp:', err instanceof Error ? err.message : 'erro desconhecido');
    }
  });

  return NextResponse.json({ ok: true });
}
