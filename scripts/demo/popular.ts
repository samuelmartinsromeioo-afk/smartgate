/**
 * Massa de DEMONSTRAÇÃO para olhar as telas (não é teste e não roda na CI).
 *
 * Cria um condomínio completo: portões, unidades, moradores com senha conhecida,
 * veículos, histórico de passagens, uma liberação de visitante e avisos. Serve
 * para abrir o painel e o aplicativo do morador com conteúdo de verdade.
 *
 * Rodar de novo APOSENTA a execução anterior (condomínio desativado, com
 * sufixo no nome, e e-mails renomeados) e cria um conjunto novo com os mesmos
 * nomes e senhas. A anterior não é apagada porque o histórico e a auditoria
 * têm gatilho de somente-inserção no banco — e é assim que tem de ser.
 *
 *   npx tsx --env-file=.env scripts/demo/popular.ts
 */
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { normalizarPlaca } from '@sg/regras';

import { hashPassword } from '../../apps/api/src/modulos/auth/password.js';
import { Cifra } from '../../apps/api/src/nucleo/seguranca/cifra.js';
import { base32Encode, buildOtpAuthUrl } from '../../apps/api/src/modulos/auth/totp.js';

const NOME = 'Residencial Jardim das Acácias';
const SENHA = 'Demonstracao@2026';
/** Segredo TOTP fixo, só para demonstração; `scripts/demo/codigo.ts` o imprime. */
const SEGREDO_MFA = base32Encode(Buffer.from('smartgate-demonstracao-2026'));

const prisma = new PrismaClient();
const cifra = Cifra.daChave(process.env.CHAVE_DE_CIFRA ?? '');

function placa(texto: string): { cifrada: string; hash: string; canonica: string } {
  const p = normalizarPlaca(texto);
  if (!p.valida) throw new Error(`placa inválida na demonstração: ${texto}`);
  return { cifrada: cifra.cifrar(p.canonica), hash: cifra.indiceCego(`placa:${p.canonica}`), canonica: p.canonica };
}

/** Preenchido dentro da transação; usado para imprimir a configuração local. */
let idsDosPortoes: { entrada: string; saida: string; servico: string } | null = null;

const agora = new Date();
const minutos = (n: number): Date => new Date(agora.getTime() + n * 60_000);
const horas = (n: number): Date => minutos(n * 60);

