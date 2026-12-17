import { describe, it, expect } from 'vitest';
import { valorVigente, valorDasSugerido, feriadosBancarios, type LinhaConfig } from './config-oficial';

const LINHAS: LinhaConfig[] = [
  { chave: 'teto_mei', valor: 110000, vigencia_inicio: '2027-01-01', vigencia_fim: '2027-12-31' },
  { chave: 'teto_mei', valor: '140000', vigencia_inicio: '2028-01-01', vigencia_fim: null },
  { chave: 'salario_minimo', valor: 1741, vigencia_inicio: '2027-01-01', vigencia_fim: null, previsao: true },
  { chave: 'das_inss_pct', valor: 0.05, vigencia_inicio: '2020-01-01', vigencia_fim: null },
  { chave: 'das_icms', valor: 1, vigencia_inicio: '2020-01-01', vigencia_fim: null },
  { chave: 'das_iss', valor: 5, vigencia_inicio: '2020-01-01', vigencia_fim: null },
];

describe('valorVigente', () => {
  it('troca de teto na virada do ano (RF-013)', () => {
    expect(valorVigente(LINHAS, 'teto_mei', '2027-12-31')).toEqual({ valor: 110000, previsao: false });
    expect(valorVigente(LINHAS, 'teto_mei', '2028-01-01')).toEqual({ valor: 140000, previsao: false });
  });

  it('marca valores de previsão', () => {
    expect(valorVigente(LINHAS, 'salario_minimo', '2027-03-01')).toEqual({ valor: 1741, previsao: true });
  });

  it('devolve null sem linha válida na data ou para chave desconhecida', () => {
    expect(valorVigente(LINHAS, 'teto_mei', '2026-12-31')).toBeNull();
    expect(valorVigente(LINHAS, 'inexistente', '2027-06-01')).toBeNull();
  });

  it('com duas linhas abertas, vence a de início mais recente', () => {
    const l: LinhaConfig[] = [
      { chave: 'x', valor: 1, vigencia_inicio: '2026-01-01', vigencia_fim: null },
      { chave: 'x', valor: 2, vigencia_inicio: '2027-01-01', vigencia_fim: null },
    ];
    expect(valorVigente(l, 'x', '2027-05-01')?.valor).toBe(2);
    expect(valorVigente(l, 'x', '2026-05-01')?.valor).toBe(1);
  });

  it('ignora valor que não é número', () => {
    expect(valorVigente([{ chave: 'x', valor: 'abc', vigencia_inicio: '2020-01-01', vigencia_fim: null }], 'x', '2027-01-01')).toBeNull();
  });
});

describe('valorDasSugerido', () => {
  it('soma INSS + ICMS + ISS conforme a atividade', () => {
    expect(valorDasSugerido('comercio', '2027-01-01', LINHAS)).toEqual({ valor: 88.05, conferir: false, previsao: true });
    expect(valorDasSugerido('servico', '2027-01-01', LINHAS)?.valor).toBe(92.05);
    expect(valorDasSugerido('ambos', '2027-01-01', LINHAS)?.valor).toBe(93.05);
  });

  it('"não sei" e atividade vazia sugerem o de ambos e pedem conferência', () => {
    expect(valorDasSugerido('nao_sei', '2027-01-01', LINHAS)).toEqual({ valor: 93.05, conferir: true, previsao: true });
    expect(valorDasSugerido(null, '2027-01-01', LINHAS)?.conferir).toBe(true);
  });

  it('sem salário mínimo vigente na competência, não sugere', () => {
    expect(valorDasSugerido('servico', '2026-12-01', LINHAS)).toBeNull();
  });
});

describe('feriadosBancarios', () => {
  it('devolve só as datas da chave feriado_bancario', () => {
    const l: LinhaConfig[] = [
      ...LINHAS,
      { chave: 'feriado_bancario', valor: 1, vigencia_inicio: '2027-11-20', vigencia_fim: '2027-11-20' },
      { chave: 'feriado_bancario', valor: 1, vigencia_inicio: '2027-12-25', vigencia_fim: '2027-12-25' },
    ];
    expect(feriadosBancarios(l)).toEqual(['2027-11-20', '2027-12-25']);
  });

  it('lista vazia ou sem a chave devolve []', () => {
    expect(feriadosBancarios([])).toEqual([]);
    expect(feriadosBancarios(LINHAS)).toEqual([]);
  });
});
