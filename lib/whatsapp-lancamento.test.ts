import { describe, it, expect } from 'vitest';
import {
  parseValorBR,
  parseLancamento,
  formatConfirmacao,
  dataSP,
  toLinhaTransacao,
  categoriaProvisoria,
} from './whatsapp-lancamento';

describe('parseValorBR', () => {
  it.each([
    ['45', 4500],
    ['45,90', 4590],
    ['45.90', 4590],
    ['45.9', 4590],
    ['R$ 45', 4500],
    ['R$45,90', 4590],
    ['r$ 45', 4500],
    ['1.200', 120000],
    ['1.200,50', 120050],
    ['1200,50', 120050],
    ['1.234.567,89', 123456789],
  ])('%s → %i centavos', (raw, cent) => {
    expect(parseValorBR(raw)).toBe(cent);
  });

  it.each(['', 'abc', '0', '0,00', '1,2,3', '12.34.56', '-45', '1,200'])('recusa %s', (raw) => {
    expect(parseValorBR(raw)).toBeNull();
  });
});

describe('parseLancamento (RF-006)', () => {
  it('gastei 45 mercado → saída no perfil padrão', () => {
    expect(parseLancamento('gastei 45 mercado')).toEqual({
      prefixo: null,
      type: 'expense',
      centavos: 4500,
      descricao: 'Mercado',
    });
  });

  it('pj recebi 800 cliente → entrada no PJ', () => {
    expect(parseLancamento('pj recebi 800 cliente')).toMatchObject({ prefixo: 'pj', type: 'income', centavos: 80000, descricao: 'Cliente' });
  });

  it('mei paguei 200 fornecedor → saída no MEI', () => {
    expect(parseLancamento('MEI Paguei 200 fornecedor')).toMatchObject({ prefixo: 'mei', type: 'expense', centavos: 20000, descricao: 'Fornecedor' });
  });

  it('gastei 1.200,50 aluguel → 1200.50', () => {
    expect(parseLancamento('gastei 1.200,50 aluguel')?.centavos).toBe(120050);
  });

  it('aceita R$ com espaço e tira "no/na"', () => {
    expect(parseLancamento('comprei R$ 45,90 no mercado')).toMatchObject({ centavos: 4590, descricao: 'Mercado' });
  });

  it('sem descrição', () => {
    expect(parseLancamento('gastei 45')?.descricao).toBe('Sem descrição');
  });

  it('ignora espaços extras', () => {
    expect(parseLancamento('  pf   vendi   10   bolo de pote ')).toMatchObject({ prefixo: 'pf', type: 'income', centavos: 1000, descricao: 'Bolo de pote' });
  });

  it.each(['oi', 'saldo', 'gastei mercado', 'gastei 45mercado', 'pj', '', 'transferi 100 pf'])('não é lançamento: %s', (t) => {
    expect(parseLancamento(t)).toBeNull();
  });
});

describe('formatConfirmacao (RF-007)', () => {
  it('saída PF', () => {
    expect(formatConfirmacao({ type: 'expense', centavos: 4500, descricao: 'Mercado' }, 'pf')).toBe(
      '✅ Saída de R$ 45,00 – Mercado (PF) registrada',
    );
  });
  it('entrada PJ com milhar', () => {
    expect(formatConfirmacao({ type: 'income', centavos: 120050, descricao: 'Cliente' }, 'pj')).toBe(
      '✅ Entrada de R$ 1.200,50 – Cliente (PJ) registrada',
    );
  });
});

describe('dataSP', () => {
  it('23h30 de SP ainda é o mesmo dia (UTC já virou)', () => {
    // 2026-12-15T02:30:00Z = 14/12 23:30 em São Paulo
    expect(dataSP(Date.UTC(2026, 11, 15, 2, 30) / 1000)).toBe('2026-12-14');
  });
  it('aceita string', () => {
    expect(dataSP(String(Date.UTC(2026, 11, 15, 15) / 1000))).toBe('2026-12-15');
  });
});

describe('toLinhaTransacao', () => {
  it('monta a linha com external_id wa: e valor positivo', () => {
    const l = parseLancamento('gastei 45 mercado')!;
    expect(
      toLinhaTransacao(l, { userId: 'u1', perfilId: 'p1', messageId: 'wamid.X', timestamp: Date.UTC(2026, 11, 15, 15) / 1000 }),
    ).toEqual({
      user_id: 'u1',
      perfil_id: 'p1',
      external_id: 'wa:wamid.X',
      source: 'whatsapp',
      title: 'Mercado',
      amount: 45,
      type: 'expense',
      category: 'Variáveis',
      date: '2026-12-15',
      is_paid: true,
    });
  });
  it('categoria provisória de entrada', () => {
    expect(categoriaProvisoria('income')).toBe('Renda Extra');
  });
});
