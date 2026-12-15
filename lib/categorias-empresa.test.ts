import { describe, expect, it } from 'vitest';
import {
  categoriaPadrao,
  categoriasFixas,
  opcoesDeCategoria,
  rotuloCategoria,
} from './categorias-empresa';

const custom = [
  { name: 'Pets', type: 'expense' },
  { name: 'Freela', type: 'income' },
];

describe('categorias de empresa (RF-026)', () => {
  it('empresa mostra só categorias de empresa, sem as customizadas do Pessoal', () => {
    const saida = opcoesDeCategoria('expense', true, custom);
    expect(saida).toContain('Impostos e DAS');
    expect(saida).toContain('Outras despesas');
    expect(saida).not.toContain('Variáveis');
    expect(saida).not.toContain('Pets');
    expect(opcoesDeCategoria('income', true, custom)).toEqual(['Vendas', 'Serviços prestados', 'Outras entradas']);
  });

  it('Pessoal mostra as atuais mais as customizadas do mesmo tipo', () => {
    const saida = opcoesDeCategoria('expense', false, custom);
    expect(saida).toEqual(['Variáveis', 'Contas Fixas', 'Cartões', 'Investimentos', 'Pets']);
    expect(opcoesDeCategoria('income', false, custom)).toEqual(['Salário', 'Investimentos', 'Outros', 'Freela']);
  });

  it('Pessoal não mostra categorias de empresa', () => {
    expect(opcoesDeCategoria('expense', false)).not.toContain('Impostos e DAS');
  });

  it('categoria gravada fora da lista continua aparecendo na edição', () => {
    expect(opcoesDeCategoria('expense', true, [], 'Variáveis')).toContain('Variáveis');
    expect(opcoesDeCategoria('expense', false, [], 'Marketing')).toContain('Marketing');
    const semDuplicar = opcoesDeCategoria('expense', true, [], 'Marketing');
    expect(semDuplicar.filter((c) => c === 'Marketing')).toHaveLength(1);
  });

  it('customizada com nome igual a uma fixa não duplica', () => {
    const lista = opcoesDeCategoria('expense', false, [{ name: 'Variáveis', type: 'expense' }]);
    expect(lista.filter((c) => c === 'Variáveis')).toHaveLength(1);
  });

  it('padrão de cada modo pertence à lista do modo', () => {
    for (const empresa of [true, false]) {
      for (const tipo of ['expense', 'income'] as const) {
        expect(categoriasFixas(tipo, empresa)).toContain(categoriaPadrao(tipo, empresa));
      }
    }
    expect(categoriaPadrao('expense', true)).toBe('Outras despesas');
    expect(categoriaPadrao('income', false)).toBe('Salário');
  });

  it('rótulo de exibição', () => {
    expect(rotuloCategoria('Cartões')).toBe('Cartões de Crédito');
    expect(rotuloCategoria('Vendas')).toBe('Vendas');
  });
});
