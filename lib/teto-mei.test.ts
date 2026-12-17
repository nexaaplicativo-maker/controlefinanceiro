import { describe, it, expect } from 'vitest';
import {
  resumirTeto, textoTeto, textoAlertaTeto, isComandoTeto, AVISO_CONTADOR, nivelAlerta, validarDataAbertura,
  notasTeto, DICA_SEM_DATA, DICA_SEM_DATA_BOT, RESSALVA_PREVISAO, type TetoDetalhe,
} from './teto-mei';
import { formatMoney } from './format';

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

describe('resumirTeto: bordas e entradas inválidas', () => {
  it.each([0, -1, -110000, NaN, undefined])('teto %s não gera termômetro', (teto) => {
    expect(resumirTeto({ recebido: 1000, a_receber: 0, teto: teto as unknown as number })).toBeNull();
  });

  it('teto Infinity ou texto inválido não gera termômetro', () => {
    expect(resumirTeto({ recebido: 1, a_receber: 0, teto: Infinity })).toBeNull();
    expect(resumirTeto({ recebido: 1, a_receber: 0, teto: 'abc' as unknown as number })).toBeNull();
  });

  it('valores negativos, NaN e texto inválido viram 0', () => {
    const r = resumirTeto({ recebido: -500, a_receber: NaN, teto: 81000 });
    expect(r).toMatchObject({ total: 0, aReceber: 0, percentual: 0, falta: 81000, excesso: 0, nivel: 'ok' });
    const s = resumirTeto({ recebido: 'x' as unknown as number, a_receber: null as unknown as number, teto: 81000 });
    expect(s?.total).toBe(0);
  });

  it('a_receber sozinho conta no total e no nível', () => {
    const r = resumirTeto({ recebido: 0, a_receber: 90000, teto: 110000 });
    expect(r).toMatchObject({ total: 90000, aReceber: 90000, percentual: 81, nivel: 'atencao' });
  });

  it('a_receber sozinho pode estourar o teto', () => {
    const r = resumirTeto({ recebido: 0, a_receber: 120000, teto: 110000 });
    expect(r).toMatchObject({ nivel: 'estourou', excesso: 10000, falta: 0 });
  });

  it('faturamento zero: 0%, ok', () => {
    expect(resumirTeto({ recebido: 0, a_receber: 0, teto: 81000 })).toMatchObject({ percentual: 0, nivel: 'ok', falta: 81000 });
  });

  it('um centavo abaixo do teto ainda é atenção, 99%', () => {
    const r = resumirTeto({ recebido: 109999.99, a_receber: 0, teto: 110000 });
    expect(r).toMatchObject({ percentual: 99, nivel: 'atencao', falta: 0.01, excesso: 0 });
  });

  it('um centavo acima do teto estoura', () => {
    const r = resumirTeto({ recebido: 110000.01, a_receber: 0, teto: 110000 });
    expect(r).toMatchObject({ nivel: 'estourou', excesso: 0.01, falta: 0 });
  });

  it('soma de decimais não acumula erro de ponto flutuante', () => {
    expect(resumirTeto({ recebido: 0.1, a_receber: 0.2, teto: 81000 })?.total).toBe(0.3);
  });

  it('exatamente 80% é atenção (limite inclusivo)', () => {
    expect(resumirTeto({ recebido: 88000, a_receber: 0, teto: 110000 })).toMatchObject({ percentual: 80, nivel: 'atencao' });
  });

  it('percentual passa de 100 sem limite', () => {
    expect(resumirTeto({ recebido: 220000, a_receber: 0, teto: 110000 })?.percentual).toBe(200);
  });
});

describe('textoTeto: bordas', () => {
  it('100% exato: nível estourou e o texto diz "Chegou ao teto", sem "Faltam" nem "Passou"', () => {
    const r = resumirTeto({ recebido: 110000, a_receber: 0, teto: 110000 })!;
    expect(r.nivel).toBe('estourou');
    const t = sp(textoTeto(2027, r));
    expect(t).toContain('(100%)');
    expect(t).toContain('Chegou ao teto.');
    expect(t).not.toContain('Faltam');
    expect(t).not.toContain('Passou');
  });

  it('1 centavo acima: passa a dizer "Passou", sem "Faltam"', () => {
    const r = resumirTeto({ recebido: 110000.01, a_receber: 0, teto: 110000 })!;
    const t = sp(textoTeto(2027, r));
    expect(t).toContain('Passou R$ 0,01 do teto.');
    expect(t).not.toContain('Faltam');
  });

  it('sem a receber, não menciona "Inclui"', () => {
    const r = resumirTeto({ recebido: 1000, a_receber: 0, teto: 81000 })!;
    expect(textoTeto(2027, r)).not.toContain('Inclui');
  });

  it('usa o ano informado', () => {
    const r = resumirTeto({ recebido: 1000, a_receber: 0, teto: 81000 })!;
    expect(textoTeto(2028, r)).toContain('em 2028');
  });
});

