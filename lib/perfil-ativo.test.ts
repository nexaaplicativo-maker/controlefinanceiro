import { describe, it, expect } from 'vitest';
import {
  resolverPerfilAtivo,
  filtrarPorPerfil,
  tiposQueFaltam,
  modoDoPerfil,
  recursosDoModo,
  modalPermitido,
  rotuloPerfil,
  rotuloTipo,
  resumir,
  resumoPorPerfil,
  lancamentosParaSomar,
  nomePerfilValido,
  ordenarPerfis,
  TODOS,
  type PerfilPainel,
} from './perfil-ativo';

const pf: PerfilPainel = { id: 'pf1', tipo: 'pf', is_padrao: true };
const mei: PerfilPainel = { id: 'mei1', tipo: 'mei', is_padrao: false, nome: 'Salão da Ana' };
const pj: PerfilPainel = { id: 'pj1', tipo: 'pj', is_padrao: false };

describe('resolverPerfilAtivo (RF-020, RF-021)', () => {
  it('só PF: entra direto, sem tela', () => {
    expect(resolverPerfilAtivo([pf], null)).toEqual({ ativo: 'pf1', escolher: false });
  });
  it('2+ perfis sem escolha salva: mostra a tela', () => {
    expect(resolverPerfilAtivo([pf, mei], null)).toEqual({ ativo: null, escolher: true });
  });
  it('2+ perfis com escolha salva: entra nela', () => {
    expect(resolverPerfilAtivo([pf, mei], 'mei1')).toEqual({ ativo: 'mei1', escolher: false });
  });
  it('"Tudo junto" salvo', () => {
    expect(resolverPerfilAtivo([pf, mei], TODOS)).toEqual({ ativo: TODOS, escolher: false });
  });
  it('perfil salvo que não é do usuário: mostra a tela', () => {
    expect(resolverPerfilAtivo([pf, mei], 'de-outra-pessoa')).toEqual({ ativo: null, escolher: true });
  });
  it('sem perfis (conta antiga): não trava', () => {
    expect(resolverPerfilAtivo([], 'x')).toEqual({ ativo: null, escolher: false });
  });
});

describe('filtrarPorPerfil', () => {
  const txs = [
    { id: 'a', perfil_id: 'pf1' },
    { id: 'b', perfil_id: 'mei1' },
    { id: 'c', perfil_id: null },
  ];
  it('filtra pelo perfil ativo; sem perfil_id conta no PF', () => {
    expect(filtrarPorPerfil(txs, 'pf1', 'pf1').map((t) => t.id)).toEqual(['a', 'c']);
    expect(filtrarPorPerfil(txs, 'mei1', 'pf1').map((t) => t.id)).toEqual(['b']);
  });
  it('"Tudo junto" e null não filtram', () => {
    expect(filtrarPorPerfil(txs, TODOS)).toHaveLength(3);
    expect(filtrarPorPerfil(txs, null)).toHaveLength(3);
  });
});

describe('tiposQueFaltam (RF-023)', () => {
  it('só PF → MEI e PJ', () => expect(tiposQueFaltam([pf])).toEqual(['mei', 'pj']));
  it('PF + MEI → só PJ', () => expect(tiposQueFaltam([pf, mei])).toEqual(['pj']));
  it('os 3 → nenhum', () => expect(tiposQueFaltam([pf, mei, pj])).toEqual([]));
});

describe('modo e recursos (RF-022, RF-024)', () => {
  it('modo de cada escolha', () => {
    expect(modoDoPerfil('pf1', [pf, mei])).toBe('pessoal');
    expect(modoDoPerfil('mei1', [pf, mei])).toBe('empresa');
    expect(modoDoPerfil(TODOS, [pf, mei])).toBe('todos');
    expect(modoDoPerfil(null, [pf])).toBe('pessoal');
  });
  it('Pessoal tem tudo; empresa sem jornada/metas/cartões; todos sem lançar', () => {
    expect(Object.values(recursosDoModo('pessoal')).filter(Boolean).length).toBeGreaterThan(5);
    expect(recursosDoModo('pessoal')).toMatchObject({ lancar: true, jornada: true, cartoes: true, resumoEmpresa: false });
    expect(recursosDoModo('empresa')).toMatchObject({ lancar: true, jornada: false, cartoes: false, relatorios: true, resumoEmpresa: true });
    expect(recursosDoModo('todos')).toMatchObject({ lancar: false, jornada: false, relatorios: true, resumoConsolidado: true });
  });
  it('modais do BottomNav', () => {
    expect(modalPermitido('cartoes', 'empresa')).toBe(false);
    expect(modalPermitido('relatorios', 'empresa')).toBe(true);
    expect(modalPermitido('manual', 'empresa')).toBe(true);
    expect(modalPermitido('manual', 'todos')).toBe(false);
    expect(modalPermitido('cartoes', 'pessoal')).toBe(true);
  });
});

