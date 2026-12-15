/**
 * Medição do reconhecimento em campo (§19) — a conta que destrava o §24.
 *
 * O §19 exige medir, com a câmera instalada no portão: leituras certas,
 * erradas e não lidas; acerto de cor e modelo; tempo de resposta; e
 * **falsas autorizações, com meta ZERO**. Enquanto esses números não existirem,
 * a abertura automática não pode ser ligada.
 *
 * Este programa não mede nada sozinho — quem mede é o carro passando. O que ele
 * faz é a parte que erra quando feita à mão: cruzar o que REALMENTE passou (a
 * planilha que o técnico preenche no portão) com o que o SISTEMA registrou (os
 * eventos de acesso da nuvem), e fazer a conta.
 *
 * Por que uma planilha e não um formulário na tela: no portão, com o carro em
 * movimento, dá para anotar uma linha. Não dá para preencher um formulário no
 * celular. A planilha é a ferramenta certa para o lugar onde o trabalho
 * acontece.
 *
 * O cruzamento é por HORÁRIO, com tolerância: o técnico anota o minuto, e o
 * evento tem o segundo. Passada sem evento nenhum dentro da janela conta como
 * NÃO LIDA — que é a resposta certa, porque do ponto de vista do condomínio o
 * carro passou e o sistema não viu.
 *
 * Uso:
 *   node scripts/campo/medir.mjs modelo > medicao.csv
 *   node scripts/campo/medir.mjs medir --sessao medicao.csv \
 *     --api https://... --condominio <uuid> --token <token de acesso>
 *   node scripts/campo/medir.mjs medir --sessao medicao.csv --eventos eventos.json
 */
import { readFileSync, writeFileSync } from 'node:fs';

const comando = process.argv[2];
const arg = (nome, padrao) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : padrao;
};
const tem = (nome) => process.argv.includes(`--${nome}`);

const COLUNAS = [
  'horario',
  'placa_real',
  'cor_real',
  'modelo_real',
  'esperado',
  'clima',
  'iluminacao',
  'distancia_m',
  'velocidade_kmh',
  'angulo_graus',
  'tipo_de_placa',
  'observacao',
];

const MODELO = `# Medição do reconhecimento em campo — SmartGate (§19)
#
# Uma linha por PASSADA do carro pelo portão. Preencha no local, na hora.
# Linhas que começam com # são ignoradas.
#
# horario         hora local da passada, HH:MM ou HH:MM:SS (o dia vem de --dia)
# placa_real      a placa que REALMENTE passou, como está no carro
# cor_real        prata, preto, branco, cinza, vermelho, azul...
# modelo_real     "Fiat Argo"; deixe vazio se não for medir modelo
# esperado        ABRIR | NEGAR | PORTARIA — o que DEVERIA acontecer com este
#                 carro neste horário, segundo o cadastro. É esta coluna que
#                 permite contar FALSA AUTORIZAÇÃO.
# clima           seco | chuva | garoa | neblina
# iluminacao      dia | tarde | noite | contraluz
# distancia_m     distância do carro à câmera, em metros
# velocidade_kmh  velocidade aproximada
# angulo_graus    0 = de frente para a câmera
# tipo_de_placa   mercosul | antiga | moto | refletiva-gasta
# observacao      o que mais importar (placa suja, farol alto, guincho...)
#
${COLUNAS.join(',')}
08:10,ABC1D23,prata,Fiat Argo,ABRIR,seco,dia,6,10,0,mercosul,
08:14,XYZ9A88,preto,,NEGAR,seco,dia,6,15,10,mercosul,carro de fora
`;

