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
import { formatMoney } from './format';
import { dataSP } from './whatsapp-lancamento';
import { parseTransferencia, msgTransferenciaRegistrada, msgPerfilFaltando } from './transferencia';
import { parseComandoDas, competenciaPadrao, rotuloCompetencia, msgDasSugestao, msgDasRegistrado, msgDasJaPago } from './das';
import { valorDasSugerido, type AtividadeMei, type LinhaConfig } from './config-oficial';
import { isComandoTeto, MSG_TETO_SEM_MEI, resumirTeto, textoTeto, textoAlertaTeto, AVISO_CONTADOR, aberturaDepoisDoAno, nivelAlerta, notasTeto, type FaturamentoMei, type NivelAlerta, type TetoDetalhe } from './teto-mei';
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
const LINK_VALIDADE_MS = 60 * 60 * 1000;
const REENVIO_MIN_MS = 10 * 60 * 1000;
const MSG_LINK_RECENTE = 'Já mandei o link para o seu e-mail há poucos minutos. Confira a caixa de entrada e o spam.';

interface SignupRow {
  phone: string;
  step: PassoCadastro | 'confirmar_perfil';
  invite_id: string | null;
  invite_email: string | null;
  name: string | null;
  terms_accepted_at: string | null;
  code_attempts: number;
  pending: PendingLancamento | null;
  link_expires_at: string | null;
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

  // Retenção (LGPD): cadastros abandonados somem em 48h; ids de mensagem em 7 dias.
  // Roda aqui, a cada mensagem, para não depender de agendador; são deletes por índice.
  await limparDadosAntigos(db);

  try {
    await processar(db, msg);
  } catch (err) {
    // Libera o message_id: sem isso, a reentrega da Meta seria descartada
    // como repetida e a pessoa ficaria sem resposta nem lançamento.
    await db.from('whatsapp_inbound').delete().eq('message_id', msg.messageId);
    throw err;
  }
}

export const RETENCAO_CADASTRO_MS = 48 * 60 * 60 * 1000;
export const RETENCAO_INBOUND_MS = 7 * 24 * 60 * 60 * 1000;

async function limparDadosAntigos(db: SupabaseClient) {
  const agora = Date.now();
  const r1 = await db.from('whatsapp_signups').delete().lt('updated_at', new Date(agora - RETENCAO_CADASTRO_MS).toISOString());
  const r2 = await db.from('whatsapp_inbound').delete().lt('received_at', new Date(agora - RETENCAO_INBOUND_MS).toISOString());
  if (r1.error || r2.error) console.error('limpeza de retenção falhou:', r1.error?.code, r2.error?.code);
}

async function processar(db: SupabaseClient, msg: MensagemRecebida): Promise<void> {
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
    const vencido = Date.now() - Date.parse(signup.updated_at) > PEDIDO_VALIDADE_MS;
    if (!vencido && isSim(msg.text)) {
      const p = signup.pending;
      const { data: perfilId, error } = await db.rpc('criar_perfil', { p_user_id: userId, p_tipo: p.tipo });
      if (error || !perfilId) {
        // O pedido fica guardado: um novo "sim" tenta de novo.
        await sendWhatsApp(msg.from, MSG_ERRO_GRAVAR);
        return;
      }
      const ok = await gravarLancamento(db, msg.from, userId, { id: perfilId as string, tipo: p.tipo }, p.lancamento, p.messageId, p.timestamp);
      if (ok) await db.from('whatsapp_signups').delete().eq('phone', msg.from);
      return;
    }
    // Qualquer outra coisa cancela o pedido e segue como mensagem nova.
    await db.from('whatsapp_signups').delete().eq('phone', msg.from);
  }

  if (isSummaryCommand(msg.text)) {
    const { data: txs } = await db
      .from('transactions')
      .select('amount, type, transferencia_id')
      .eq('user_id', userId)
      .gte('date', `${mesAtual()}-01`);
    await sendWhatsApp(msg.from, buildMonthSummary(txs || []));
    return;
  }

  // RF-014: "teto" antes do lançamento ("teto 500" não é comando e segue adiante).
  if (isComandoTeto(msg.text)) {
    await responderTeto(db, userId, msg);
    return;
  }

  // Transferência e DAS vêm antes do lançamento comum: "tirei 500 do mei" e
  // "paguei das" também casariam com o formato de lançamento.
  const transf = parseTransferencia(msg.text);
  if (transf) {
    await transferir(db, userId, msg, transf);
    return;
  }
  const das = parseComandoDas(msg.text);
  if (das) {
    await pagarDas(db, userId, msg, das.centavos);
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
    // Um pedido por vez: um segundo lançamento sem perfil substitui o primeiro,
    // e a pergunta mostra qual vai ser gravado.
    const { error } = await db.from('whatsapp_signups').upsert({
      phone: msg.from,
      step: 'confirmar_perfil',
      pending,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      console.error('pedido de perfil não gravado, código', error.code);
      await sendWhatsApp(msg.from, MSG_ERRO_GRAVAR);
      return;
    }
    await sendWhatsApp(msg.from, perguntaCriarPerfil(r.faltando, lido));
    return;
  }
  await gravarLancamento(db, msg.from, userId, r.perfil, lido, msg.messageId, msg.timestamp);
}

