import { describe, it, expect } from 'vitest';
import { destinoDaBarra, lerPedidoDeAbertura } from './barra-navegacao';

describe('destinoDaBarra', () => {
  it('leva as telas conhecidas para a Visão Geral com o pedido de abertura', () => {
    expect(destinoDaBarra('cartoes')).toBe('/?abrir=cartoes');
    expect(destinoDaBarra('relatorios')).toBe('/?abrir=relatorios');
    expect(destinoDaBarra('config')).toBe('/?abrir=config');
  });

  it('Início e nomes desconhecidos levam só para a Visão Geral', () => {
    expect(destinoDaBarra('home')).toBe('/');
    expect(destinoDaBarra('manual')).toBe('/');
    expect(destinoDaBarra('')).toBe('/');
  });
});

describe('lerPedidoDeAbertura', () => {
  it('lê o nome de uma tela conhecida', () => {
    expect(lerPedidoDeAbertura('?abrir=cartoes')).toBe('cartoes');
    expect(lerPedidoDeAbertura('?x=1&abrir=config')).toBe('config');
  });

  it('ignora a URL sem pedido ou com tela desconhecida', () => {
    expect(lerPedidoDeAbertura('')).toBeNull();
    expect(lerPedidoDeAbertura('?abrir=')).toBeNull();
    expect(lerPedidoDeAbertura('?abrir=manual')).toBeNull();
    expect(lerPedidoDeAbertura('?abrir=<script>')).toBeNull();
  });

  it('é o caminho de volta do destinoDaBarra', () => {
    for (const nome of ['cartoes', 'relatorios', 'config']) {
      const url = destinoDaBarra(nome);
      expect(lerPedidoDeAbertura(url.slice(url.indexOf('?')))).toBe(nome);
    }
  });
});
