/**
 * Cadastro pelo WhatsApp (RF-004) como máquina de estados pura.
 *
 * Quem consulta o convite, cria a conta e grava o estado é `lib/whatsapp-bot.ts`.
 * Aqui só se decide o próximo passo e o texto da resposta, para testar o fluxo
 * inteiro sem banco (o banco de desenvolvimento é o de produção).
 *
 * Ordem: termos → código de convite → nome → link no e-mail do convite.
 * O número só é ligado depois do clique no link e da confirmação na tela
 * (`/vincular-whatsapp`): ter o código não basta, é preciso provar a posse do
 * e-mail convidado. O beta é fechado: sem convite válido não há conta.
 */

export type PassoCadastro = 'termos' | 'codigo' | 'nome' | 'aguardando_link';

export interface EstadoCadastro {
  step: PassoCadastro;
  inviteId: string | null;
  inviteEmail: string | null;
  name: string | null;
  termsAcceptedAt: string | null;
  codeAttempts: number;
  /** ISO da última mudança; estado parado há mais de 24h recomeça do zero. */
  updatedAt: string;
}

export type Efeito =
  | { tipo: 'nenhum' }
  /** Consultar `beta_invites` pelo código e chamar `aplicarConvite`. */
  | { tipo: 'validar_codigo'; codigo: string }
  /** Convidar o e-mail (conta nova) e mandar o link que liga o número. */
  | { tipo: 'enviar_convite' };

export interface Passo {
  estado: EstadoCadastro;
  resposta: string;
  efeito: Efeito;
}

export const MAX_TENTATIVAS_CODIGO = 5;
const VALIDADE_MS = 24 * 60 * 60 * 1000;

export function estadoInicial(agora: Date): EstadoCadastro {
  return {
    step: 'termos',
    inviteId: null,
    inviteEmail: null,
    name: null,
    termsAcceptedAt: null,
    codeAttempts: 0,
    updatedAt: agora.toISOString(),
  };
}

export function estadoExpirado(estado: Pick<EstadoCadastro, 'updatedAt'>, agora: Date): boolean {
  const t = Date.parse(estado.updatedAt);
  return !Number.isFinite(t) || agora.getTime() - t > VALIDADE_MS;
}

function normalizar(texto: string): string {
  return texto
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[!.\s]+$/g, '');
}

export function isAceite(texto: string): boolean {
  return ['sim', 'aceito', 's', 'aceitar', 'concordo'].includes(normalizar(texto));
}

export function isSim(texto: string): boolean {
  return ['sim', 's', 'quero', 'pode', 'ok', 'cria', 'criar'].includes(normalizar(texto));
}

/** Códigos do beta são curtos e sem espaço; comparação em maiúsculas, como no banco. */
export function normalizarCodigo(texto: string): string | null {
  // Com espaço no meio é frase ("gastei 45 mercado"), não código.
  const c = texto.trim().toUpperCase();
  return /^[A-Z0-9-]{4,32}$/.test(c) ? c : null;
}

/** "fu***@gmail.com" — confirma o convite sem expor o e-mail a quem só tem o código. */
export function maskEmail(email: string): string {
  const [user, dominio] = email.split('@');
  if (!user || !dominio) return '***';
  return `${user.slice(0, 2)}***@${dominio}`;
}

/** "+55 11 ****-1234": mostra o suficiente para a pessoa reconhecer o próprio número. */
export function maskPhone(digitos: string): string {
  const d = digitos.replace(/\D/g, '');
  if (d.length < 8) return '****';
  const final = d.slice(-4);
  if (d.startsWith('55') && d.length >= 12) return `+55 ${d.slice(2, 4)} ****-${final}`;
  return `+${d.slice(0, 2)} ****-${final}`;
}