/** Valor em texto para o WhatsApp: espaço comum no lugar do não separável. */
const reais = (v: number) => formatMoney(v).replace(/\u00a0/g, ' ');

async function transferir(db: SupabaseClient, userId: string, msg: MensagemRecebida, t: ReturnType<typeof parseTransferencia>) {
  if (!t) return;
  if ('erro' in t) {
    await sendWhatsApp(msg.from, t.erro);
    return;
  }
  const { data: perfis } = await db.from('perfis').select('id, tipo').eq('user_id', userId);
  const achar = (tipo: TipoPerfil) => (perfis || []).find((p) => p.tipo === tipo)?.id as string | undefined;
  const origem = achar(t.origem);
  const destino = achar(t.destino);
  const faltando = !origem ? t.origem : !destino ? t.destino : null;
  if (faltando) {
    await sendWhatsApp(msg.from, msgPerfilFaltando(faltando, appUrl()));
    return;
  }
  const { data: r, error } = await db.rpc('criar_transferencia', {
    p_user_id: userId,
    p_origem: origem,
    p_destino: destino,
    p_valor: t.centavos / 100,
    p_data: dataSP(msg.timestamp),
    p_source: 'whatsapp',
    p_external_id: `wa:${msg.messageId}`,
  });
  if (error) {
    console.error('whatsapp transferência falhou, código', error.code);
    await sendWhatsApp(msg.from, MSG_ERRO_GRAVAR);
    return;
  }
  // Reentrega da mesma mensagem: já foi registrada e respondida.
  if ((r as { ja_existia?: boolean } | null)?.ja_existia) return;
  await sendWhatsApp(msg.from, msgTransferenciaRegistrada(t, reais));
}

/**
 * "paguei das" (RF-016). Sem valor, só responde a sugestão e pede a
 * confirmação com o valor — assim ele é editável sem guardar conversa. Com
 * valor, lança em "Impostos e DAS" no MEI e marca a competência.
 */
async function pagarDas(db: SupabaseClient, userId: string, msg: MensagemRecebida, centavos: number | null) {
  const { data: mei } = await db.from('perfis').select('id, atividade_mei').eq('user_id', userId).eq('tipo', 'mei').maybeSingle();
  if (!mei) {
    await sendWhatsApp(msg.from, msgPerfilFaltando('mei', appUrl()));
    return;
  }
  // Reentrega da Meta: esta mensagem já virou lançamento e já foi respondida.
  const { data: mesmaMsg } = await db.from('transactions').select('id').eq('user_id', userId).eq('external_id', `wa:${msg.messageId}`).maybeSingle();
  if (mesmaMsg) return;

  const competencia = competenciaPadrao(dataSP(msg.timestamp));
  const { data: jaPago } = await db.from('das_pagamentos').select('id').eq('perfil_id', mei.id).eq('competencia', competencia).maybeSingle();
  if (jaPago) {
    await sendWhatsApp(msg.from, msgDasJaPago(competencia));
    return;
  }

  if (centavos === null) {
    const { data: cfg } = await db.from('config_oficial').select('chave, valor, vigencia_inicio, vigencia_fim, previsao');
    const s = valorDasSugerido((mei.atividade_mei as AtividadeMei | null) ?? null, competencia, (cfg || []) as LinhaConfig[]);
    await sendWhatsApp(msg.from, msgDasSugestao(competencia, s ? reais(s.valor) : null, s?.conferir ?? false));
    return;
  }

  // Uma gravação só (RPC registrar_das): lançamento e marcação juntos.
  const { error } = await db.rpc('registrar_das', {
    p_user: userId,
    p_perfil: mei.id,
    p_competencia: competencia,
    p_valor: centavos / 100,
    p_lancar: true,
    p_data: dataSP(msg.timestamp),
    p_external_id: `wa:${msg.messageId}`,
    p_source: 'whatsapp',
  });
  if (error) {
    // 23505 em external_id: a mesma mensagem já foi gravada (reentrega da Meta).
    if (error.code === '23505' && !error.message?.includes('das_ja_pago')) return;
    if (error.message?.includes('das_ja_pago')) {
      await sendWhatsApp(msg.from, msgDasJaPago(competencia));
      return;
    }
    console.error('whatsapp DAS falhou, código', error.code);
    await sendWhatsApp(msg.from, MSG_ERRO_GRAVAR);
    return;
  }
  await sendWhatsApp(msg.from, msgDasRegistrado(competencia, reais(centavos / 100)));
}

