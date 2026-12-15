import { NextResponse, after } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { handleMensagem } from '../../../../lib/whatsapp-bot';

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
  entry?: {
    changes?: {
      value?: { messages?: { id?: string; from?: string; timestamp?: string; type?: string; text?: { body?: string } }[] };
    }[];
  }[];
}

/**
 * 2) Mensagens recebidas no número do Nexa. A assinatura já foi conferida;
 * o resto (deduplicação, cadastro, lançamento, resposta) é de
 * `lib/whatsapp-bot.ts`, dentro do `after()` para devolver o 200 à Meta na
 * hora — se ela não recebe a tempo, reentrega a mesma mensagem.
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
  // A Meta pode juntar várias mensagens numa entrega: processa todas, em ordem.
  // Áudio e outros tipos ficam para a Entrega 2.
  const recebidas = (body.entry || [])
    .flatMap((e) => e.changes || [])
    .flatMap((c) => c.value?.messages || [])
    .filter((m) => m.id && m.from && m.type === 'text')
    .map((m) => ({
      messageId: m.id as string,
      from: m.from as string,
      text: (m.text?.body || '').slice(0, 1000),
      timestamp: m.timestamp || String(Math.floor(Date.now() / 1000)),
    }));
  if (recebidas.length === 0) return NextResponse.json({ ok: true });

  after(async () => {
    for (const recebida of recebidas) {
      try {
        await handleMensagem(recebida);
      } catch (err) {
        console.error('webhook WhatsApp:', err instanceof Error ? err.message : 'erro desconhecido');
      }
    }
  });

  return NextResponse.json({ ok: true });
}
