import { describe, it, expect } from 'vitest';
import { classeDoValorGrande } from './tamanho-valor';
import { formatMoney } from './format';

describe('classeDoValorGrande', () => {
  it('mantém 40px até cinco dígitos', () => {
    expect(classeDoValorGrande(formatMoney(0))).toBe('text-[40px]');
    expect(classeDoValorGrande(formatMoney(11954))).toBe('text-[40px]');
    expect(classeDoValorGrande(formatMoney(99999.99))).toBe('text-[40px]');
  });

  it('desce para 34px com seis dígitos ou cinco dígitos negativos', () => {
    expect(classeDoValorGrande(formatMoney(100000))).toBe('text-[34px]');
    expect(classeDoValorGrande(formatMoney(-11954))).toBe('text-[34px]');
    expect(classeDoValorGrande(formatMoney(-100000))).toBe('text-[34px]');
  });

  it('desce para 28px nos milhões', () => {
    expect(classeDoValorGrande(formatMoney(1000000))).toBe('text-[28px]');
    expect(classeDoValorGrande(formatMoney(-1000000))).toBe('text-[28px]');
  });

  it('valor oculto fica no tamanho cheio', () => {
    expect(classeDoValorGrande(formatMoney(100000, false))).toBe('text-[40px]');
  });
});
