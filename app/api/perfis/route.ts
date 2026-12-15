import { NextResponse } from 'next/server';
import { requireUser } from '../../../lib/api-auth';
import { getSupabaseAdmin } from '../../../lib/supabase-admin';
import { nomePerfilValido } from '../../../lib/perfil-ativo';

export const runtime = 'nodejs';

/**
 * Cria o perfil MEI ou PJ do usuário logado (RF-023).
 *
 * Passa pelo servidor, e não por uma policy de insert em `perfis`, para o
 * cliente nunca escolher `is_padrao` nem o dono: o `user_id` vem do token
 * (requireUser), e a RPC `criar_perfil` (só service_role) garante o PF padrão
 * e no máximo um perfil de cada tipo. Repetir a chamada devolve o mesmo
 * perfil, então não há o que limitar além disso.
 */
export async function POST(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;

  const body = (await req.json().catch(() => ({}))) as { tipo?: unknown; nome?: unknown };
  if (body.tipo !== 'mei' && body.tipo !== 'pj') {
    return NextResponse.json({ error: 'Escolha MEI ou Empresa (PJ).' }, { status: 400 });
  }
  const nome = nomePerfilValido(typeof body.nome === 'string' ? body.nome : null);
  if (nome === false) {
    return NextResponse.json({ error: 'Use um nome com até 60 caracteres.' }, { status: 400 });
  }

  const db = getSupabaseAdmin();

  // Um perfil de cada tipo: se já existe, a RPC devolveria o mesmo id e o
  // nome digitado sumiria calado. Avisar é melhor que fingir que criou.
  const { data: existente } = await db
    .from('perfis')
    .select('id, tipo, is_padrao, nome')
    .eq('user_id', auth.user.id)
    .eq('tipo', body.tipo)
    .maybeSingle();
  if (existente) return NextResponse.json({ perfil: existente, jaExistia: true });

  const { data: perfilId, error } = await db.rpc('criar_perfil', {
    p_user_id: auth.user.id,
    p_tipo: body.tipo,
    p_nome: nome,
  });
  if (error || !perfilId) {
    console.error('criar_perfil falhou:', error?.message);
    return NextResponse.json({ error: 'Não consegui criar o perfil agora. Tente de novo.' }, { status: 500 });
  }

  const { data: perfil } = await db
    .from('perfis')
    .select('id, tipo, is_padrao, nome')
    .eq('id', perfilId as string)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  // O perfil já foi criado; uma falha só nesta leitura não pode virar erro
  // na tela (a pessoa tentaria de novo e cairia no "já existe").
  return NextResponse.json({
    perfil: perfil ?? { id: perfilId, tipo: body.tipo, is_padrao: false, nome },
    jaExistia: false,
  });
}
