/**
 * Entrada no painel: senha, e MFA quando a gestão exige (§14 — MFA
 * obrigatório para quem mexe em cadastro).
 *
 * As três etapas que a API pode devolver estão todas aqui, porque é um fluxo
 * só para quem usa: senha → código do app → (na primeira vez) configurar o
 * app e guardar os códigos de recuperação.
 *
 * O QR não é desenhado: mostramos o endereço `otpauth://` e o segredo em
 * texto, que qualquer aplicativo autenticador aceita digitado. Desenhar QR
 * exigiria uma biblioteca a mais no painel por uma conveniência de um
 * minuto, uma vez por pessoa.
 */
import { useState } from 'react';

import { type Login, api, guardarAcesso } from './api.js';
import { Aviso, Botao, Campo, Cartao } from './comum.js';

type Etapa =
  | { readonly qual: 'SENHA' }
  | { readonly qual: 'MFA'; readonly desafio: string }
  | { readonly qual: 'CONFIGURAR'; readonly desafio: string; readonly segredo: string; readonly url: string }
  | { readonly qual: 'CODIGOS'; readonly codigos: readonly string[] };

export function Entrar({ aoEntrar }: { aoEntrar: () => void }) {
  const [etapa, setEtapa] = useState<Etapa>({ qual: 'SENHA' });
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const tratar = async (r: Login) => {
    if (r.etapa === 'PRONTO') {
      guardarAcesso(r.acesso);
      // Códigos de recuperação aparecem UMA vez: se vieram, mostre antes.
      if (r.codigosDeRecuperacao != null && r.codigosDeRecuperacao.length > 0) {
        setEtapa({ qual: 'CODIGOS', codigos: r.codigosDeRecuperacao });
        return;
      }
      aoEntrar();
      return;
    }
    if (r.etapa === 'MFA') {
      setEtapa({ qual: 'MFA', desafio: r.desafio });
      return;
    }
    const c = await api.configurarMfa(r.desafio);
    setEtapa({ qual: 'CONFIGURAR', desafio: r.desafio, segredo: c.segredo, url: c.url });
  };

  const comErro = async (f: () => Promise<void>) => {
    setErro(null);
    try {
      await f();
    } catch (e: unknown) {
      setErro(e instanceof Error ? e.message : 'Não foi possível entrar.');
    } finally {
      setSenha('');
      setCodigo('');
    }
  };

  return (
    <main className="corpo entrar">
      <h1>SmartGate</h1>

      {etapa.qual === 'SENHA' ? (
        <Cartao titulo="Entrar">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void comErro(async () => tratar(await api.entrar(email.trim(), senha)));
            }}
          >
            <Campo rotulo="E-mail" valor={email} aoMudar={setEmail} tipo="email" obrigatorio />
            <Campo rotulo="Senha" valor={senha} aoMudar={setSenha} tipo="password" obrigatorio />
            <div className="acoes">
              <button type="submit" className="confirmar" disabled={email.length === 0 || senha.length === 0}>
                Entrar
              </button>
            </div>
          </form>
        </Cartao>
      ) : null}

      {etapa.qual === 'MFA' ? (
        <Cartao titulo="Código do aplicativo">
          <p className="fraco">Digite o código de 6 dígitos do seu aplicativo autenticador.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void comErro(async () => tratar(await api.mfa(etapa.desafio, codigo.trim())));
            }}
          >
            <Campo rotulo="Código" valor={codigo} aoMudar={setCodigo} dica="Também aceita um código de recuperação." />
            <div className="acoes">
              <button type="submit" className="confirmar" disabled={codigo.trim().length < 6}>
                Confirmar
              </button>
              <button type="button" onClick={() => setEtapa({ qual: 'SENHA' })}>
                Voltar
              </button>
            </div>
          </form>
        </Cartao>
      ) : null}

      {etapa.qual === 'CONFIGURAR' ? (
        <Cartao titulo="Configure o aplicativo autenticador" gravidade="ATENCAO">
          <p>
            Quem mexe em cadastro precisa de duas etapas. Abra o seu aplicativo autenticador (Google Authenticator,
            Authy, 1Password e outros) e cadastre esta conta — por endereço ou digitando o segredo:
          </p>
          <code className="segredo">{etapa.url}</code>
          <p className="fraco">Segredo, se preferir digitar:</p>
          <code className="segredo">{etapa.segredo}</code>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void comErro(async () => tratar(await api.ativarMfa(etapa.desafio, codigo.trim())));
            }}
          >
            <Campo rotulo="Código que apareceu no aplicativo" valor={codigo} aoMudar={setCodigo} />
            <div className="acoes">
              <button type="submit" className="confirmar" disabled={codigo.trim().length < 6}>
                Ativar
              </button>
            </div>
          </form>
        </Cartao>
      ) : null}

      {etapa.qual === 'CODIGOS' ? (
        <Cartao titulo="Guarde os códigos de recuperação" gravidade="GRAVE">
          <p>
            Eles aparecem <strong>uma única vez</strong>. Servem para entrar se você perder o celular. Guarde-os fora do
            computador — impressos, ou num gerenciador de senhas.
          </p>
          <code className="segredo">{etapa.codigos.join('   ')}</code>
          <div className="acoes">
            <Botao className="confirmar" aoClicar={() => aoEntrar()}>
              Guardei. Entrar no painel
            </Botao>
          </div>
        </Cartao>
      ) : null}

      <Aviso texto={erro} gravidade="GRAVE" />
    </main>
  );
}