export function nomeValido(texto: string): string | null {
  const n = texto.trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > 60) return null;
  if (!/^[\p{L}][\p{L} '.-]*$/u.test(n)) return null;
  return n;
}

export function linkTermos(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, '')}/termos`;
}

export function msgBoasVindas(appUrl: string): string {
  return (
    '👋 Olá! Eu sou o Nexa, seu dinheiro pessoal e da empresa no WhatsApp.\n\n' +
    'O Nexa está em *beta fechado*: para entrar você precisa de um código de convite.\n\n' +
    `Antes, leia os Termos de Uso e a Política de Privacidade: ${linkTermos(appUrl)}\n\n` +
    'Responda *aceito* para continuar.'
  );
}

export const MSG_PEDIR_CODIGO = 'Obrigado! Agora mande o seu *código de convite*.';
export const MSG_PEDIR_ACEITE = 'Para continuar, responda *aceito* depois de ler os termos.';
export const MSG_CODIGO_INVALIDO = 'Esse código não é válido. Confira e mande de novo.';
export const MSG_BETA_FECHADO =
  'O Nexa está em beta fechado e esse número não tem convite. Peça um convite a quem te indicou o Nexa.';
export const MSG_NOME_INVALIDO = 'Não entendi o nome. Mande só como você quer ser chamado (ex.: Ana Souza).';
export const MSG_ERRO = 'Tive um problema para concluir agora. Tente de novo em alguns minutos.';

export function msgPedirNome(email: string): string {
  return `Convite encontrado para ${maskEmail(email)} ✅\nComo você quer ser chamado?`;
}

/** Enviada depois do clique no link (rota /api/whatsapp/vincular), não no cadastro. */
export function msgContaCriada(nome: string, appUrl: string): string {
  const primeiro = nome.split(' ')[0];
  return (
    `Pronto, ${primeiro}! Sua conta está ativa com o perfil PF 🎉\n\n` +
    'Experimente:\n• gastei 45 mercado\n• pj recebi 800 cliente\n• mei paguei 200 fornecedor\n\n' +
    `Para ver tudo no painel, entre em ${appUrl.replace(/\/+$/, '')}/login com o seu e-mail.`
  );
}

export function msgConfirmeEmail(email: string): string {
  return (
    `Falta só confirmar que o e-mail é seu: mandei um link para ${maskEmail(email)}.\n` +
    'Abra o e-mail, clique no link e confirme este número. O link vale 1 hora.'
  );
}

export function msgLinkEnviado(email: string): string {
  return (
    `Esse convite já é de uma conta do Nexa. Mandei um link para ${maskEmail(email)}.\n` +
    'Abra o e-mail *neste celular ou no computador* e clique no link para ligar este número à sua conta. O link vale 1 hora.'
  );
}

export const MSG_AGUARDANDO_LINK =
  'Estou esperando você clicar no link que mandei por e-mail. Se ele venceu, mande o código de convite de novo.';

/** Resultado da consulta do convite, feita pelo bot. */
export type ResultadoConvite =
  | { tipo: 'livre'; inviteId: string; email: string }
  /** Convite já resgatado pela conta do mesmo e-mail, que ainda não tem número. */
  | { tipo: 'conta_existente'; inviteId: string; email: string }
  | { tipo: 'invalido' };

function tocar(estado: EstadoCadastro, agora: Date, mudancas: Partial<EstadoCadastro>): EstadoCadastro {
  return { ...estado, ...mudancas, updatedAt: agora.toISOString() };
}

/**
 * Próximo passo a partir da mensagem recebida. `estado` nulo ou vencido
 * recomeça do início (boas-vindas), sem nada criado pela metade.
 */
export function proximoPasso(estado: EstadoCadastro | null, texto: string, agora: Date, appUrl: string): Passo {
  if (!estado || estadoExpirado(estado, agora)) {
    return { estado: estadoInicial(agora), resposta: msgBoasVindas(appUrl), efeito: { tipo: 'nenhum' } };
  }

  switch (estado.step) {
    case 'termos':
      if (!isAceite(texto)) return { estado, resposta: MSG_PEDIR_ACEITE, efeito: { tipo: 'nenhum' } };
      return {
        estado: tocar(estado, agora, { step: 'codigo', termsAcceptedAt: agora.toISOString() }),
        resposta: MSG_PEDIR_CODIGO,
        efeito: { tipo: 'nenhum' },
      };

    case 'codigo':
    case 'aguardando_link': {
      if (estado.codeAttempts >= MAX_TENTATIVAS_CODIGO) {
        return { estado, resposta: MSG_BETA_FECHADO, efeito: { tipo: 'nenhum' } };
      }
      const codigo = normalizarCodigo(texto);
      if (!codigo) {
        const resposta = estado.step === 'aguardando_link' ? MSG_AGUARDANDO_LINK : MSG_CODIGO_INVALIDO;
        return { estado, resposta, efeito: { tipo: 'nenhum' } };
      }
      return { estado, resposta: '', efeito: { tipo: 'validar_codigo', codigo } };
    }

    case 'nome': {
      const nome = nomeValido(texto);
      if (!nome) return { estado, resposta: MSG_NOME_INVALIDO, efeito: { tipo: 'nenhum' } };
      return {
        estado: tocar(estado, agora, { step: 'aguardando_link', name: nome }),
        resposta: msgConfirmeEmail(estado.inviteEmail || ''),
        efeito: { tipo: 'enviar_convite' },
      };
    }
  }
}

/** Continua o passo `validar_codigo` com o que o banco respondeu. */
export function aplicarConvite(estado: EstadoCadastro, r: ResultadoConvite, agora: Date): Passo {
  if (r.tipo === 'invalido') {
    const tentativas = estado.codeAttempts + 1;
    const resposta = tentativas >= MAX_TENTATIVAS_CODIGO ? MSG_BETA_FECHADO : MSG_CODIGO_INVALIDO;
    return { estado: tocar(estado, agora, { codeAttempts: tentativas }), resposta, efeito: { tipo: 'nenhum' } };
  }
  if (r.tipo === 'livre') {
    return {
      estado: tocar(estado, agora, { step: 'nome', inviteId: r.inviteId, inviteEmail: r.email }),
      resposta: msgPedirNome(r.email),
      efeito: { tipo: 'nenhum' },
    };
  }
  return {
    estado: tocar(estado, agora, { step: 'aguardando_link', inviteId: r.inviteId, inviteEmail: r.email }),
    resposta: msgLinkEnviado(r.email),
    efeito: { tipo: 'nenhum' },
  };
}
