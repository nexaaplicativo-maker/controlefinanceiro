import { describe, it, expect } from 'vitest';
import {
  parseAllowedEmails,
  isEmailAllowed,
  isPluggyApiUrl,
  isPluggyId,
  mapCategory,
  toTransactionRow,
  recentOnly,
  buildAlertText,
  buildMonthSummary,
  toTemplateParam,
  isSummaryCommand,
  MAX_ALERTAS_INDIVIDUAIS,
  type PluggyTransactionLike,
} from './open-finance';

/** O Intl do pt-BR separa "R$" do número com um espaço sem quebra (U+00A0). */
const NB = ' ';

const tx = (over: Partial<PluggyTransactionLike> = {}): PluggyTransactionLike => ({
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  description: 'Mercado',
  amount: -50,
  date: '2026-12-14T10:00:00.000Z',
  type: 'DEBIT',
  category: null,
  ...over,
});

describe('liberação por e-mail', () => {
  it('separa por vírgula, ignora espaço, caixa e itens vazios', () => {
    expect(parseAllowedEmails(' A@x.com, ,b@Y.com ')).toEqual(['a@x.com', 'b@y.com']);
  });

  it('variável ausente libera ninguém', () => {
    expect(parseAllowedEmails(undefined)).toEqual([]);
    expect(isEmailAllowed('a@x.com', undefined)).toBe(false);
    expect(isEmailAllowed('a@x.com', '')).toBe(false);
  });

  it('compara sem diferenciar maiúsculas', () => {
    expect(isEmailAllowed('Dono@Gmail.com', 'dono@gmail.com')).toBe(true);
  });

  it('usuário sem e-mail nunca é liberado', () => {
    expect(isEmailAllowed(null, 'a@x.com')).toBe(false);
  });

  it('não aceita e-mail parecido', () => {
    expect(isEmailAllowed('a@x.com.br', 'a@x.com')).toBe(false);
  });
});

describe('isPluggyApiUrl', () => {
  it('aceita a API da Pluggy', () => {
    expect(isPluggyApiUrl('https://api.pluggy.ai/transactions?ids=1')).toBe(true);
    expect(isPluggyApiUrl('https://api.pluggy.ai/v2/transactions?createdAtFrom=x&page=2')).toBe(true);
  });

  it('recusa domínio que só começa igual', () => {
    expect(isPluggyApiUrl('https://api.pluggy.ai.evil.com/transactions')).toBe(false);
  });

  it('recusa credencial embutida, que desvia o host', () => {
    expect(isPluggyApiUrl('https://api.pluggy.ai@evil.com/transactions')).toBe(false);
    expect(isPluggyApiUrl('https://user:pass@api.pluggy.ai/transactions')).toBe(false);
  });

  it('recusa http, porta e subdomínio', () => {
    expect(isPluggyApiUrl('http://api.pluggy.ai/transactions')).toBe(false);
    expect(isPluggyApiUrl('https://api.pluggy.ai:8443/transactions')).toBe(false);
    expect(isPluggyApiUrl('https://x.api.pluggy.ai/transactions')).toBe(false);
  });

  it('recusa lixo', () => {
    expect(isPluggyApiUrl('nao-e-url')).toBe(false);
    expect(isPluggyApiUrl('')).toBe(false);
  });
});

describe('isPluggyId', () => {
  it('aceita UUID', () => {
    expect(isPluggyId('a1b2c3d4-0000-4000-8000-000000000001')).toBe(true);
  });

  it('recusa caminho e não-string', () => {
    expect(isPluggyId('../accounts')).toBe(false);
    expect(isPluggyId('a1b2c3d4-0000-4000-8000-000000000001/../x')).toBe(false);
    expect(isPluggyId(123)).toBe(false);
    expect(isPluggyId(undefined)).toBe(false);
  });
});

describe('mapCategory', () => {
  it('saída de conta de cartão é Cartões', () => {
    expect(mapCategory(tx(), 'CREDIT')).toBe('Cartões');
  });

  it('saída de conta corrente é Variáveis', () => {
    expect(mapCategory(tx(), 'BANK')).toBe('Variáveis');
  });

  it('saída classificada como investimento é Investimentos', () => {
    expect(mapCategory(tx({ category: 'Investments' }), 'BANK')).toBe('Investimentos');
  });

  it('entrada de salário é Salário', () => {
    expect(mapCategory(tx({ type: 'CREDIT', category: 'Salary' }), 'BANK')).toBe('Salário');
  });

  it('qualquer outra entrada é Renda Extra, que existe no app', () => {
    expect(mapCategory(tx({ type: 'CREDIT', category: 'Transfer - PIX' }), 'BANK')).toBe('Renda Extra');
    expect(mapCategory(tx({ type: 'CREDIT', category: null }), 'BANK')).toBe('Renda Extra');
  });

  it('entrada em conta de cartão (estorno) não vira Cartões', () => {
    expect(mapCategory(tx({ type: 'CREDIT' }), 'CREDIT')).toBe('Renda Extra');
  });
});