describe('rótulos', () => {
  it('decididos pelo dono', () => {
    expect(rotuloTipo('pf')).toBe('Pessoal (CPF)');
    expect(rotuloTipo('pj')).toBe('Empresa (PJ)');
    expect(rotuloPerfil(pf)).toBe('Pessoal');
    expect(rotuloPerfil(mei)).toBe('Salão da Ana');
    expect(rotuloPerfil(pj)).toBe('Empresa (PJ)');
  });
  it('ordem PF, MEI, PJ', () => {
    expect(ordenarPerfis([pj, pf, mei]).map((p) => p.tipo)).toEqual(['pf', 'mei', 'pj']);
  });
});

describe('resumos', () => {
  const txs = [
    { perfil_id: 'pf1', amount: 3000, type: 'income' },
    { perfil_id: 'pf1', amount: 1000.1, type: 'expense' },
    { perfil_id: 'mei1', amount: '800', type: 'income' },
    { perfil_id: 'mei1', amount: 200, type: 'expense' },
  ];
  it('resumir', () => {
    expect(resumir(txs)).toEqual({ entradas: 3800, saidas: 1200.1, transferencias: 0, resultado: 2599.9 });
  });
  it('transferência PJ→PF: fora de entradas/saídas, muda o saldo de cada perfil e não muda o total (RF-012)', () => {
    const comTransf = [
      ...txs,
      { perfil_id: 'mei1', amount: 1000, type: 'expense', transferencia_id: 't1' },
      { perfil_id: 'pf1', amount: 1000, type: 'income', transferencia_id: 't1' },
    ];
    const r = resumoPorPerfil(comTransf, [mei, pf]);
    const pfR = r.porPerfil.find((p) => p.perfil.id === 'pf1')!;
    const meiR = r.porPerfil.find((p) => p.perfil.id === 'mei1')!;
    expect([pfR.entradas, pfR.transferencias, pfR.resultado]).toEqual([3000, 1000, 2999.9]);
    expect([meiR.saidas, meiR.transferencias, meiR.resultado]).toEqual([200, -1000, -400]);
    expect(r.total).toEqual({ entradas: 3800, saidas: 1200.1, transferencias: 0, resultado: 2599.9 });
  });
  it('resumoPorPerfil soma cada um e o total', () => {
    const r = resumoPorPerfil(txs, [mei, pf]);
    expect(r.porPerfil.map((p) => [p.perfil.id, p.resultado])).toEqual([['pf1', 1999.9], ['mei1', 600]]);
    expect(r.total.resultado).toBe(2599.9);
  });
});

describe('nomePerfilValido', () => {
  it('vazio é permitido (usa o rótulo do tipo)', () => expect(nomePerfilValido('  ')).toBeNull());
  it('normaliza espaços', () => expect(nomePerfilValido(' Salão  da Ana ')).toBe('Salão da Ana'));
  it('recusa mais de 60', () => expect(nomePerfilValido('x'.repeat(61))).toBe(false));
});

describe('lancamentosParaSomar', () => {
  const txs = [
    { id: 'a', transferencia_id: null },
    { id: 'b', transferencia_id: 't1' },
    { id: 'c' },
  ];
  it('no Pessoal, a transferência conta (pró-labore é renda)', () => {
    expect(lancamentosParaSomar(txs, 'pessoal').map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });
  it('na empresa e no "Tudo junto", as pernas ficam fora', () => {
    expect(lancamentosParaSomar(txs, 'empresa').map((t) => t.id)).toEqual(['a', 'c']);
    expect(lancamentosParaSomar(txs, 'todos').map((t) => t.id)).toEqual(['a', 'c']);
  });
});
