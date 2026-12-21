import { describe, expect, it } from 'vitest';

import { qrSvg } from './qr.js';

/**
 * O que estes testes protegem: que o QR continue saindo **daqui**, e que saia
 * desenhável.
 *
 * A leitura de volta por um decodificador independente (jsQR) foi feita uma vez,
 * à mão, e passou nos quatro casos — inclusive com o link inteiro, que é o que
 * vai no QR de verdade. Não está aqui porque exigiria uma dependência de teste
 * só para isso; o que está aqui é o contrato que, se quebrar, quebra calado.
 */
describe('QR do convite', () => {
  it('sai como SVG, com fundo branco e desenho preto', async () => {
    const svg = await qrSvg('http://exemplo.local/entrar/ABCD2345');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('#ffffff');
    expect(svg).toContain('#000000');
  });

  it('tem borda: sem ela, leitor nenhum acha o código', async () => {
    const svg = await qrSvg('ABCD2345');
    // Versão 1 tem 21 módulos; com 4 de borda de cada lado, o viewBox dá 29.
    expect(svg).toMatch(/viewBox="0 0 29 29"/);
  });

  it('cresce de versão conforme o texto, em vez de truncar', async () => {
    const curto = await qrSvg('ABCD2345');
    const longo = await qrSvg('https://condominio.exemplo.com.br/entrar/ABCD2345');
    const lado = (svg: string) => Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1] ?? '0');
    expect(lado(longo)).toBeGreaterThan(lado(curto));
  });

  /**
   * O ponto da mudança: nada de rede. Se algum dia alguém trocar a geração por
   * um serviço de fora, o código do condomínio — que é segredo de acesso — volta
   * a vazar para o log de terceiro.
   */
  it('não aponta para servidor nenhum de fora', async () => {
    const svg = await qrSvg('http://exemplo.local/entrar/ABCD2345');
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });

  it('o conteúdo do QR não aparece como texto no SVG', async () => {
    // Um SVG que trouxesse o código em <text> o entregaria a quem abrisse o
    // arquivo num editor, ou a um leitor de tela lendo o mural.
    const svg = await qrSvg('http://exemplo.local/entrar/SEGREDO1');
    expect(svg).not.toContain('SEGREDO1');
  });
});