describe('toTransactionRow', () => {
  it('monta a linha no formato da tabela', () => {
    expect(toTransactionRow(tx(), 'user-1', 'BANK')).toEqual({
      user_id: 'user-1',
      external_id: 'pluggy:a1b2c3d4-0000-4000-8000-000000000001',
      source: 'openfinance',
      title: 'Mercado',
      amount: 50,
      type: 'expense',
      category: 'Variáveis',
      date: '2026-12-14',
      is_paid: true,
    });
  });

  it('amount é sempre positivo', () => {
    expect(toTransactionRow(tx({ amount: -12.5 }), 'u', 'BANK').amount).toBe(12.5);
    expect(toTransactionRow(tx({ amount: 12.5, type: 'CREDIT' }), 'u', 'BANK').amount).toBe(12.5);
  });

  it('descrição vazia ganha título padrão e longa é cortada', () => {
    expect(toTransactionRow(tx({ description: '   ' }), 'u', 'BANK').title).toBe('Transação bancária');
    expect(toTransactionRow(tx({ description: null }), 'u', 'BANK').title).toBe('Transação bancária');
    expect(toTransactionRow(tx({ description: 'x'.repeat(300) }), 'u', 'BANK').title).toHaveLength(120);
  });

  it('valor inválido vira zero, nunca NaN', () => {
    expect(toTransactionRow(tx({ amount: Number.NaN }), 'u', 'BANK').amount).toBe(0);
  });
});

describe('recentOnly', () => {
  it('mantém só a partir da data de corte, inclusive', () => {
    const lista = [{ date: '2026-12-10' }, { date: '2026-12-11' }, { date: '2026-12-14' }];
    expect(recentOnly(lista, '2026-12-11')).toEqual([{ date: '2026-12-11' }, { date: '2026-12-14' }]);
  });
});

describe('buildAlertText', () => {
  it('sem lançamento, sem aviso', () => {
    expect(buildAlertText([], 'Nubank')).toBeNull();
  });

  it('poucos lançamentos: um bloco por lançamento', () => {
    const texto = buildAlertText(
      [
        { title: 'Mercado', amount: 50, type: 'expense', date: '2026-12-14' },
        { title: 'Pix recebido', amount: 100, type: 'income', date: '2026-12-14' },
      ],
      'Nubank',
    );
    expect(texto).toBe(
      `💸 Saída de R$${NB}50,00\nMercado\n🏦 Nubank\n\n💰 Entrada de R$${NB}100,00\nPix recebido\n🏦 Nubank`,
    );
  });

  it('muitos lançamentos: um resumo só', () => {
    const muitos = Array.from({ length: MAX_ALERTAS_INDIVIDUAIS + 1 }, (_, i) => ({
      title: `t${i}`,
      amount: 10,
      type: i === 0 ? 'income' : 'expense',
      date: '2026-12-14',
    }));
    expect(buildAlertText(muitos, 'Itaú')).toBe(
      `🏦 Itaú: 6 novas movimentações\n💰 Entradas: R$${NB}10,00\n💸 Saídas: R$${NB}50,00\nVeja tudo no Nexa.`,
    );
  });
});

describe('buildMonthSummary', () => {
  it('soma entradas, saídas e saldo, aceitando numeric como string', () => {
    expect(
      buildMonthSummary([
        { amount: '1000', type: 'income' },
        { amount: 250.5, type: 'expense' },
      ]),
    ).toBe(`📊 Resumo do mês\n💰 Entradas: R$${NB}1.000,00\n💸 Saídas: R$${NB}250,50\n🧮 Saldo: R$${NB}749,50`);
  });
  it('ignora as pernas de transferência entre perfis (RF-012)', () => {
    expect(
      buildMonthSummary([
        { amount: '1000', type: 'income' },
        { amount: 250.5, type: 'expense' },
        { amount: 500, type: 'expense', transferencia_id: 't1' },
        { amount: 500, type: 'income', transferencia_id: 't1' },
      ]),
    ).toBe(`📊 Resumo do mês\n💰 Entradas: R$${NB}1.000,00\n💸 Saídas: R$${NB}250,50\n🧮 Saldo: R$${NB}749,50`);
  });
});

describe('toTemplateParam', () => {
  it('troca quebra de linha por separador (a Meta recusa \\n em parâmetro)', () => {
    expect(toTemplateParam('a\nb\n\nc')).toBe('a · b · c');
  });

  it('remove tab e mais de quatro espaços seguidos', () => {
    expect(toTemplateParam('a\tb')).toBe('a b');
    expect(toTemplateParam('a      b')).toBe('a   b');
  });

  it('respeita o limite', () => {
    expect(toTemplateParam('x'.repeat(2000))).toHaveLength(1000);
  });
});

describe('isSummaryCommand', () => {
  it('reconhece saldo e resumo, sem diferenciar caixa', () => {
    expect(isSummaryCommand('Saldo')).toBe(true);
    expect(isSummaryCommand('  resumo do mês')).toBe(true);
    expect(isSummaryCommand('oi')).toBe(false);
  });
});
