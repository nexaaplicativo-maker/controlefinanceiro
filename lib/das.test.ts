import { describe, it, expect } from 'vitest';
import {
  competenciaPadrao,
  vencimentoDas,
  rotuloCompetencia,
  avisoDas,
  statusJanelaPerdao,
  parseComandoDas,
  competenciasRecentes,
  msgDasSugestao,
  msgDasRegistrado,
  msgDasJaPago,
} from './das';

const JANELA = ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01'];

describe('competência e vencimento', () => {
  it('a competência padrão é o mês anterior, inclusive na virada do ano', () => {
    expect(competenciaPadrao('2026-12-16')).toBe('2026-11-01');
    expect(competenciaPadrao('2027-01-05')).toBe('2026-12-01');
  });

  it('vence no dia 20 do mês seguinte, ou no próximo dia útil', () => {
    // 20/12/2026 é domingo.
    expect(vencimentoDas('2026-11-01')).toBe('2026-12-21');
    expect(vencimentoDas('2026-12-01')).toBe('2027-01-20');
    // 20/02/2027 é sábado.
    expect(vencimentoDas('2027-01-01')).toBe('2027-02-22');
  });

  it('feriado bancário empurra o vencimento (20/11 Consciência Negra)', () => {
    expect(vencimentoDas('2026-10-01')).toBe('2026-11-20');
    expect(vencimentoDas('2026-10-01', ['2026-11-20'])).toBe('2026-11-23');
  });

  it('dia 20 em dia útil sem feriado não muda; feriado em dia útil empurra 1 dia', () => {
    expect(vencimentoDas('2027-03-01')).toBe('2027-04-20'); // terça
    expect(vencimentoDas('2027-03-01', ['2027-04-20'])).toBe('2027-04-21');
  });

  it('feriado colado em fim de semana: sábado 20/02/2027 + feriado na segunda 22', () => {
    expect(vencimentoDas('2027-01-01', ['2027-02-22'])).toBe('2027-02-23');
  });

  it('dia 20 no sábado/domingo com feriado na sequência', () => {
    // 20/11/2027 é sábado (Consciência Negra); competência out/27.
    expect(vencimentoDas('2027-10-01', ['2027-11-20'])).toBe('2027-11-22');
    expect(vencimentoDas('2027-10-01', ['2027-11-20', '2027-11-22'])).toBe('2027-11-23');
    // 20/06/2027 é domingo; feriado na segunda 21 → terça 22.
    expect(vencimentoDas('2027-05-01', ['2027-06-21'])).toBe('2027-06-22');
  });

  it('virada de ano: nov/2027 vence 20/12/2027 (segunda); dez/2027 vence em jan/2028', () => {
    expect(vencimentoDas('2027-11-01')).toBe('2027-12-20');
    expect(vencimentoDas('2027-12-01')).toBe('2028-01-20');
  });

  it('Carnaval 2028 (28 e 29/02) não afeta jan/28: dia 20/02/2028 é domingo → segunda 21/02', () => {
    const carnaval = ['2028-02-28', '2028-02-29'];
    expect(vencimentoDas('2028-01-01')).toBe('2028-02-21');
    expect(vencimentoDas('2028-01-01', carnaval)).toBe('2028-02-21');
  });

  it('feriados fora do dia 20 e em outros anos são ignorados', () => {
    expect(vencimentoDas('2027-03-01', ['2027-04-19', '2027-04-21', '2026-04-20'])).toBe('2027-04-20');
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
    expect(avisoDas('2026-12-15', [])).toEqual({ competencia: '2026-11-01', vencimento: '2026-12-21', atrasado: false });
    // O dia 20 caiu no domingo: no dia 21 ainda não está atrasado.
    expect(avisoDas('2026-12-21', [])?.atrasado).toBe(false);
    expect(avisoDas('2026-12-22', [])?.atrasado).toBe(true);
  });

  it('com feriado no dia seguinte ao 20, o vencimento e o atraso acompanham', () => {
    // 20/02/2027 sábado + feriado segunda 22 → vence 23/02.
    expect(avisoDas('2027-02-16', [], ['2027-02-22'])).toEqual({ competencia: '2027-01-01', vencimento: '2027-02-23', atrasado: false });
    expect(avisoDas('2027-02-23', [], ['2027-02-22'])?.atrasado).toBe(false);
    expect(avisoDas('2027-02-24', [], ['2027-02-22'])?.atrasado).toBe(true);
    // sem o feriado, 23/02 já é atraso.
    expect(avisoDas('2027-02-23', [])?.atrasado).toBe(true);
  });

  it('não avisa quando a competência está paga', () => {
    expect(avisoDas('2026-12-18', ['2026-11-01'])).toBeNull();
  });
});

