/**
 * Entrada do morador. Mais simples que a do painel de propósito: morador não
 * é obrigado a usar duas etapas (§14 exige para quem mexe em cadastro), mas
 * se ele tiver ativado, o código é pedido aqui.
 */
import { useState } from 'react';

import { api, guardarAcesso } from './api.js';
import { Aviso, Campo, Cartao } from './comum.js';

export function Entrar({ aoEntrar }: { aoEntrar: () => void }) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [desafio, setDesafio] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const entrar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      const r = desafio == null ? await api.entrar(email.trim(), senha) : await api.mfa(desafio, codigo.trim());
      if (r.etapa === 'PRONTO' && r.acesso != null) {
        guardarAcesso(r.acesso);
        aoEntrar();
        return;
      }
      if (r.desafio != null) {
        setDesafio(r.desafio);
        return;
      }
      setErro('Não foi possível entrar. Fale com a administração do condomínio.');
    } catch (e: unknown) {
      setErro(e instanceof Error ? e.message : 'Não foi possível entrar.');
    } finally {
      setOcupado(false);
      setSenha('');
      setCodigo('');
    }
  };

  return (
    <main className="corpo">
      <h1>Meu condomínio</h1>
      <Cartao titulo={desafio == null ? 'Entrar' : 'Código do aplicativo'}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void entrar();
          }}
        >
          {desafio == null ? (
            <>
              <Campo rotulo="E-mail" valor={email} aoMudar={setEmail} tipo="email" obrigatorio />
              <Campo rotulo="Senha" valor={senha} aoMudar={setSenha} tipo="password" obrigatorio />
            </>
          ) : (
            <Campo rotulo="Código de 6 dígitos" valor={codigo} aoMudar={setCodigo} />
          )}
          <div className="acoes">
            <button
              type="submit"
              className="confirmar"
              disabled={ocupado || (desafio == null ? email.length === 0 || senha.length === 0 : codigo.trim().length < 6)}
            >
              {ocupado ? 'Entrando…' : 'Entrar'}
            </button>
          </div>
        </form>
        <p className="fraco">
          A sua senha inicial é entregue pela administração do condomínio. Se você não tem acesso, fale com ela.
        </p>
        <Aviso texto={erro} gravidade="GRAVE" />
      </Cartao>
    </main>
  );
}