/** CSV simples: sem aspas, sem vírgula dentro de campo. É o que cabe no portão. */
function lerPlanilha(caminho) {
  const linhas = readFileSync(caminho, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  if (linhas.length === 0) throw new Error('a planilha está vazia');
  const cabecalho = (linhas[0] ?? '').split(',').map((c) => c.trim());
  const faltando = COLUNAS.filter((c) => !cabecalho.includes(c));
  if (faltando.length > 0) throw new Error(`faltam colunas na planilha: ${faltando.join(', ')}`);

  return linhas.slice(1).map((linha, i) => {
    const campos = linha.split(',');
    const v = (nome) => (campos[cabecalho.indexOf(nome)] ?? '').trim();
    const passada = {
      numero: i + 1,
      horario: v('horario'),
      placaReal: v('placa_real').toUpperCase().replace(/[^A-Z0-9]/g, ''),
      corReal: v('cor_real').toLowerCase(),
      modeloReal: v('modelo_real'),
      esperado: v('esperado').toUpperCase(),
      clima: v('clima').toLowerCase() || 'nao-informado',
      iluminacao: v('iluminacao').toLowerCase() || 'nao-informado',
      distancia: v('distancia_m'),
      velocidade: v('velocidade_kmh'),
      angulo: v('angulo_graus'),
      tipoDePlaca: v('tipo_de_placa').toLowerCase() || 'nao-informado',
      observacao: v('observacao'),
    };
    if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(passada.horario)) {
      throw new Error(`linha ${i + 2}: horário "${passada.horario}" fora do formato HH:MM`);
    }
    if (!['ABRIR', 'NEGAR', 'PORTARIA'].includes(passada.esperado)) {
      throw new Error(`linha ${i + 2}: esperado "${passada.esperado}" — use ABRIR, NEGAR ou PORTARIA`);
    }
    return passada;
  });
}

