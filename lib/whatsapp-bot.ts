import 'server-only';
import { createHash, randomBytes } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from './supabase-admin';
import { sendWhatsApp } from './whatsapp';
import { buildMonthSummary, isSummaryCommand } from './open-finance';
import { mesAtual } from './data';
import { TERMS_VERSION } from './termos';
import {
  parseLancamento,
  formatConfirmacao,
  toLinhaTransacao,
  perguntaCriarPerfil,
  MSG_AJUDA,
  MSG_ERRO_GRAVAR,
  type LancamentoLido,
  type TipoPerfil,
} from './whatsapp-lancamento';
import { resolvePerfil, type PerfilLike } from './perfis';
import {
  proximoPasso,
  aplicarConvite,
  estadoExpirado,
  isSim,
  MSG_ERRO,
  type EstadoCadastro,
  type PassoCadastro,
  type ResultadoConvite,
} from './whatsapp-cadastro';

/**
 * Orquestra uma mensagem recebida no WhatsApp: deduplica, decide se é cadastro
 * ou lançamento, grava e responde. As decisões estão em funções puras
 * (whatsapp-lancamento, whatsapp-cadastro, perfis); aqui fica só o I/O.
 *
 * Roda com service role porque o webhook chega sem usuário logado. Por isso
 * TODA consulta de dado financeiro filtra pelo `user_id` dono do número —
 * nunca por algo que venha do texto da mensagem (RF-005).
 */

export interface MensagemRecebida {
  messageId: string;
  from: string;
  text: string;
  /** Segundos (string), como a Meta manda. */
  timestamp: string;
}

