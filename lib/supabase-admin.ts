import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Cliente com service role, que IGNORA a RLS.
 *
 * Existe só por causa dos webhooks (Pluggy e Meta): eles chegam sem usuário
 * logado, então não há JWT para a RLS enxergar `auth.uid()`. Todas as outras
 * rotas continuam usando `requireUser` (lib/api-auth.ts), com o token do
 * usuário — não troque uma por outra por comodidade.
 *
 * O `import 'server-only'` faz o build falhar se um componente de cliente
 * importar este arquivo por engano: a chave iria parar no navegador.
 */
let admin: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (admin) return admin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Faltam NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY.');
  }
  admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}