async function main(): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true), set_config('sg.condominio', '', true)`;

      // --- aposenta uma execução anterior -----------------------------------
      //
      // Não dá para APAGAR a execução anterior, e isso é o sistema funcionando:
      // `access_events`, `audit_logs` e `local_sync_events` têm gatilho de
      // somente-inserção no banco. Histórico e auditoria não se apagam, nem por
      // script de demonstração — foi exatamente para isso que o gatilho existe.
      //
      // Então a execução anterior é APOSENTADA: o condomínio vira DESATIVADO e
      // ganha sufixo no nome, as pessoas dele ganham sufixo no e-mail (que é
      // único) e tudo fica onde está. A nova execução nasce limpa, com os
      // mesmos nomes e e-mails de sempre, e o histórico antigo continua lá
      // preso ao condomínio aposentado — invisível nas telas, porque ele está
      // desativado.
      const anteriores = await tx.condominio.findMany({ where: { nome: NOME } });
      for (const antigo of anteriores) {
        const marca = antigo.id.slice(0, 8);
        await tx.condominio.update({
          where: { id: antigo.id },
          data: { nome: `${NOME} (demonstração anterior ${marca})`, situacao: 'DESATIVADO' },
        });
        const papeis = await tx.papelDoUsuario.findMany({ where: { condominioId: antigo.id }, select: { usuarioId: true } });
        for (const { usuarioId } of [...new Map(papeis.map((p) => [p.usuarioId, p])).values()]) {
          const u = await tx.usuario.findUnique({ where: { id: usuarioId }, select: { email: true } });
          if (u == null || !u.email.endsWith('@demonstracao.local')) continue;
          await tx.usuario.update({
            where: { id: usuarioId },
            data: { email: u.email.replace('@demonstracao.local', `+${marca}@demonstracao.local`), situacao: 'DESATIVADO' },
          });
        }
      }
      if (anteriores.length > 0) {
        console.log(`${anteriores.length} execução(ões) anterior(es) aposentada(s): o histórico delas não se apaga, por desenho.`);
      }

      // --- condomínio -------------------------------------------------------
      const condominio = await tx.condominio.create({
        data: { nome: NOME, cnpj: '12.345.678/0001-90', versaoDosCadastros: 7 },
      });
      const cid = condominio.id;

      const entrada = await tx.portao.create({
        data: { condominioId: cid, nome: 'Portão social (entrada)', sentido: 'ENTRADA' },
      });
      const saida = await tx.portao.create({
        data: { condominioId: cid, nome: 'Portão social (saída)', sentido: 'SAIDA', abrePeloLaco: true },
      });
      const servico = await tx.portao.create({
        data: { condominioId: cid, nome: 'Portão de serviço', sentido: 'ENTRADA' },
      });

      const servidor = await tx.servidorLocal.create({
        data: {
          condominioId: cid,
          nome: 'Servidor da portaria',
          versaoAplicada: 7,
          versaoDoSoftware: '0.1.0',
          inventarioEm: agora,
          ultimoContatoEm: minutos(-1),
          inscritoEm: horas(-72),
          chavePublica: 'MCowBQYDK2VwAyEADEMONSTRACAOxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx=',
          inventario: {
            cameras: [
              { nome: 'cam-entrada', portao: entrada.nome, situacao: 'ONLINE' },
              { nome: 'cam-saida', portao: saida.nome, situacao: 'ONLINE' },
              { nome: 'cam-servico', portao: servico.nome, situacao: 'OFFLINE' },
            ],
            controladoras: [{ nome: 'rele-1', driver: 'rele-http', situacao: 'ONLINE' }],
          },
        },
      });

      // --- pessoas -----------------------------------------------------------
      const senhaHash = await hashPassword(SENHA);
      const segredoMfa = cifra.cifrar(SEGREDO_MFA);

      async function pessoa(
        email: string,
        nome: string,
        papel: 'SINDICO' | 'PORTEIRO' | 'MORADOR',
        comMfa = false,
      ): Promise<string> {
        const u = await tx.usuario.create({
          data: { email, nome, senhaHash, ...(comMfa ? { mfaSegredo: segredoMfa, mfaAtivadoEm: horas(-70) } : {}) },
        });
        await tx.papelDoUsuario.create({ data: { usuarioId: u.id, condominioId: cid, papel } });
        return u.id;
      }

      const sindico = await pessoa('sindico@demonstracao.local', 'Marta Alencar (síndica)', 'SINDICO', true);
      const porteiro = await pessoa('porteiro@demonstracao.local', 'Jorge Dias (portaria)', 'PORTEIRO');
      await tx.senhaDaPortaria.create({
        data: { usuarioId: porteiro, condominioId: cid, senhaHash: await hashPassword('Portaria@2026'), definidaPor: sindico },
      });

      // --- unidades, moradores e veículos ------------------------------------
      const plano = [
        { bloco: 'A', numero: '101', morador: ['ana@demonstracao.local', 'Ana Ribeiro'], carros: [['RJP2A17', 'Fiat', 'Argo', 'Prata', 'CARRO']] },
        { bloco: 'A', numero: '102', morador: ['bruno@demonstracao.local', 'Bruno Castro'], carros: [['QMX1D45', 'Honda', 'Civic', 'Preto', 'CARRO'], ['PGF7H22', 'Honda', 'CG 160', 'Vermelha', 'MOTO']] },
        { bloco: 'A', numero: '203', morador: ['carla@demonstracao.local', 'Carla Nunes'], carros: [['SDK4B91', 'Toyota', 'Corolla', 'Branco', 'CARRO']] },
        { bloco: 'B', numero: '101', morador: ['diego@demonstracao.local', 'Diego Prado'], carros: [['RTE9J08', 'Jeep', 'Renegade', 'Cinza', 'UTILITARIO']] },
        { bloco: 'B', numero: '204', morador: ['elaine@demonstracao.local', 'Elaine Souza'], carros: [] },
      ] as const;

      const veiculos: { id: string; unidadeId: string; placa: ReturnType<typeof placa>; nome: string }[] = [];
      let primeiraUnidade = '';
      let primeiroMoradorUsuario = '';

      for (const linha of plano) {
        const unidade = await tx.unidade.create({ data: { condominioId: cid, bloco: linha.bloco, numero: linha.numero } });
        const usuarioId = await pessoa(linha.morador[0], linha.morador[1], 'MORADOR');
        const morador = await tx.morador.create({
          data: { condominioId: cid, usuarioId, unidadeId: unidade.id, tipo: 'TITULAR' },
        });
        if (primeiraUnidade === '') {
          primeiraUnidade = unidade.id;
          primeiroMoradorUsuario = usuarioId;
        }
        for (const [texto, marca, modelo, cor, categoria] of linha.carros) {
          const p = placa(texto);
          const v = await tx.veiculo.create({
            data: {
              condominioId: cid,
              unidadeId: unidade.id,
              placaCifrada: p.cifrada,
              placaHash: p.hash,
              marca,
              modelo,
              cor,
              categoria,
              situacao: 'ATIVO',
              aprovadoPor: sindico,
              aprovadoEm: horas(-60),
              solicitadoPor: usuarioId,
            },
          });
          await tx.veiculoDoMorador.create({ data: { veiculoId: v.id, moradorId: morador.id, condominioId: cid } });
          veiculos.push({ id: v.id, unidadeId: unidade.id, placa: p, nome: `${marca} ${modelo}` });
        }
      }

      // Um veículo esperando aprovação da síndica, para a fila aparecer na tela.
      const pendente = placa('NQB5C72');
      await tx.veiculo.create({
        data: {
          condominioId: cid,
          unidadeId: primeiraUnidade,
          placaCifrada: pendente.cifrada,
          placaHash: pendente.hash,
          marca: 'Volkswagen',
          modelo: 'Polo',
          cor: 'Azul',
          categoria: 'CARRO',
          situacao: 'PENDENTE',
          solicitadoPor: primeiroMoradorUsuario,
          observacoes: 'Carro novo, troquei o Argo.',
        },
      });

      // --- visitante com prazo aberto ----------------------------------------
      const visitante = placa('OPL3F88');
      await tx.liberacaoDeVisitante.create({
        data: {
          condominioId: cid,
          unidadeId: primeiraUnidade,
          criadoPor: primeiroMoradorUsuario,
          nomeCifrado: cifra.cifrar('Rafael (encanador)'),
          placaCifrada: visitante.cifrada,
          placaHash: visitante.hash,
          marca: 'Renault',
          modelo: 'Kwid',
          cor: 'Branco',
          de: horas(-1),
          ate: horas(5),
          versaoDoPacote: 7,
          entregueEm: minutos(-50),
        },
      });

      // --- histórico de passagens --------------------------------------------
      const passagens: {
        quando: Date;
        placa: ReturnType<typeof placa> | null;
        sentido: 'ENTRADA' | 'SAIDA';
        tipo: string;
        acao: string;
        motivos: unknown;
        unidadeId?: string;
        confianca?: number;
        camera: string;
        portaoId: string;
      }[] = [];

      // Duas semanas de vaivém dos moradores.
      for (let dia = 13; dia >= 0; dia -= 1) {
        for (const v of veiculos) {
          const saiu = new Date(agora.getTime() - dia * 86_400_000);
          saiu.setHours(7 + Math.floor(Math.random() * 2), Math.floor(Math.random() * 60), 0, 0);
          const voltou = new Date(saiu.getTime() + (8 + Math.random() * 4) * 3_600_000);
          if (saiu > agora) continue;
          passagens.push({
            quando: saiu, placa: v.placa, sentido: 'SAIDA', tipo: 'MORADOR', acao: 'ABRIR',
            motivos: [{ codigo: 'VEICULO_ATIVO' }], unidadeId: v.unidadeId,
            confianca: 0.93 + Math.random() * 0.06, camera: 'cam-saida', portaoId: saida.id,
          });
          if (voltou <= agora) {
            passagens.push({
              quando: voltou, placa: v.placa, sentido: 'ENTRADA', tipo: 'MORADOR', acao: 'ABRIR',
              motivos: [{ codigo: 'VEICULO_ATIVO' }], unidadeId: v.unidadeId,
              confianca: 0.92 + Math.random() * 0.07, camera: 'cam-entrada', portaoId: entrada.id,
            });
          }
        }
      }

      // Casos que o painel precisa saber mostrar.
      passagens.push(
        {
          quando: minutos(-50), placa: visitante, sentido: 'ENTRADA', tipo: 'VISITANTE', acao: 'ABRIR',
          motivos: [{ codigo: 'LIBERACAO_DE_VISITANTE_VALIDA' }], unidadeId: primeiraUnidade,
          confianca: 0.88, camera: 'cam-entrada', portaoId: entrada.id,
        },
        {
          quando: minutos(-26), placa: placa('LVT6G31'), sentido: 'ENTRADA', tipo: 'DESCONHECIDO', acao: 'CONSULTAR_PORTARIA',
          motivos: [{ codigo: 'PLACA_NAO_CADASTRADA' }], confianca: 0.81, camera: 'cam-entrada', portaoId: entrada.id,
        },
        {
          quando: minutos(-18), placa: null, sentido: 'ENTRADA', tipo: 'DESCONHECIDO', acao: 'CONSULTAR_PORTARIA',
          motivos: [{ codigo: 'LEITURA_COM_BAIXA_CONFIANCA' }], confianca: 0.42, camera: 'cam-servico', portaoId: servico.id,
        },
        {
          quando: horas(-4), placa: placa('HJU8K55'), sentido: 'ENTRADA', tipo: 'DESCONHECIDO', acao: 'NEGAR',
          motivos: [{ codigo: 'FORA_DO_HORARIO_PERMITIDO' }], confianca: 0.9, camera: 'cam-servico', portaoId: servico.id,
        },
        {
          quando: horas(-9), placa: null, sentido: 'ENTRADA', tipo: 'EMERGENCIA', acao: 'ABRIR',
          motivos: [{ codigo: 'JANELA_DE_EMERGENCIA_ABERTA' }], unidadeId: primeiraUnidade,
          camera: 'cam-entrada', portaoId: entrada.id,
        },
      );

      for (const p of passagens) {
        await tx.eventoDeAcesso.create({
          data: {
            id: randomUUID(),
            condominioId: cid,
            servidorLocalId: servidor.id,
            portaoId: p.portaoId,
            sentido: p.sentido,
            ocorridoEm: p.quando,
            placaCifrada: p.placa?.cifrada ?? null,
            placaHash: p.placa?.hash ?? null,
            confianca: p.confianca ?? null,
            tipo: p.tipo,
            acao: p.acao,
            motivos: p.motivos as never,
            unidadeId: p.unidadeId ?? null,
            versaoDoPacote: 7,
            camera: p.camera,
            estadoDoPortao: 'FECHADO',
          },
        });
      }

      // --- avisos -------------------------------------------------------------
      await tx.notificacao.createMany({
        data: [
          {
            condominioId: cid, usuarioId: primeiroMoradorUsuario, tipo: 'VISITANTE_CHEGOU',
            titulo: 'Seu visitante chegou', corpo: 'Rafael (encanador) entrou pelo portão social.',
            criadaEm: minutos(-50),
          },
          {
            condominioId: cid, usuarioId: primeiroMoradorUsuario, tipo: 'LIBERACAO_VAI_VENCER',
            titulo: 'Liberação vence em 5 horas', corpo: 'A liberação de Rafael (encanador) termina hoje.',
            criadaEm: minutos(-20),
          },
          {
            condominioId: cid, usuarioId: sindico, tipo: 'VEICULO_AGUARDANDO_APROVACAO', prioridade: 'NORMAL',
            titulo: 'Veículo aguardando aprovação', corpo: 'Um morador do bloco A cadastrou um veículo novo.',
            criadaEm: horas(-2),
          },
          {
            condominioId: cid, usuarioId: sindico, tipo: 'CAMERA_OFFLINE', prioridade: 'ALTA',
            titulo: 'Câmera sem resposta', corpo: 'A câmera do portão de serviço parou de responder há 18 minutos.',
            criadaEm: minutos(-18),
          },
        ],
      });

      console.log(`Condomínio: ${NOME} (${cid})`);
      console.log(`Passagens no histórico: ${passagens.length}`);
      idsDosPortoes = { entrada: entrada.id, saida: saida.id, servico: servico.id };
    },
    { timeout: 180_000 },
  );

  console.log('');
  console.log('--- entrar ---------------------------------------------------');
  console.log(`Síndica (painel, com MFA):  sindico@demonstracao.local / ${SENHA}`);
  console.log(`Moradora (aplicativo):      ana@demonstracao.local / ${SENHA}`);
  console.log(`Porteiro (tela da portaria): porteiro@demonstracao.local / Portaria@2026`);
  console.log('');
  console.log('Código do MFA da síndica: npx tsx scripts/demo/codigo.ts');
  console.log('');
  console.log('--- configuração do servidor local -----------------------------');
  console.log('Os ids dos portões mudam a cada execução, então a fiação de');
  console.log('mentira precisa ser reapontada. Em apps/local/dados-locais/:');
  console.log('');
  if (idsDosPortoes != null) {
    console.log('portoes.json:');
    console.log(
      JSON.stringify(
        [{ nome: 'portao-social', portaoId: idsDosPortoes.entrada, driver: 'rele-http', endereco: 'http://127.0.0.1:9100', saida: 1, intervaloDaLeituraMs: 500 }],
        null,
        2,
      ),
    );
    console.log('');
    console.log('cameras.json:');
    console.log(
      JSON.stringify(
        [
          { nome: 'cam-entrada', driver: 'generico', portaoId: idsDosPortoes.entrada, sentido: 'ENTRADA' },
          { nome: 'cam-saida', driver: 'generico', portaoId: idsDosPortoes.saida, sentido: 'SAIDA' },
        ],
        null,
        2,
      ),
    );
    console.log('');
    console.log('E o servidor local precisa ser inscrito de novo neste condomínio:');
    console.log('  npx tsx --env-file=.env scripts/demo/servidor-local.ts');
  }
  console.log(`Ou leia no autenticador: ${buildOtpAuthUrl({ secretBase32: SEGREDO_MFA, accountName: 'sindico@demonstracao.local', issuer: 'SmartGate' })}`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