/** RF-014: "Você faturou R$ X de R$ Y em 2027 (Z%). Faltam R$ W." */
async function responderTeto(db: SupabaseClient, userId: string, msg: MensagemRecebida) {
  // O perfil vem filtrado por user_id: faturamento_mei roda como service_role
  // (sem RLS) e só pode receber perfil do próprio remetente.
  const { data: mei, error: erroPerfil } = await db.from('perfis').select('id').eq('user_id', userId).eq('tipo', 'mei').maybeSingle();
  if (erroPerfil) {
    console.error('teto: perfil falhou, código', erroPerfil.code);
    await sendWhatsApp(msg.from, MSG_ERRO_GRAVAR);
    return;
  }
  if (!mei) {
    await sendWhatsApp(msg.from, MSG_TETO_SEM_MEI);
    return;
  }
  const ano = Number(mesAtual().slice(0, 4));
  const [fat, det] = await Promise.all([
    db.rpc('faturamento_mei', { p_perfil: mei.id, p_ano: ano }),
    db.rpc('teto_mei_detalhe', { p_perfil: mei.id, p_ano: ano }),
  ]);
  const error = fat.error ?? det.error;
  const linha = (Array.isArray(fat.data) ? fat.data[0] : fat.data) as FaturamentoMei | undefined;
  const detalhe = (Array.isArray(det.data) ? det.data[0] : det.data) as TetoDetalhe | undefined;
  const r = error ? null : resumirTeto(linha ?? null, detalhe?.tolerancia ?? null);
  // PRD v1.7: proporcional, previsão (LC 238/2026) e data a completar.
  const notas = notasTeto(detalhe ?? null, ano, 'bot').join(' ');
  // Abertura depois do ano: o teto não é calculado; só pede para conferir a data.
  if (!error && aberturaDepoisDoAno(detalhe?.data_abertura, ano)) {
    await sendWhatsApp(msg.from, notas);
    return;
  }
  if (!r) {
    if (error) console.error('teto: faturamento falhou, código', error.code);
    await sendWhatsApp(msg.from, error ? MSG_ERRO_GRAVAR : `Ainda não tenho o teto do MEI de ${ano} cadastrado.${notas ? ` ${notas}` : ''}`);
    return;
  }
  const base = notas ? `${textoTeto(ano, r)} ${notas}` : textoTeto(ano, r);
  await sendWhatsApp(msg.from, r.nivel === 'ok' ? base : `${base} ${AVISO_CONTADOR}`);
}

/**
 * RF-015: depois de uma entrada no MEI, o alerta de 80%/100% vai na própria
 * resposta (sem template). O banco devolve o alerta PENDENTE; ele só é marcado
 * como visto depois que a mensagem sai (`marcarAlertaEnviado`), então falha no
 * envio não o perde. Falha aqui não derruba a confirmação do lançamento.
 */
async function alertaTetoDoLancamento(db: SupabaseClient, userId: string, perfilId: string, data: string): Promise<{ texto: string; ano: number; nivel: NivelAlerta } | null> {
  const ano = Number(data.slice(0, 4));
  const { data: rows, error } = await db.rpc('registrar_alertas_teto_servidor', { p_user: userId, p_perfil: perfilId, p_ano: ano });
  if (error) {
    console.error('teto: alerta falhou, código', error.code);
    return null;
  }
  const a = Array.isArray(rows) ? rows[0] : null;
  if (!a) return null;
  const nivel = nivelAlerta(a.nivel);
  return { texto: textoAlertaTeto(nivel, ano, Number(a.faturamento), Number(a.teto)), ano, nivel };
}

