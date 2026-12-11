/**
 * Entrada na portaria: escolher o nome na lista e digitar a senha.
 *
 * Por que lista de nomes e não e-mail: na portaria se troca de turno, o
 * teclado é ruim e o nome é o que a pessoa reconhece. Digitar e-mail errado
 * três vezes bloquearia a conta de alguém — assim o erro possível é só a senha.
 */
import { useEffect, useState } from 'react';

import { type Pessoa, api } from './api.js';
import { Resultado } from './componentes.js';

export function Entrar({ aoEntrar }: { aoEntrar: (p: Pessoa) => void }) {
  const [pessoas, setPessoas] = useState<readonly Pessoa[] | null>(null);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api
      .pessoas()
      .then((r) => setPessoas(r.pessoas))
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : 'Falha ao falar com o servidor.'));
  }, []);

  const entrar = () => {
    if (escolhida == null || senha.length === 0) return;
    setOcupado(true);
    setErro(null);
    api
      .entrar(escolhida, senha)
      .then((r) => aoEntrar(r.pessoa))
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : 'Não foi possível entrar.'))
      .finally(() => {
        setOcupado(false);
        setSenha('');
      });
  };

  return (
    <main className="corpo entrar">
      <div className="cartao">
        <h1>Portaria</h1>
        {pessoas == null ? (
          <p className="fraco">Carregando…</p>
        ) : pessoas.length === 0 ? (
          <p className="cartao atencao">
            Ninguém tem senha de portaria ainda. Peça ao síndico ou à administração para definir uma no painel do
            condomínio.
          </p>
        ) : (
          <>
            <p className="fraco">Escolha o seu nome e digite a senha da portaria.</p>
            <div className="pessoas">
              {pessoas.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={escolhida === p.id}
                  onClick={() => {
                    setEscolhida(p.id);
                    setErro(null);
                  }}
                >
                  {p.nome}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                entrar();
              }}
            >
              <div className="campo">
                <label htmlFor="senha">Senha da portaria</label>
                <input
                  id="senha"
                  type="password"
                  autoComplete="current-password"
                  value={senha}
                  disabled={escolhida == null}
                  onChange={(e) => setSenha(e.target.value)}
                />
              </div>
              <div className="acoes">
                <button type="submit" className="confirmar" disabled={escolhida == null || senha.length === 0 || ocupado}>
                  {ocupado ? 'Entrando…' : 'Entrar'}
                </button>
              </div>
            </form>
          </>
        )}
        <Resultado texto={erro} gravidade="GRAVE" />
      </div>
    </main>
  );
}
