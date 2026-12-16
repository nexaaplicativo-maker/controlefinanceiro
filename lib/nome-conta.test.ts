import { describe, it, expect } from 'vitest';
import { nomeDaConta, erroDoNome } from './nome-conta';

describe('nomeDaConta', () => {
  it('lê o full_name gravado pelo WhatsApp, pelo cadastro ou pelos Ajustes', () => {
    expect(nomeDaConta({ full_name: 'Higor Souza' })).toBe('Higor Souza');
  });

  it('usa o name do Google quando não há full_name', () => {
    expect(nomeDaConta({ name: 'Ana Luísa' })).toBe('Ana Luísa');
  });

  it('limpa espaços repetidos', () => {
    expect(nomeDaConta({ full_name: '  Maria   da  Silva ' })).toBe('Maria da Silva');
  });

  it('ignora valores que não são nome', () => {
    expect(nomeDaConta(null)).toBeNull();
    expect(nomeDaConta({})).toBeNull();
    expect(nomeDaConta({ full_name: '' })).toBeNull();
    expect(nomeDaConta({ full_name: 'joao@email.com' })).toBeNull();
    expect(nomeDaConta({ full_name: 42 })).toBeNull();
  });

  it('cai para o name quando o full_name é inválido', () => {
    expect(nomeDaConta({ full_name: '123', name: 'Pedro' })).toBe('Pedro');
  });
});

describe('erroDoNome', () => {
  it('aceita nomes comuns', () => {
    expect(erroDoNome('Higor')).toBeNull();
    expect(erroDoNome("Ana-Luísa D'Ávila")).toBeNull();
  });

  it('explica o problema em português', () => {
    expect(erroDoNome('   ')).toBe('Digite seu nome.');
    expect(erroDoNome('A')).toBe('O nome precisa de pelo menos 2 letras.');
    expect(erroDoNome('A'.repeat(61))).toBe('Use até 60 caracteres.');
    expect(erroDoNome('Higor 2')).toBe('Use só letras, espaços, hífen ou apóstrofo.');
  });
});
