import { describe, expect, it } from 'vitest';
import { CABECALHO_CSV, escaparCsv, montarCsvLancamentos } from './export-csv';

const perfis = [
  { id: 'p1', tipo: 'pf' as const, nome: null },
  { id: 'p2', tipo: 'mei' as const, nome: 'Loja da Ana' },
  { id: 'p3', tipo: 'pj' as const, nome: null },
];

describe('CSV de lançamentos com perfil', () => {
  it('cabeçalho termina com a coluna Perfil', () => {
    expect(CABECALHO_CSV.at(-1)).toBe('Perfil');
    expect(montarCsvLancamentos([], perfis)).toBe(CABECALHO_CSV.join(';'));
  });

  it('nomeia o perfil de cada lançamento', () => {
    const csv = montarCsvLancamentos(
      [
        { date: '2026-12-01', title: 'Mercado', category: 'Variáveis', type: 'expense', amount: 10.5, perfil_id: 'p1' },
        { date: '2026-12-02', title: 'Venda', category: 'Vendas', type: 'income', amount: 200, perfil_id: 'p2' },
        { date: '2026-12-03', title: 'DAS', category: 'Impostos e DAS', type: 'expense', amount: 75.9, is_paid: false, perfil_id: 'p3' },
      ],
      perfis,
    ).split('\r\n');
    expect(csv[1]).toBe('2026-12-01;Mercado;Variáveis;Despesa;10,5;Sim;;Pessoal');
    expect(csv[2]).toBe('2026-12-02;Venda;Vendas;Receita;200;Sim;;Loja da Ana');
    expect(csv[3]).toBe('2026-12-03;DAS;Impostos e DAS;Despesa;75,9;Não;;Empresa (PJ)');
  });

  it('perfil desconhecido ou ausente sai em branco', () => {
    const csv = montarCsvLancamentos([{ title: 'x', amount: 1, perfil_id: 'nao-existe' }, { title: 'y', amount: 1 }], []);
    const [, a, b] = csv.split('\r\n');
    expect(a.endsWith(';')).toBe(true);
    expect(b.endsWith(';')).toBe(true);
  });

  it('neutraliza fórmulas no início do campo', () => {
    expect(escaparCsv('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(escaparCsv('+55 11')).toBe("'+55 11");
    expect(escaparCsv('-desconto')).toBe("'-desconto");
    expect(escaparCsv('@soma')).toBe("'@soma");
    expect(escaparCsv('10,5')).toBe('10,5');
  });

  it('escapa ; aspas e quebras de linha, inclusive no nome do perfil', () => {
    expect(escaparCsv('a;b')).toBe('"a;b"');
    expect(escaparCsv('diz "oi"')).toBe('"diz ""oi"""');
    const csv = montarCsvLancamentos([{ title: 't', amount: 1, perfil_id: 'p' }], [{ id: 'p', tipo: 'mei', nome: 'Bar; "do Zé"' }]);
    expect(csv.split('\r\n')[1].endsWith(';"Bar; ""do Zé"""')).toBe(true);
  });
});
