import { describe, it, expect } from 'vitest';
import { resumirTeto, textoTeto, textoAlertaTeto, isComandoTeto, AVISO_CONTADOR } from './teto-mei';

const sp = (s: string) => s.replace(/ /g, ' ');

describe('resumirTeto', () => {
  it('RF-014: R$ 55.000 de R$ 110.000 dá 50%', () => {
    const r = resumirTeto({ recebido: 55000, a_receber: 0, teto: 110000 });
    expect(r).toMatchObject({ total: 55000, percentual: 50, falta: 55000, excesso: 0, nivel: 'ok' });
  });

  it('conta o que ainda não foi recebido (decisão do dono)', () => {
    const r = resumirTeto({ recebido: 80000, a_receber: 8000, teto: 110000 });
    expect(r).toMatchObject({ total: 88000, aReceber: 8000, percentual: 80, nivel: 'atencao' });
  });

  it('RF-015: 87.000 + 1.000 cruza exatamente 80%', () => {
    expect(resumirTeto({ recebido: 87000, a_receber: 0, teto: 110000 })?.nivel).toBe('ok');
    expect(resumirTeto({ recebido: 88000, a_receber: 0, teto: 110000 })?.nivel).toBe('atencao');
  });

  it('no teto e acima dele, estourou', () => {
    expect(resumirTeto({ recebido: 110000, a_receber: 0, teto: 110000 })?.nivel).toBe('estourou');
    const r = resumirTeto({ recebido: 115000, a_receber: 0, teto: 110000 });
    expect(r).toMatchObject({ percentual: 104, falta: 0, excesso: 5000, nivel: 'estourou' });
  });

  it('sem teto ou sem dados, não há termômetro', () => {
    expect(resumirTeto({ recebido: 1000, a_receber: 0, teto: null })).toBeNull();
    expect(resumirTeto(null)).toBeNull();
  });

  it('valores vindos do banco como texto são aceitos', () => {
    const r = resumirTeto({ recebido: '1000.5' as unknown as number, a_receber: '0' as unknown as number, teto: '81000' as unknown as number });
    expect(r?.total).toBe(1000.5);
  });

  it('não arredonda 79,99% para 80%', () => {
    expect(resumirTeto({ recebido: 87989, a_receber: 0, teto: 110000 })?.percentual).toBe(79);
  });
});

describe('textos', () => {
  it('frase do RF-014', () => {
    const r = resumirTeto({ recebido: 55000, a_receber: 0, teto: 110000 })!;
    expect(sp(textoTeto(2027, r))).toBe('Você faturou R$ 55.000,00 de R$ 110.000,00 em 2027 (50%). Faltam R$ 55.000,00.');
  });

  it('mostra o a receber e o excesso', () => {
    const r = resumirTeto({ recebido: 110000, a_receber: 2000, teto: 110000 })!;
    const t = sp(textoTeto(2027, r));
    expect(t).toContain('Passou R$ 2.000,00 do teto.');
    expect(t).toContain('Inclui R$ 2.000,00 ainda a receber.');
  });

  it('alertas sempre levam o aviso do contador', () => {
    expect(textoAlertaTeto(80, 2027, 88000, 110000)).toContain(AVISO_CONTADOR);
    expect(textoAlertaTeto(100, 2027, 111000, 110000)).toContain(AVISO_CONTADOR);
    expect(sp(textoAlertaTeto(80, 2027, 88000, 110000))).toContain('Faltam R$ 22.000,00');
  });
});

describe('isComandoTeto', () => {
  it.each(['teto', 'Teto?', 'meu teto', 'teto do mei', 'Qual o meu teto?', 'TETO MEI'])('reconhece "%s"', (t) => {
    expect(isComandoTeto(t)).toBe(true);
  });
  it.each(['gastei 45 teto', 'mei recebi 500', 'teto 500', ''])('ignora "%s"', (t) => {
    expect(isComandoTeto(t)).toBe(false);
  });
});
