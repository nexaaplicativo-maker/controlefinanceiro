import { NextResponse } from 'next/server';
import { requireUser } from '../../../../lib/api-auth';
import { getSupabaseAdmin } from '../../../../lib/supabase-admin';
import { sendWhatsApp } from '../../../../lib/whatsapp';
import { hashToken, appUrl } from '../../../../lib/whatsapp-bot';
import { TERMS_VERSION } from '../../../../lib/termos';
import { maskPhone, msgContaCriada } from '../../../../lib/whatsapp-cadastro';

export const runtime = 'nodejs';

/**
 * Liga o número de WhatsApp à conta: a recém-convidada pelo cadastro no
 * WhatsApp ou a que já existia (usuário atual do beta).
 *
 * Quem chega aqui clicou no link (convite ou login) enviado ao e-mail do convite: a sessão
 * (JWT) prova a posse do e-mail, e o token da URL prova que o pedido saiu
 * daquele número. Os dois precisam bater — só o token não basta (alguém
 * logado em outra conta não pode "pegar" o número), e só a sessão também não
 * (o número viria de onde?). E a pessoa confirma o número antes (`confirmar`).
 */
export async function POST(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;
  const { user } = auth;

  const body = (await req.json().catch(() => ({}))) as { token?: unknown; confirmar?: unknown };
  const token = typeof body.token === 'string' ? body.token : '';
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) {
    return NextResponse.json({ error: 'Link inválido.' }, { status: 400 });
  }

  const db = getSupabaseAdmin();
  const { data: pedido } = await db
    .from('whatsapp_signups')
    .select('phone, invite_id, invite_email, link_expires_at, step, name')
    .eq('link_token_hash', hashToken(token))
    .maybeSingle();

  const vencido = !pedido?.link_expires_at || Date.parse(pedido.link_expires_at) < Date.now();
  if (!pedido || pedido.step !== 'aguardando_link' || vencido) {
    return NextResponse.json({ error: 'Este link venceu. Mande o código de convite de novo no WhatsApp.' }, { status: 410 });
  }
  if (!user.email || user.email.toLowerCase() !== String(pedido.invite_email).toLowerCase()) {
    return NextResponse.json({ error: 'Entre com a conta do e-mail que recebeu o convite.' }, { status: 403 });
  }

  // Primeiro passo: só mostra o número (mascarado) e espera a pessoa confirmar.
  // Sem isso, um clique num e-mail de "login" que ela não pediu ligaria o
  // número de quem disparou o pedido à conta dela.
  if (body.confirmar !== true) {
    return NextResponse.json({ phone: maskPhone(pedido.phone) });
  }

  const { error } = await db.rpc('link_whatsapp_existing', {
    p_user_id: user.id,
    p_phone: pedido.phone,
    p_invite_id: pedido.invite_id,
    p_terms_version: TERMS_VERSION,
  });
  if (error) {
    console.error('link_whatsapp_existing falhou:', error.message);
    const jaLigado = /usuario_ja_vinculado|duplicate|unique/i.test(error.message);
    return NextResponse.json(
      { error: jaLigado ? 'Esta conta ou este número já está ligado a outro WhatsApp.' : 'Não consegui ligar agora. Tente de novo.' },
      { status: jaLigado ? 409 : 500 },
    );
  }

  await db.from('whatsapp_signups').delete().eq('phone', pedido.phone);
  // `name` só existe no cadastro novo; quem já tinha conta ganha outro texto.
  await sendWhatsApp(
    pedido.phone,
    pedido.name
      ? msgContaCriada(String(pedido.name), appUrl())
      : '✅ Pronto! Este número está ligado à sua conta do Nexa. Seus lançamentos antigos ficaram no perfil PF.\n\nExperimente: gastei 45 mercado',
  );
  return NextResponse.json({ ok: true });
}