export function appUrl(): string {
  const explicita = process.env.APP_URL;
  if (explicita) return explicita.replace(/\/+$/, '');
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return prod ? `https://${prod}` : 'http://localhost:3000';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const PEDIDO_VALIDADE_MS = 24 * 60 * 60 * 1000;

interface SignupRow {
  phone: string;
  step: PassoCadastro | 'confirmar_perfil';
  invite_id: string | null;
  invite_email: string | null;
  name: string | null;
  terms_accepted_at: string | null;
  code_attempts: number;
  pending: PendingLancamento | null;
  updated_at: string;
}

interface PendingLancamento {
  tipo: TipoPerfil;
  lancamento: LancamentoLido;
  messageId: string;
  timestamp: string;
}

export async function handleMensagem(msg: MensagemRecebida): Promise<void> {
  const db = getSupabaseAdmin();

  // 1) Idempotência: a Meta reentrega a mesma mensagem quando demora a receber o 200.
  const { error: dup } = await db.from('whatsapp_inbound').insert({ message_id: msg.messageId });
  if (dup) {
    if (dup.code === '23505') return;
    throw new Error(`whatsapp_inbound: ${dup.code}`);
  }

  const { data: profile } = await db.from('profiles').select('id').eq('whatsapp_phone', msg.from).maybeSingle();
  const { data: signup } = await db.from('whatsapp_signups').select('*').eq('phone', msg.from).maybeSingle<SignupRow>();

  if (profile) {
    await mensagemDeUsuario(db, profile.id as string, msg, signup);
  } else if (process.env.WHATSAPP_SIGNUP_ENABLED !== 'true') {
    // Cadastro desligado: número desconhecido é ignorado em silêncio, como
    // antes da Entrega 1 — responder confirmaria a um estranho que o número existe.
    return;
  } else {
    await mensagemDeCadastro(db, msg, signup && signup.step !== 'confirmar_perfil' ? signup : null);
  }
}

// ---------------------------------------------------------------------------
// Usuário cadastrado
// ---------------------------------------------------------------------------

async function mensagemDeUsuario(db: SupabaseClient, userId: string, msg: MensagemRecebida, signup: SignupRow | null) {
  // Resposta a "Quer criar o perfil PJ?"
  if (signup?.step === 'confirmar_perfil' && signup.pending) {
    await db.from('whatsapp_signups').delete().eq('phone', msg.from);
    const vencido = Date.now() - Date.parse(signup.updated_at) > PEDIDO_VALIDADE_MS;
    if (!vencido && isSim(msg.text)) {
      const p = signup.pending;
      const { data: perfilId, error } = await db.rpc('criar_perfil', { p_user_id: userId, p_tipo: p.tipo });
      if (error || !perfilId) {
        await sendWhatsApp(msg.from, MSG_ERRO_GRAVAR);
        return;
      }
      await gravarLancamento(db, msg.from, userId, { id: perfilId as string, tipo: p.tipo }, p.lancamento, p.messageId, p.timestamp);
      return;
    }
    // Qualquer outra coisa cancela o pedido e segue como mensagem nova.
  }

  if (isSummaryCommand(msg.text)) {
    const { data: txs } = await db
      .from('transactions')
      .select('amount, type')
      .eq('user_id', userId)
      .gte('date', `${mesAtual()}-01`);
    await sendWhatsApp(msg.from, buildMonthSummary(txs || []));
    return;
  }

  const lido = parseLancamento(msg.text);
  if (!lido) {
    await sendWhatsApp(msg.from, MSG_AJUDA);
    return;
  }

  const { data: perfis } = await db.from('perfis').select('id, tipo, is_padrao').eq('user_id', userId);
  const r = resolvePerfil(lido.prefixo, (perfis || []) as PerfilLike[]);
  if (!r.ok) {
    const pending: PendingLancamento = { tipo: r.faltando, lancamento: lido, messageId: msg.messageId, timestamp: msg.timestamp };
    await db.from('whatsapp_signups').upsert({
      phone: msg.from,
      step: 'confirmar_perfil',
      pending,
      updated_at: new Date().toISOString(),
    });
    await sendWhatsApp(msg.from, perguntaCriarPerfil(r.faltando));
    return;
  }
  await gravarLancamento(db, msg.from, userId, r.perfil, lido, msg.messageId, msg.timestamp);
}

async function gravarLancamento(
  db: SupabaseClient,
  phone: string,
  userId: string,
  perfil: { id: string; tipo: TipoPerfil },
  lido: LancamentoLido,
  messageId: string,
  timestamp: string,
) {
  const linha = toLinhaTransacao(lido, { userId, perfilId: perfil.id, messageId, timestamp });
  const { error } = await db.from('transactions').insert(linha);
  // 23505 = external_id repetido: a mesma mensagem já virou lançamento.
  if (error && error.code !== '23505') {
    console.error('whatsapp lançamento falhou, código', error.code);
    await sendWhatsApp(phone, MSG_ERRO_GRAVAR);
    return;
  }
  if (!error) await sendWhatsApp(phone, formatConfirmacao(lido, perfil.tipo));
}

// ---------------------------------------------------------------------------
// Número sem cadastro (RF-004)
// ---------------------------------------------------------------------------

function paraEstado(row: SignupRow | null): EstadoCadastro | null {
  if (!row) return null;
  return {
    step: row.step as PassoCadastro,
    inviteId: row.invite_id,
    inviteEmail: row.invite_email,
    name: row.name,
    termsAcceptedAt: row.terms_accepted_at,
    codeAttempts: row.code_attempts,
    updatedAt: row.updated_at,
  };
}

async function salvarEstado(db: SupabaseClient, phone: string, e: EstadoCadastro, extra: Record<string, unknown> = {}) {
  const { error } = await db.from('whatsapp_signups').upsert({
    phone,
    step: e.step,
    invite_id: e.inviteId,
    invite_email: e.inviteEmail,
    name: e.name,
    terms_accepted_at: e.termsAcceptedAt,
    terms_version: e.termsAcceptedAt ? TERMS_VERSION : null,
    code_attempts: e.codeAttempts,
    pending: null,
    updated_at: e.updatedAt,
    ...extra,
  });
  if (error) throw new Error(`whatsapp_signups: ${error.code}`);
}

async function mensagemDeCadastro(db: SupabaseClient, msg: MensagemRecebida, row: SignupRow | null) {
  const agora = new Date();
  const url = appUrl();
  let estadoAtual = paraEstado(row);
  // Estado vencido: zera tentativas e convite junto (proximoPasso recomeça).
  if (estadoAtual && estadoExpirado(estadoAtual, agora)) estadoAtual = null;

  let passo = proximoPasso(estadoAtual, msg.text, agora, url);

  if (passo.efeito.tipo === 'validar_codigo') {
    const resultado = await consultarConvite(db, passo.efeito.codigo);
    passo = aplicarConvite(passo.estado, resultado, agora);
    if (resultado.tipo === 'conta_existente') {
      const token = randomBytes(32).toString('base64url');
      await salvarEstado(db, msg.from, passo.estado, {
        link_token_hash: hashToken(token),
        link_expires_at: new Date(agora.getTime() + 60 * 60 * 1000).toISOString(),
      });
      const { error } = await db.auth.signInWithOtp({
        email: resultado.email,
        options: { shouldCreateUser: false, emailRedirectTo: `${url}/vincular-whatsapp?t=${token}` },
      });
      await sendWhatsApp(msg.from, error ? MSG_ERRO : passo.resposta);
      if (error) console.error('link mágico falhou:', error.status);
      return;
    }
    await salvarEstado(db, msg.from, passo.estado);
    await sendWhatsApp(msg.from, passo.resposta);
    return;
  }

  if (passo.efeito.tipo === 'criar_conta') {
    const ok = await criarConta(db, msg.from, passo.estado);
    if (ok) {
      await db.from('whatsapp_signups').delete().eq('phone', msg.from);
      await sendWhatsApp(msg.from, passo.resposta);
    } else {
      await sendWhatsApp(msg.from, MSG_ERRO);
    }
    return;
  }

  // Passos sem efeito só gravam quando o estado mudou (evita escrita a cada "oi").
  if (passo.estado !== estadoAtual) await salvarEstado(db, msg.from, passo.estado);
  await sendWhatsApp(msg.from, passo.resposta);
}

/**
 * Convite pelo código. "conta_existente" = convite já resgatado pela conta do
 * próprio e-mail do convite, que ainda não ligou número (usuário atual do
 * beta), ou convite livre cujo e-mail já tem conta. Nos dois casos a posse do
 * e-mail é provada pelo link mágico antes de ligar o número.
 */
async function consultarConvite(db: SupabaseClient, codigo: string): Promise<ResultadoConvite> {
  // O código só tem A-Z, 0-9 e "-" (normalizarCodigo), então ilike não tem curinga.
  const { data: convite } = await db
    .from('beta_invites')
    .select('id, email, used_by, expires_at')
    .ilike('code', codigo)
    .maybeSingle();
  if (!convite) return { tipo: 'invalido' };
  const email = String(convite.email).toLowerCase();

  const { data: conta } = await db
    .from('profiles')
    .select('id, whatsapp_phone')
    .ilike('email', email.replace(/[%_\\]/g, '\\$&'))
    .maybeSingle();

  if (convite.used_by) {
    if (conta && conta.id === convite.used_by && !conta.whatsapp_phone) {
      return { tipo: 'conta_existente', inviteId: convite.id, email };
    }
    return { tipo: 'invalido' };
  }
  if (convite.expires_at && Date.parse(convite.expires_at) < Date.now()) return { tipo: 'invalido' };
  if (conta) {
    return conta.whatsapp_phone ? { tipo: 'invalido' } : { tipo: 'conta_existente', inviteId: convite.id, email };
  }
  return { tipo: 'livre', inviteId: convite.id, email };
}

/** Cria a conta e ativa tudo numa RPC. Se a RPC falhar, apaga a conta: nada fica pela metade. */
async function criarConta(db: SupabaseClient, phone: string, e: EstadoCadastro): Promise<boolean> {
  if (!e.inviteId || !e.inviteEmail || !e.name) return false;
  const { data, error } = await db.auth.admin.createUser({
    email: e.inviteEmail,
    email_confirm: true,
    user_metadata: { full_name: e.name },
  });
  if (error || !data.user) {
    console.error('createUser falhou:', error?.status);
    return false;
  }
  const { error: rpcError } = await db.rpc('complete_whatsapp_signup', {
    p_user_id: data.user.id,
    p_phone: phone,
    p_invite_id: e.inviteId,
    p_terms_version: TERMS_VERSION,
  });
  if (rpcError) {
    console.error('complete_whatsapp_signup falhou:', rpcError.message);
    // profiles → auth.users não tem cascade: apaga antes, senão o deleteUser falha.
    // perfis e subscriptions caem em cascata junto com a conta.
    await db.from('profiles').delete().eq('id', data.user.id);
    const { error: delError } = await db.auth.admin.deleteUser(data.user.id);
    if (delError) console.error('rollback do cadastro falhou, conta órfã:', data.user.id);
    return false;
  }
  return true;
}
