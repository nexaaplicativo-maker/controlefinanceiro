import { describe, it, expect } from 'vitest';
import { parseTransferencia, MSG_TRANSFERENCIA_MESMO_PERFIL } from './transferencia';

describe('parseTransferencia', () => {
  it('lê "transferi valor origem destino"', () => {
    expect(parseTransferencia('transferi 1000 pj pf')).toEqual({ origem: 'pj', destino: 'pf', centavos: 100000 });
    expect(parseTransferencia('Transferi R$ 1.000,50 do pj para o mei')).toEqual({ origem: 'pj', destino: 'mei', centavos: 100050 });
    expect(parseTransferencia('transferi 200 mei pra pf')).toEqual({ origem: 'mei', destino: 'pf', centavos: 20000 });
  });

  it('"tirei" sem destino vai para o Pessoal', () => {
    expect(parseTransferencia('tirei 500 do mei')).toEqual({ origem: 'mei', destino: 'pf', centavos: 50000 });
    expect(parseTransferencia('tirei 500 da pj')).toEqual({ origem: 'pj', destino: 'pf', centavos: 50000 });
  });

  it('"tirei" com destino explícito', () => {
    expect(parseTransferencia('tirei 500 do pf para o mei')).toEqual({ origem: 'pf', destino: 'mei', centavos: 50000 });
  });

  it('recusa origem igual ao destino', () => {
    expect(parseTransferencia('transferi 1000 pj pj')).toEqual({ erro: MSG_TRANSFERENCIA_MESMO_PERFIL });
    expect(parseTransferencia('tirei 500 do pf')).toHaveProperty('erro');
  });

  it('valor ambíguo vira erro, não lançamento', () => {
    expect(parseTransferencia('transferi 1,200 pj pf')).toHaveProperty('erro');
  });

  it('frases que não são transferência seguem para o lançamento comum', () => {
    expect(parseTransferencia('transferi pj pf')).toBeNull();
    expect(parseTransferencia('tirei 50 do caixa')).toBeNull();
    expect(parseTransferencia('gastei 50 mercado')).toBeNull();
    expect(parseTransferencia('transferi 1000 para a maria')).toBeNull();
  });
});
