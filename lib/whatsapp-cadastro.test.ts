import { describe, it, expect } from 'vitest';
import {
  proximoPasso,
  aplicarConvite,
  estadoInicial,
  isAceite,
  maskEmail,
  maskPhone,
  nomeValido,
  normalizarCodigo,
  MAX_TENTATIVAS_CODIGO,
  MSG_BETA_FECHADO,
  MSG_CODIGO_INVALIDO,
  MSG_PEDIR_CODIGO,
  msgContaCriada,
  type EstadoCadastro,
} from './whatsapp-cadastro';

const URL = 'https://app.nexa.test';
const t0 = new Date('2026-12-15T12:00:00Z');
const depois = (min: number) => new Date(t0.getTime() + min * 60_000);

describe('fluxo do cadastro (RF-004)', () => {
  it('número sem cadastro manda "oi" → boas-vindas, avisa beta fechado e pede aceite', () => {
    const p = proximoPasso(null, 'oi', t0, URL);
    expect(p.estado.step).toBe('termos');
    expect(p.resposta).toContain('beta fechado');
    expect(p.resposta).toContain(`${URL}/termos`);
    expect(p.efeito.tipo).toBe('nenhum');
  });

  it('"gastei 45 mercado" sem cadastro não vira lançamento: inicia o cadastro', () => {
    const p = proximoPasso(null, 'gastei 45 mercado', t0, URL);
    expect(p.estado.step).toBe('termos');
    expect(p.efeito.tipo).toBe('nenhum');
  });

  it('fluxo completo: aceito → código → nome → link no e-mail', () => {
    let p = proximoPasso(null, 'oi', t0, URL);
    p = proximoPasso(p.estado, 'Aceito!', depois(1), URL);
    expect(p.estado.step).toBe('codigo');
    expect(p.estado.termsAcceptedAt).toBe(depois(1).toISOString());
    expect(p.resposta).toBe(MSG_PEDIR_CODIGO);

    p = proximoPasso(p.estado, ' nexa-1234 ', depois(2), URL);
    expect(p.efeito).toEqual({ tipo: 'validar_codigo', codigo: 'NEXA-1234' });

    p = aplicarConvite(p.estado, { tipo: 'livre', inviteId: 'i1', email: 'fulana@gmail.com' }, depois(3));
    expect(p.estado).toMatchObject({ step: 'nome', inviteId: 'i1', inviteEmail: 'fulana@gmail.com' });
    expect(p.resposta).toContain('fu***@gmail.com');

    p = proximoPasso(p.estado, 'Ana Souza', depois(4), URL);
    // Ter o código não basta: o número só é ligado depois do clique no e-mail.
    expect(p.efeito.tipo).toBe('enviar_convite');
    expect(p.estado).toMatchObject({ step: 'aguardando_link', name: 'Ana Souza' });
    expect(p.resposta).toContain('fu***@gmail.com');
  });

  it('mensagem final só cita o primeiro nome', () => {
    expect(msgContaCriada('Ana Souza', URL)).toContain('Pronto, Ana!');
  });

  it('sem aceite não avança', () => {
    const e = proximoPasso(null, 'oi', t0, URL).estado;
    const p = proximoPasso(e, 'talvez', depois(1), URL);
    expect(p.estado.step).toBe('termos');
  });

  it('código inválido conta tentativa e trava em 5', () => {
    let e: EstadoCadastro = { ...estadoInicial(t0), step: 'codigo' };
    for (let i = 1; i <= MAX_TENTATIVAS_CODIGO; i++) {
      const p = aplicarConvite(e, { tipo: 'invalido' }, depois(i));
      e = p.estado;
      expect(e.codeAttempts).toBe(i);
      expect(p.resposta).toBe(i < MAX_TENTATIVAS_CODIGO ? MSG_CODIGO_INVALIDO : MSG_BETA_FECHADO);
    }
    const travado = proximoPasso(e, 'OUTRO-1', depois(10), URL);
    expect(travado.efeito.tipo).toBe('nenhum');
    expect(travado.resposta).toBe(MSG_BETA_FECHADO);
  });

  it('convite de conta existente → aguardando link', () => {
    const e: EstadoCadastro = { ...estadoInicial(t0), step: 'codigo' };
    const p = aplicarConvite(e, { tipo: 'conta_existente', inviteId: 'i1', email: 'beta@x.com' }, depois(1));
    expect(p.estado.step).toBe('aguardando_link');
    expect(p.resposta).toContain('be***@x.com');
  });

  it('estado parado há mais de 24h recomeça do início', () => {
    const e: EstadoCadastro = { ...estadoInicial(t0), step: 'nome', inviteId: 'i1' };
    const p = proximoPasso(e, 'Ana', depois(24 * 60 + 1), URL);
    expect(p.estado.step).toBe('termos');
    expect(p.estado.inviteId).toBeNull();
    expect(p.efeito.tipo).toBe('nenhum');
  });

  it('nome inválido não cria conta', () => {
    const e: EstadoCadastro = { ...estadoInicial(t0), step: 'nome' };
    expect(proximoPasso(e, '123', depois(1), URL).efeito.tipo).toBe('nenhum');
  });
});

describe('auxiliares', () => {
  it('isAceite', () => {
    expect(isAceite('SIM')).toBe(true);
    expect(isAceite('aceito.')).toBe(true);
    expect(isAceite('não')).toBe(false);
  });
  it('maskEmail', () => {
    expect(maskEmail('ab@c.com')).toBe('ab***@c.com');
    expect(maskEmail('quebrado')).toBe('***');
  });
  it('maskPhone', () => {
    expect(maskPhone('5511999981234')).toBe('+55 11 ****-1234');
    expect(maskPhone('14155550123')).toBe('+14 ****-0123');
    expect(maskPhone('123')).toBe('****');
  });
  it('nomeValido', () => {
    expect(nomeValido('  maria   da silva ')).toBe('maria da silva');
    expect(nomeValido("D'Ávila")).toBe("D'Ávila");
    expect(nomeValido('a')).toBeNull();
    expect(nomeValido('<script>')).toBeNull();
  });
  it('normalizarCodigo', () => {
    expect(normalizarCodigo(' abc-123 ')).toBe('ABC-123');
    expect(normalizarCodigo('abc 123')).toBeNull();
    expect(normalizarCodigo('ab')).toBeNull();
    expect(normalizarCodigo('gastei 45 mercado')).toBeNull();
  });
});