describe('statusJanelaPerdao', () => {
  it('classifica os seis meses de jan/27 a jun/27 (Portaria RFB/PGFN 740/2026)', () => {
    const s = statusJanelaPerdao('2027-03-25', ['2027-01-01']);
    expect(s.map((m) => m.rotulo)).toEqual(['jan/27', 'fev/27', 'mar/27', 'abr/27', 'mai/27', 'jun/27']);
    expect(s.map((m) => m.situacao)).toEqual(['pago', 'pendente', 'a_vencer', 'a_vencer', 'a_vencer', 'a_vencer']);
  });

  it('nov/26 e dez/26 não fazem parte da janela', () => {
    expect(statusJanelaPerdao('2026-12-18', []).map((m) => m.competencia)).not.toContain('2026-11-01');
  });

  it('no próprio dia do vencimento (útil) ainda não está pendente', () => {
    // jan/27 vence em 22/02/2027 (20 é sábado).
    expect(statusJanelaPerdao('2027-02-22', [])[0].situacao).toBe('a_vencer');
    expect(statusJanelaPerdao('2027-02-23', [])[0].situacao).toBe('pendente');
    // jun/27 vence em 20/07/2027.
    expect(statusJanelaPerdao('2027-07-20', [])[5].situacao).toBe('a_vencer');
  });

  it('a janela são exatamente as competências jan a jun/2027', () => {
    expect(statusJanelaPerdao('2027-01-01', []).map((m) => m.competencia)).toEqual([
      '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01',
    ]);
    expect(statusJanelaPerdao('2027-01-01', []).every((m) => m.situacao === 'a_vencer')).toBe(true);
  });

  it('feriado adia o limite de pendente', () => {
    // fev/27 vence 22/03 (20 é sábado); com feriado em 22/03, vence 23/03.
    expect(statusJanelaPerdao('2027-03-23', [], ['2027-03-22'])[1].situacao).toBe('a_vencer');
    expect(statusJanelaPerdao('2027-03-24', [], ['2027-03-22'])[1].situacao).toBe('pendente');
    expect(statusJanelaPerdao('2027-03-23', [])[1].situacao).toBe('pendente');
  });

  it('competência paga fica "pago" mesmo depois do vencimento', () => {
    expect(statusJanelaPerdao('2027-12-01', JANELA)[0].situacao).toBe('pago');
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

describe('competenciasRecentes', () => {
  it('lista da que vence agora para trás, atravessando o ano', () => {
    expect(competenciasRecentes('2027-01-10', 3)).toEqual(['2026-12-01', '2026-11-01', '2026-10-01']);
  });
});

describe('mensagens do DAS no WhatsApp', () => {
  it('sugestão pede a confirmação com o valor', () => {
    expect(msgDasSugestao('2026-11-01', 'R$ 93,05', false)).toBe('O DAS de nov/26 deve ser R$ 93,05. Para registrar, mande: paguei das 93,05');
  });
  it('"não sei" avisa para conferir', () => {
    expect(msgDasSugestao('2026-11-01', 'R$ 93,05', true)).toContain('Confira no app MEI');
  });
  it('sem sugestão, pede o valor', () => {
    expect(msgDasSugestao('2026-11-01', null, false)).toBe('Qual foi o valor do DAS de nov/26? Mande assim: paguei das 86,05');
  });
  it('registrado e já pago', () => {
    expect(msgDasRegistrado('2026-11-01', 'R$ 93,05')).toContain('DAS de nov/26 (R$ 93,05) lançado no MEI');
    expect(msgDasJaPago('2026-12-01')).toBe('O DAS de dez/26 já está marcado como pago.');
  });
});