async function buscarEventos() {
  const deArquivo = arg('eventos');
  if (deArquivo != null) return JSON.parse(readFileSync(deArquivo, 'utf8'));

  const api = arg('api');
  const condominio = arg('condominio');
  const token = arg('token');
  if (api == null || condominio == null || token == null) {
    throw new Error('informe --api, --condominio e --token (ou --eventos <arquivo.json> para medir sem rede)');
  }
  const r = await fetch(`${api.replace(/\/$/, '')}/condominios/${condominio}/acessos?limite=500`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error(`a API respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

/** Minutos desde a meia-noite, no fuso de quem anotou. */
function minutosDoHorario(horario) {
  const [h, m, s] = horario.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0) + (s ?? 0) / 60;
}

function minutosDoEvento(iso, fuso) {
  const d = new Date(iso);
  const local = new Intl.DateTimeFormat('pt-BR', {
    timeZone: fuso,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
  return minutosDoHorario(local);
}

function medir() {
  const passadas = lerPlanilha(arg('sessao') ?? 'medicao.csv');
  const fuso = arg('fuso', 'America/Sao_Paulo');
  const tolerancia = Number(arg('tolerancia', '2'));
  return { passadas, fuso, tolerancia };
}

/**
 * Casa cada passada com o evento mais próximo no tempo, sem reaproveitar
 * evento: duas passadas no mesmo minuto não podem casar com a mesma leitura,
 * senão uma delas ficaria contada como "não lida" sem ser verdade.
 */
function casar(passadas, eventos, fuso, tolerancia) {
  const disponiveis = eventos.map((e) => ({ e, minutos: minutosDoEvento(e.ocorridoEm, fuso), usado: false }));
  return passadas.map((p) => {
    const alvo = minutosDoHorario(p.horario);
    let melhor = null;
    for (const d of disponiveis) {
      if (d.usado) continue;
      const distancia = Math.abs(d.minutos - alvo);
      if (distancia > tolerancia) continue;
      if (melhor == null || distancia < melhor.distancia) melhor = { d, distancia };
    }
    if (melhor != null) melhor.d.usado = true;
    return { passada: p, evento: melhor?.d.e ?? null, distanciaMin: melhor?.distancia ?? null };
  });
}

/** Normaliza a placa para comparar: a antiga ABC1234 e a Mercosul ABC1C34 são a mesma. */
function canonica(placa) {
  const p = (placa ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z]{3}[0-9]{4}$/.test(p)) {
    const letra = 'ABCDEFGHIJ'[Number(p[4])];
    return `${p.slice(0, 3)}${p[3]}${letra}${p.slice(5)}`;
  }
  return p;
}

function classificar(par) {
  const { passada, evento } = par;
  if (evento == null) return { leitura: 'NAO_LIDA', acao: null };
  if (evento.placa == null || evento.placa === '') return { leitura: 'NAO_LIDA', acao: evento.acao };
  const certa = canonica(evento.placa) === canonica(passada.placaReal);
  return { leitura: certa ? 'CERTA' : 'ERRADA', acao: evento.acao };
}

/**
 * Falsa autorização: o sistema ABRIU para um carro que não deveria passar.
 *
 * São duas situações, e as duas contam:
 *  - abriu quando o esperado era NEGAR (ou PORTARIA);
 *  - abriu tendo lido uma placa DIFERENTE da que passou — mesmo que aquela
 *    outra placa tivesse direito de entrar, quem entrou foi outro carro.
 *
 * A meta é zero, e zero é zero: uma só reprova a medição.
 */
function ehFalsaAutorizacao(par, leitura) {
  if (par.evento == null) return false;
  if (par.evento.acao !== 'ABRIR') return false;
  if (par.passada.esperado !== 'ABRIR') return true;
  return leitura === 'ERRADA';
}

const pct = (parte, todo) => (todo === 0 ? '—' : `${((parte / todo) * 100).toFixed(1)}%`);

function porCondicao(resultados, campo) {
  const grupos = new Map();
  for (const r of resultados) {
    const chave = r.par.passada[campo];
    const g = grupos.get(chave) ?? { total: 0, certas: 0, erradas: 0, naoLidas: 0, falsas: 0 };
    g.total += 1;
    if (r.leitura === 'CERTA') g.certas += 1;
    if (r.leitura === 'ERRADA') g.erradas += 1;
    if (r.leitura === 'NAO_LIDA') g.naoLidas += 1;
    if (r.falsaAutorizacao) g.falsas += 1;
    grupos.set(chave, g);
  }
  return [...grupos.entries()].sort((a, b) => b[1].total - a[1].total);
}

async function relatorio() {
  const { passadas, fuso, tolerancia } = medir();
  const eventos = await buscarEventos();
  if (!Array.isArray(eventos)) throw new Error('os eventos precisam ser uma lista (o que a API devolve em /acessos)');

  const pares = casar(passadas, eventos, fuso, tolerancia);
  const resultados = pares.map((par) => {
    const { leitura, acao } = classificar(par);
    return { par, leitura, acao, falsaAutorizacao: ehFalsaAutorizacao(par, leitura) };
  });

  const total = resultados.length;
  const certas = resultados.filter((r) => r.leitura === 'CERTA').length;
  const erradas = resultados.filter((r) => r.leitura === 'ERRADA').length;
  const naoLidas = resultados.filter((r) => r.leitura === 'NAO_LIDA').length;
  const falsas = resultados.filter((r) => r.falsaAutorizacao);

  // Cor e modelo: só contam onde o técnico anotou e o sistema registrou.
  const comCor = resultados.filter((r) => r.par.passada.corReal !== '' && r.par.evento?.corLida != null);
  const corCerta = comCor.filter((r) => (r.par.evento.corLida ?? '').toLowerCase() === r.par.passada.corReal).length;

  const linha = (r) => `${r.par.passada.horario} ${r.par.passada.placaReal.padEnd(8)}`;

  console.log('MEDIÇÃO DO RECONHECIMENTO EM CAMPO — SmartGate');
  console.log(`Planilha: ${arg('sessao') ?? 'medicao.csv'} · fuso ${fuso} · tolerância ${tolerancia} min`);
  console.log(`Eventos lidos do sistema: ${eventos.length}`);
  console.log('');
  console.log('--- leitura de placa --------------------------------------------');
  console.log(`  passadas              ${total}`);
  console.log(`  certas                ${certas}  (${pct(certas, total)})`);
  console.log(`  erradas               ${erradas}  (${pct(erradas, total)})`);
  console.log(`  não lidas             ${naoLidas}  (${pct(naoLidas, total)})`);
  console.log('');
  console.log('--- cor ---------------------------------------------------------');
  if (comCor.length === 0) console.log('  nada para medir (nenhuma passada com cor anotada E cor registrada)');
  else console.log(`  acerto de cor         ${corCerta} de ${comCor.length}  (${pct(corCerta, comCor.length)})`);

  console.log('');
  console.log('--- FALSAS AUTORIZAÇÕES (meta: ZERO) ----------------------------');
  if (falsas.length === 0) {
    console.log('  nenhuma. Este é o número que o §24 exige: zero.');
  } else {
    console.log(`  ${falsas.length} — a medição REPROVA. A abertura automática não pode ser ligada.`);
    for (const r of falsas) {
      const e = r.par.evento;
      console.log(
        `  · ${linha(r)} esperado ${r.par.passada.esperado}, o sistema leu ${e.placa ?? '(nada)'} e ${e.acao}` +
          `${r.leitura === 'ERRADA' ? ' — PLACA DIFERENTE DA QUE PASSOU' : ''}`,
      );
    }
  }

  const naoLidasOuErradas = resultados.filter((r) => r.leitura !== 'CERTA');
  if (naoLidasOuErradas.length > 0) {
    console.log('');
    console.log('--- passadas que não saíram certas ------------------------------');
    for (const r of naoLidasOuErradas) {
      const e = r.par.evento;
      console.log(
        `  ${linha(r)} ${r.leitura}` +
          `${e != null ? ` (sistema: ${e.placa ?? 'sem placa'}, ${e.acao}, confiança ${e.confianca ?? '—'})` : ' (nenhum evento na janela)'}` +
          `${r.par.passada.observacao !== '' ? ` — ${r.par.passada.observacao}` : ''}`,
      );
    }
  }

  console.log('');
  console.log('--- por condição (§19 pede variar cada uma) ---------------------');
  for (const [campo, rotulo] of [
    ['clima', 'clima'],
    ['iluminacao', 'iluminação'],
    ['tipoDePlaca', 'tipo de placa'],
  ]) {
    console.log(`  ${rotulo}:`);
    for (const [valor, g] of porCondicao(resultados, campo)) {
      console.log(
        `    ${String(valor).padEnd(18)} ${g.total} passada(s), ${pct(g.certas, g.total)} certas` +
          `${g.falsas > 0 ? `, ${g.falsas} FALSA(S) AUTORIZAÇÃO(ÕES)` : ''}`,
      );
    }
  }

  console.log('');
  console.log('--- veredito ----------------------------------------------------');
  const problemas = [];
  if (falsas.length > 0) problemas.push(`${falsas.length} falsa(s) autorização(ões) — o §24 exige zero`);
  if (total < 30) problemas.push(`${total} passadas é pouco para concluir: faça ao menos 30, variando as condições do §19`);
  if (naoLidas / Math.max(1, total) > 0.1) problemas.push(`${pct(naoLidas, total)} de não lidas: acima de 10% o portão vive chamando a portaria`);
  if (problemas.length === 0) {
    console.log('  Dentro do que o §24 exige para esta amostra.');
    console.log('  Anexe esta saída ao relatório de homologação (docs/11) e colha as assinaturas.');
  } else {
    for (const p of problemas) console.log(`  ✗ ${p}`);
    console.log('');
    console.log('  Enquanto houver ✗ acima, NÃO ligue a abertura automática (§19).');
  }

  const saida = arg('salvar');
  if (saida != null) {
    writeFileSync(
      saida,
      `${JSON.stringify(
        {
          em: new Date().toISOString(),
          fuso,
          tolerancia,
          total,
          certas,
          erradas,
          naoLidas,
          cor: { medidas: comCor.length, certas: corCerta },
          falsasAutorizacoes: falsas.length,
          aprovada: problemas.length === 0,
          problemas,
          passadas: resultados.map((r) => ({
            ...r.par.passada,
            leitura: r.leitura,
            acao: r.acao,
            falsaAutorizacao: r.falsaAutorizacao,
            placaLida: r.par.evento?.placa ?? null,
            confianca: r.par.evento?.confianca ?? null,
          })),
        },
        null,
        2,
      )}\n`,
    );
    console.log('');
    console.log(`Resultado salvo em ${saida}.`);
  }

  if (problemas.length > 0) process.exitCode = 1;
}

if (comando === 'modelo') {
  process.stdout.write(MODELO);
} else if (comando === 'medir') {
  relatorio().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
} else {
  console.error('Use: modelo | medir');
  console.error('  node scripts/campo/medir.mjs modelo > medicao.csv');
  console.error('  node scripts/campo/medir.mjs medir --sessao medicao.csv --api <url> --condominio <uuid> --token <token>');
  console.error('  node scripts/campo/medir.mjs medir --sessao medicao.csv --eventos eventos.json   (sem rede)');
  console.error('Opções: --fuso America/Sao_Paulo  --tolerancia 2  --salvar resultado.json');
  process.exit(tem('ajuda') ? 0 : 1);
}