describe('textoAlertaTeto: bordas', () => {
  it('100 (texto do PRD v1.7): chegou ao limite, comunicar e pagar a diferença; sem "Faltam"', () => {
    const t = sp(textoAlertaTeto(100, 2027, 111000, 110000));
    expect(t).not.toContain('Faltam');
    expect(t).toBe('Seu MEI chegou a R$ 111.000,00, o limite de R$ 110.000,00 de 2027. Se passar do limite, a lei pede que você comunique a saída do MEI até o fim do mês seguinte e pague a diferença sobre o que passou. Isto não é orientação tributária; fale com seu contador.');
  });

  it('80 mostra 80% e o que falta; não diz "passou"', () => {
    const t = sp(textoAlertaTeto(80, 2027, 88000, 110000));
    expect(t).toContain('chegou a 80%');
    expect(t).not.toContain('passou do teto');
  });

  it('80 com faturamento acima do teto nunca mostra falta negativa', () => {
    const t = sp(textoAlertaTeto(80, 2027, 120000, 110000));
    expect(t).toContain('Faltam R$ 0,00');
    expect(t).not.toContain('-');
  });

  it('termina com o aviso do contador', () => {
    expect(textoAlertaTeto(100, 2027, 111000, 110000).endsWith(AVISO_CONTADOR)).toBe(true);
    expect(textoAlertaTeto(80, 2027, 88000, 110000).endsWith(AVISO_CONTADOR)).toBe(true);
  });
});

describe('isComandoTeto: bordas', () => {
  it.each(['této', 'TĚTO', 'Tetó', 'teto.', '  teto  ', 'teto!!!', 'teto do MEI?', 'teto da mei', 'o teto', 'qual teto', 'qual o teto', 'qual é o meu teto', 'Qual é o meu teto do meu MEI?', 'meu teto mei'])(
    'reconhece "%s"', (t) => { expect(isComandoTeto(t)).toBe(true); });

  it.each(['tetos', 'teto pj', 'teto pf', 'paguei teto', 'meu teto de 500', 'teto mei 500', 'tetomei', 'teto do mei pj', 'qual o teto do pj', 'quero o teto', 'mei teto', 'teto, mei recebi 500'])(
    'não reconhece "%s"', (t) => { expect(isComandoTeto(t)).toBe(false); });

  it('entradas não-string não quebram', () => {
    expect(isComandoTeto(null as unknown as string)).toBe(false);
    expect(isComandoTeto(undefined as unknown as string)).toBe(false);
    expect(isComandoTeto(123 as unknown as string)).toBe(false);
  });
});

describe('textoAlertaTeto com valores ocultos', () => {
  it('não mostra reais quando o painel oculta valores', () => {
    const t = textoAlertaTeto(80, 2027, 88000, 110000, false);
    expect(t).not.toMatch(/\d{2}\.\d{3}/);
    expect(t).toContain(AVISO_CONTADOR);
  });
});

const det = (o: Partial<TetoDetalhe> = {}): TetoDetalhe => ({
  teto: 81000, teto_anual: 81000, proporcional: false, meses: null, previsao: false, tolerancia: 0.2, data_abertura: null, ...o,
});

describe('resumirTeto: nível excesso (RF-015, PRD v1.7)', () => {
  const nivel = (total: number, teto: number, tol?: unknown) =>
    resumirTeto({ recebido: total, a_receber: 0, teto }, tol as number | null)?.nivel;

  it('excesso só ACIMA de teto x 1,20, com arredondamento a centavos', () => {
    expect(nivel(110000.04, 91666.7, 0.2)).toBe('estourou');
    expect(nivel(110000.05, 91666.7, 0.2)).toBe('excesso');
    expect(nivel(97200, 81000, 0.2)).toBe('estourou');
    expect(nivel(97200.01, 81000, 0.2)).toBe('excesso');
  });

  it('tolerância ausente, zero ou inválida desliga o nível excesso', () => {
    for (const tol of [null, undefined, 0, NaN, 'abc', -0.2]) {
      expect(nivel(200000, 81000, tol)).toBe('estourou');
    }
  });

  it('tolerância como texto vinda do banco ("0.2") funciona', () => {
    expect(nivel(97200, 81000, '0.2')).toBe('estourou');
    expect(nivel(97200.01, 81000, '0.2')).toBe('excesso');
  });
});