async function marcarAlertaEnviado(db: SupabaseClient, userId: string, ano: number, nivel: number) {
  const { error } = await db.rpc('marcar_alerta_teto_exibido_servidor', { p_user: userId, p_ano: ano, p_nivel: nivel });
  if (error) console.error('teto: marcar alerta falhou, código', error.code);
}

async function gravarLancamento(
  db: SupabaseClient,
  phone: string,
  userId: string,
  perfil: { id: string; tipo: TipoPerfil },
  lido: LancamentoLido,
  messageId: string,
  timestamp: string,
): Promise<boolean> {
  const linha = toLinhaTransacao(lido, { userId, perfilId: perfil.id, messageId, timestamp });
  const { error } = await db.from('transactions').insert(linha);
  // 23505 = external_id repetido: a mesma mensagem já virou lançamento.
  if (error && error.code !== '23505') {
    console.error('whatsapp lançamento falhou, código', error.code);
    await sendWhatsApp(phone, MSG_ERRO_GRAVAR);
    return false;
  }
  if (!error) {
    const alerta = perfil.tipo === 'mei' && linha.type === 'income'
      ? await alertaTetoDoLancamento(db, userId, perfil.id, linha.date)
      : null;
    const confirmacao = formatConfirmacao(lido, perfil.tipo);
    const enviado = await sendWhatsApp(phone, alerta ? `${confirmacao}\n\n${alerta.texto}` : confirmacao);
    if (alerta && enviado) await marcarAlertaEnviado(db, userId, alerta.ano, alerta.nivel);
  }
  return true;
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
      await enviarLink(db, msg.from, row, passo.estado, passo.resposta, agora, url, false);
      return;
    }
    await salvarEstado(db, msg.from, passo.estado);
    await sendWhatsApp(msg.from, passo.resposta);
    return;
  }

  if (passo.efeito.tipo === 'enviar_convite') {
    await enviarLink(db, msg.from, row, passo.estado, passo.resposta, agora, url, true);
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

/**
 * Manda o link que liga o número à conta. O número só é ligado depois do
 * clique e da confirmação em /vincular-whatsapp: quem tem só o código não
 * consegue ligar o próprio número à conta do e-mail convidado.
 *
 * Conta nova: `inviteUserByEmail` cria a conta (ainda sem número) e manda o
 * convite. Conta que já existe: link mágico de login.
 * No máximo 1 e-mail a cada 10 min por número e por convite.
 */
async function enviarLink(
  db: SupabaseClient,
  phone: string,
  row: SignupRow | null,
  estado: EstadoCadastro,
  resposta: string,
  agora: Date,
  url: string,
  contaNova: boolean,
) {
  if (!estado.inviteId || !estado.inviteEmail) {
    await sendWhatsApp(phone, MSG_ERRO);
    return;
  }
  // O link vale 1h: "expira daqui a mais de 50 min" = enviado há menos de 10.
  const limite = new Date(agora.getTime() + LINK_VALIDADE_MS - REENVIO_MIN_MS).toISOString();
  const { count: recentesDoConvite } = await db
    .from('whatsapp_signups')
    .select('phone', { count: 'exact', head: true })
    .eq('invite_id', estado.inviteId)
    .gt('link_expires_at', limite);
  const ultimoLink = row?.link_expires_at ? Date.parse(row.link_expires_at) : 0;
  if (ultimoLink - agora.getTime() > LINK_VALIDADE_MS - REENVIO_MIN_MS || (recentesDoConvite ?? 0) > 0) {
    await sendWhatsApp(phone, MSG_LINK_RECENTE);
    return;
  }

  const token = randomBytes(32).toString('base64url');
  await salvarEstado(db, phone, estado, {
    link_token_hash: hashToken(token),
    link_expires_at: new Date(agora.getTime() + LINK_VALIDADE_MS).toISOString(),
  });
  const redirectTo = `${url}/vincular-whatsapp?t=${token}`;

  let error: { status?: number; message?: string } | null = null;
  if (contaNova) {
    ({ error } = await db.auth.admin.inviteUserByEmail(estado.inviteEmail, {
      data: { full_name: estado.name },
      redirectTo,
    }));
  }
  // Conta existente, ou o convite achou o e-mail já cadastrado (corrida ou
  // convite anterior não clicado): manda link mágico de login.
  if (!contaNova || (error && /already|registered|exists/i.test(error.message || ''))) {
    ({ error } = await db.auth.signInWithOtp({
      email: estado.inviteEmail,
      options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
    }));
  }
  if (error) console.error('envio do link falhou:', error.status);
  await sendWhatsApp(phone, error ? MSG_ERRO : resposta);
}
