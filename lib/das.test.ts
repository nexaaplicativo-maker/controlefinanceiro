import { describe, it, expect } from 'vitest';
import {
  competenciaPadrao,
  vencimentoDas,
  rotuloCompetencia,
  avisoDas,
  statusJanelaPerdao,
  parseComandoDas,
} from './das';

describe('competência e vencimento', () => {
  it('a competência padrão é o mês anterior, inclusive na virada do ano', () => {
    expect(competenciaPadrao('2026-12-16')).toBe('2026-11-01');
    expect(competenciaPadrao('2027-01-05')).toBe('2026-12-01');
  });

  it('vence no dia 20 do mês seguinte', () => {
    expect(vencimentoDas('2026-11-01')).toBe('2026-12-20');
    expect(vencimentoDas('2026-12-01')).toBe('2027-01-20');
  });

  it('rótulo curto', () => {
    expect(rotuloCompetencia('2026-11-01')).toBe('nov/26');
    expect(rotuloCompetencia('2027-04-01')).toBe('abr/27');
  });
});

describe('avisoDas', () => {
  it('não avisa antes do dia 15', () => {
    expect(avisoDas('2026-12-14', [])).toBeNull();
  });

  it('avisa do dia 15 em diante se a competência não está paga', () => {
    expect(avisoDas('2026-12-15', [])).toEqual({ competencia: '2026-11-01', vencimento: '2026-12-20', atrasado: false });
    expect(avisoDas('2026-12-21', [])?.atrasado).toBe(true);
  });

  it('não avisa quando a competência está paga', () => {
    expect(avisoDas('2026-12-18', ['2026-11-01'])).toBeNull();
  });
});

describe('statusJanelaPerdao', () => {
  it('classifica os seis meses de nov/26 a abr/27', () => {
    const s = statusJanelaPerdao('2027-01-25', ['2026-11-01']);
    expect(s.map((m) => m.rotulo)).toEqual(['nov/26', 'dez/26', 'jan/27', 'fev/27', 'mar/27', 'abr/27']);
    expect(s.map((m) => m.situacao)).toEqual(['pago', 'pendente', 'a_vencer', 'a_vencer', 'a_vencer', 'a_vencer']);
  });

  it('no próprio dia do vencimento ainda não está pendente', () => {
    expect(statusJanelaPerdao('2026-12-20', [])[0].situacao).toBe('a_vencer');
  });
});

describe('parseComandoDas', () => {
  it('aceita as formas do comando', () => {
    expect(parseComandoDas('paguei das')).toEqual({ centavos: null });
    expect(parseComandoDas('Mei paguei o DAS')).toEqual({ centavos: null });
    expect(parseComandoDas('paguei das 86,05')).toEqual({ centavos: 8605 });
    expect(parseComandoDas('paguei das R$ 93,05')).toEqual({ centavos: 9305 });
  });

  it('frases parecidas continuam sendo lançamento comum', () => {
    expect(parseComandoDas('paguei 50 das compras')).toBeNull();
    expect(parseComandoDas('paguei das compras')).toBeNull();
    expect(parseComandoDas('pj paguei das')).toBeNull();
  });
});
