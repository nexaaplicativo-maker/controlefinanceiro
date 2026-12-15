import { describe, it, expect } from 'vitest';
import { resolvePerfil, type PerfilLike } from './perfis';
import { fimDoTrial, TRIAL_DIAS } from './planos';

const pf: PerfilLike = { id: 'pf1', tipo: 'pf', is_padrao: true };
const mei: PerfilLike = { id: 'mei1', tipo: 'mei', is_padrao: false };

describe('resolvePerfil', () => {
  it('sem prefixo usa o padrão', () => {
    expect(resolvePerfil(null, [mei, pf])).toEqual({ ok: true, perfil: pf });
  });
  it('padrão pode ser o MEI', () => {
    const meiPadrao = { ...mei, is_padrao: true };
    expect(resolvePerfil(null, [{ ...pf, is_padrao: false }, meiPadrao])).toEqual({ ok: true, perfil: meiPadrao });
  });
  it('prefixo existente', () => {
    expect(resolvePerfil('mei', [pf, mei])).toEqual({ ok: true, perfil: mei });
  });
  it('prefixo de perfil que não existe → faltando', () => {
    expect(resolvePerfil('pj', [pf, mei])).toEqual({ ok: false, faltando: 'pj' });
  });
  it('sem perfil nenhum → faltando PF', () => {
    expect(resolvePerfil(null, [])).toEqual({ ok: false, faltando: 'pf' });
  });
});

describe('fimDoTrial (RF-003)', () => {
  it('14/12/2026 + 7 = 21/12/2026', () => {
    expect(TRIAL_DIAS).toBe(7);
    expect(fimDoTrial('2026-12-14')).toBe('2026-12-21');
  });
  it('vira o ano', () => {
    expect(fimDoTrial('2026-12-28')).toBe('2027-01-04');
  });
});