describe('nivelAlerta', () => {
  it('converte 120, "100" e cai em 80 para lixo', () => {
    expect(nivelAlerta(120)).toBe(120);
    expect(nivelAlerta('120')).toBe(120);
    expect(nivelAlerta('100')).toBe(100);
    expect(nivelAlerta(80)).toBe(80);
    for (const v of ['lixo', null, undefined, NaN, 150, {}]) expect(nivelAlerta(v)).toBe(80);
  });
});

describe('textoAlertaTeto 120%', () => {
  it('texto exato com valor', () => {
    const t = textoAlertaTeto(120, 2027, 120000, 100000);
    expect(t).toBe(
      `Seu faturamento (${sp(formatMoney(120000))}) passou de 120% do limite de 2027. Nessa situação, a saída do MEI pode valer desde o início do ano (ou desde a abertura) e há impostos a recalcular. Procure seu contador logo. Isto não é orientação tributária.`,
    );
  });

  it('com valores ocultos não vaza o número', () => {
    const t = textoAlertaTeto(120, 2027, 120000, 100000, false);
    expect(t).not.toMatch(/120\.000/);
    expect(t).toContain('passou de 120% do limite de 2027');
  });
});

describe('validarDataAbertura', () => {
  const hoje = '2026-12-17';
  const erro = 'Informe uma data válida.';

  it('aceita data válida, inclusive hoje e 1900-01-01', () => {
    expect(validarDataAbertura('2026-08-15', hoje)).toBeNull();
    expect(validarDataAbertura(hoje, hoje)).toBeNull();
    expect(validarDataAbertura('1900-01-01', hoje)).toBeNull();
    expect(validarDataAbertura('2024-02-29', hoje)).toBeNull();
  });

  it('rejeita formato errado, data inexistente e anterior a 1900', () => {
    for (const d of ['15/08/2026', '2026-8-5', '', 'abc', '2026-02-30', '2025-02-29', '2026-13-01', '1899-12-31']) {
      expect(validarDataAbertura(d, hoje)).toBe(erro);
    }
    expect(validarDataAbertura(null as unknown as string, hoje)).toBe(erro);
  });

  it('rejeita data futura', () => {
    expect(validarDataAbertura('2026-12-18', hoje)).toBe('A data de abertura não pode ser no futuro.');
  });
});

describe('notasTeto', () => {
  it('sem detalhe, nada', () => {
    expect(notasTeto(null, 2026)).toEqual([]);
    expect(notasTeto(undefined, 2026)).toEqual([]);
  });

  it('proporcional mostra o mês/ano de abertura', () => {
    const n = notasTeto(det({ proporcional: true, meses: 5, teto: 33750, data_abertura: '2026-08-15' }), 2026);
    expect(n).toEqual(['Teto proporcional: MEI aberto em 08/2026.']);
  });

  it('sem data de abertura mostra a dica', () => {
    expect(notasTeto(det(), 2026)).toEqual([DICA_SEM_DATA]);
  });

  it('previsão com teto mostra a ressalva; com teto null não', () => {
    expect(notasTeto(det({ previsao: true, data_abertura: '2020-01-01' }), 2027)).toEqual([RESSALVA_PREVISAO]);
    expect(notasTeto(det({ previsao: true, teto: null, data_abertura: '2020-01-01' }), 2027)).toEqual([]);
  });

  it('data posterior ao ano só mostra o aviso de conferir', () => {
    const n = notasTeto(det({ previsao: true, data_abertura: '2028-03-01' }), 2027);
    expect(n).toEqual(['A data de abertura informada é depois de 2027; confira a data.']);
  });
});

describe('revisão: limite de 120% igual ao do banco (numeric, sem arredondar o limite)', () => {
  it('teto 82.500,03 (abertura em abril/2027): limite exato 99.000,036', () => {
    expect(resumirTeto({ recebido: 99000.03, a_receber: 0, teto: 82500.03 }, 0.2)?.nivel).toBe('estourou');
    expect(resumirTeto({ recebido: 99000.04, a_receber: 0, teto: 82500.03 }, 0.2)?.nivel).toBe('excesso');
  });
});

describe('revisão: dica do bot aponta para o painel', () => {
  it('sem data, no bot, usa DICA_SEM_DATA_BOT', () => {
    const n = notasTeto(det({ data_abertura: null }), 2027, 'bot');
    expect(n).toContain(DICA_SEM_DATA_BOT);
    expect(n).not.toContain(DICA_SEM_DATA);
    expect(DICA_SEM_DATA_BOT).toContain('no painel');
  });
});
