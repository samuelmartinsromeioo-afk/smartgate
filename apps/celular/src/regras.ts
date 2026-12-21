/**
 * As regras do condomínio escritas em frases, para aparecerem na tela onde cada
 * uma vale — e não numa tela de configuração só delas.
 *
 * Desde 21/12/2026 a gestão do condomínio não tem tela de configuração: quem
 * altera as regras é a administração do sistema, a pedido formal (docs/30). A
 * consequência era o síndico não ter nem como **saber** o limite de carros
 * quando um morador reclamasse. Em vez de devolver a tela, cada regra aparece
 * onde é usada: o limite de carros em Veículos, o prazo do visitante em
 * Visitantes, a entrada pelo link em Moradores.
 *
 * Isto é **texto de tela**, não autorização. Quem recusa continua sendo a API,
 * com a trava por unidade. Uma tela que mostre o número errado atrapalha o
 * atendimento ao morador; não deixa ninguém passar do limite.
 *
 * Cópia do `apps/web/src/regras.ts`, de propósito: o aplicativo tem lockfile e
 * `node_modules` próprios e não enxerga os pacotes da raiz (ver o `blockList` do
 * Metro). Mudou a frase de um lado, mude do outro — os dois têm teste.
 */

export interface JanelaDeHorario {
  readonly dias: readonly number[];
  readonly inicio: number;
  readonly fim: number;
}

/** O que `GET /condominios/:id/posso` devolve de regra do condomínio. */
export interface RegrasDoCondominio {
  readonly veiculosPorUnidade: number | null;
  readonly aprovacaoDeVeiculo: 'GESTAO' | 'AUTOMATICA';
  readonly visitantesPermitidos: boolean;
  readonly prazoMaximoDeVisitanteDias: number;
  readonly visitantesSimultaneosPorUnidade: number;
  readonly vagasDeVisitante: number;
  readonly horariosDeVisitante: readonly JanelaDeHorario[];
}

/** Quem muda as regras. Vai no rodapé de todo bloco de regra. */
export const QUEM_MUDA =
  'Essas regras são da administração do sistema. Para mudar alguma, mande um e-mail dizendo o que deve mudar e por quê.';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}

/** 0 → "meia-noite"; 720 → "meio-dia"; 480 → "8h"; 1050 → "17h30". */
export function horaDoDia(minutos: number): string {
  if (minutos === 0 || minutos === 1440) return 'meia-noite';
  if (minutos === 720) return 'meio-dia';
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

export function diasEmTexto(dias: readonly number[]): string {
  const certos = [...new Set(dias)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (certos.length === 0) return 'nenhum dia';
  if (certos.length === 7) return 'todos os dias';
  if (certos.join() === '1,2,3,4,5') return 'de segunda a sexta';
  if (certos.join() === '0,6') return 'sábado e domingo';
  const nomes = certos.map((d) => DIAS[d] ?? String(d));
  const ultimo = nomes.pop() ?? '';
  return nomes.length === 0 ? ultimo : `${nomes.join(', ')} e ${ultimo}`;
}

/*
 * "das 9h ao meio-dia", e não "das 9h às meio-dia": meio-dia e meia-noite pedem
 * outra preposição. Pequeno, mas quem lê esta tela é o síndico atendendo um
 * morador, e texto torto faz o sistema parecer improvisado.
 */
function deQueHora(minutos: number): string {
  const t = horaDoDia(minutos);
  return t === 'meia-noite' ? 'da meia-noite' : t === 'meio-dia' ? 'do meio-dia' : `das ${t}`;
}

function ateQueHora(minutos: number): string {
  const t = horaDoDia(minutos);
  return t === 'meia-noite' ? 'à meia-noite' : t === 'meio-dia' ? 'ao meio-dia' : `às ${t}`;
}

export function janelaEmTexto(j: JanelaDeHorario): string {
  return `${diasEmTexto(j.dias)}, ${deQueHora(j.inicio)} ${ateQueHora(j.fim)}`;
}

/**
 * O limite de carros desta unidade, em texto curto para a lista de unidades.
 *
 * A exceção da unidade substitui o limite do condomínio, para mais ou para
 * menos — é o mesmo que `lerLimite` faz na API, e precisa continuar igual.
 */
export function limiteDaUnidadeEmTexto(excecao: number | null, doCondominio: number | null): string {
  if (excecao != null) return `${plural(excecao, 'carro', 'carros')} (exceção)`;
  if (doCondominio != null) return plural(doCondominio, 'carro', 'carros');
  return 'sem limite';
}

/** As regras que valem na tela de veículos. `excecoes`: unidades com limite próprio. */
export function frasesDeCarro(r: RegrasDoCondominio, excecoes = 0): readonly string[] {
  const frases: string[] = [];
  frases.push(
    r.veiculosPorUnidade == null
      ? 'Não há limite de carros por apartamento.'
      : `Cada apartamento pode ter no máximo ${plural(r.veiculosPorUnidade, 'carro', 'carros')}.`,
  );
  if (excecoes > 0) {
    frases.push(
      excecoes === 1
        ? 'Um apartamento tem limite diferente deste. Veja a coluna "Carros" em Unidades.'
        : `${excecoes} apartamentos têm limite diferente deste. Veja a coluna "Carros" em Unidades.`,
    );
  }
  frases.push(
    r.aprovacaoDeVeiculo === 'GESTAO'
      ? 'Carro cadastrado pelo morador espera a sua aprovação antes de abrir o portão.'
      : 'Carro cadastrado pelo morador já entra liberado, sem passar por você.',
  );
  return frases;
}

/** As regras que valem na tela de visitantes. */
export function frasesDeVisitante(r: RegrasDoCondominio): readonly string[] {
  if (!r.visitantesPermitidos) {
    return ['Este condomínio não aceita visitante de carro: nenhuma liberação abre o portão.'];
  }
  const frases: string[] = [
    `O morador pode liberar um visitante por até ${plural(r.prazoMaximoDeVisitanteDias, 'dia', 'dias')}.`,
    `Cada apartamento pode ter ${plural(r.visitantesSimultaneosPorUnidade, 'liberação', 'liberações')} ao mesmo tempo.`,
  ];
  frases.push(
    r.vagasDeVisitante === 0
      ? 'O condomínio não tem vaga de visitante: todo visitante passa pela portaria.'
      : `O condomínio tem ${plural(r.vagasDeVisitante, 'vaga', 'vagas')} de visitante. Com elas ocupadas, o próximo é mandado para a portaria em vez de entrar sozinho.`,
  );
  frases.push(
    r.horariosDeVisitante.length === 0
      ? 'Visitante pode entrar a qualquer hora.'
      : `Visitante só entra ${r.horariosDeVisitante.map(janelaEmTexto).join('; ')}. Fora disso o portão nega — mas quem já está dentro consegue sair a qualquer hora.`,
  );
  return frases;
}

/*
 * Não existe aqui frase sobre `aprovacaoDeMorador` (se quem abre o convite já
 * vira morador ou fica na fila) de propósito: essa regra já é dita ao lado do
 * próprio link, no cartão do convite, com o número de usos e o prazo. Repeti-la
 * num bloco de regras seria a mesma informação em dois lugares, e um deles
 * acabaria desatualizado.
 */
