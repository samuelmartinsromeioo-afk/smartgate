// Gera o .env de um ambiente com segredos novos. Não imprime nenhum segredo.
// Uso: BANCO_BASE="postgresql://usuario:senha@host:5432" node scripts/gerar-env.mjs [arquivo]
import { existsSync, writeFileSync } from 'node:fs';
import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
import { join, sep } from 'node:path';

const arquivo = process.argv[2] ?? '.env';
if (existsSync(arquivo)) {
  console.error(`${arquivo} já existe; não sobrescrevo segredos. Apague-o antes, se for mesmo o caso.`);
  process.exit(1);
}
const base = process.env.BANCO_BASE;
if (!base) {
  console.error('Defina BANCO_BASE (ex.: postgresql://usuario:senha@localhost:5432).');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
// Par de chaves VAPID do Web Push (P-256). Gerado UMA vez: a chave pública
// fica dentro de toda inscrição que os navegadores já criaram, então trocá-la
// obriga todo mundo a registrar o aparelho de novo.
const vapid = createECDH('prime256v1');
vapid.generateKeys();

const linhas = [
  '# Gerado por scripts/gerar-env.mjs. NUNCA versionar.',
  'NODE_ENV=development',
  'PORTA=4000',
  `DATABASE_URL=${base}/smartgate_dev`,
  `LOCAL_DATABASE_URL=${base}/smartgate_local_dev`,
  `JWT_SEGREDO=${randomBytes(48).toString('base64')}`,
  `CHAVE_DE_CIFRA=${randomBytes(32).toString('base64')}`,
  '# Chave com que a nuvem assina os pacotes de cadastros (Ed25519).',
  `NUVEM_CHAVE_PRIVADA=${privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')}`,
  `NUVEM_CHAVE_PUBLICA=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`,
  '# Quantos proxies confiáveis há na frente da API (0 = acesso direto).',
  'TRUST_PROXY=0',
  '# --- Servidor local: reconhecimento (Fase 4) ---',
  '# Segredo que as câmeras enviam ao receptor (Authorization: Bearer).',
  `CAMERAS_TOKEN=${randomBytes(32).toString('base64url')}`,
  'PORTA_DAS_CAMERAS=8080',
  '# Serviço da segunda leitura (servicos/reconhecimento). Sem ele, toda',
  '# passagem vira dúvida e vai para a portaria.',
  '# RECONHECIMENTO_URL=http://127.0.0.1:8099',
  '# O mesmo valor vai em RECONHECIMENTO_TOKEN do serviço Python.',
  `RECONHECIMENTO_TOKEN=${randomBytes(32).toString('base64url')}`,
  '# --- Servidor local: câmeras ---',
  '# CAMERAS_TOKEN é o segredo COMUM, e o §14 proíbe senha compartilhada entre',
  '# equipamentos: dê a cada câmera o seu, pelo "segredoEm" do cameras.json.',
  '# O comum só continua existindo para instalação que já está no ar. Exemplo:',
  '# CAM_ENTRADA_SEGREDO=',
  '# --- Servidor local: portões (Fase 5) ---',
  '# A fiação fica em dados-locais/portoes.json; os SEGREDOS das controladoras',
  '# ficam aqui, com o nome que o arquivo indicar em "segredoEm". Exemplo:',
  '# PORTAO_ENTRADA_SEGREDO=',
  '# Driver ainda não testado em bancada só sobe com isto em 1 (não recomendado).',
  '# PERMITIR_CONTROLADORA_NAO_VERIFICADA=0',
  '# --- Telas (Fase 6) ---',
  '# A nuvem serve os painéis em / e o aplicativo do morador em /app.',
  'SITE_DO_PAINEL=apps/web/dist',
  'SITE_DO_APP=apps/morador/dist',
  '# O servidor local serve a tela da portaria na rede do condomínio. Caminho',
  '# ABSOLUTO: o agente roda a partir de apps/local, não da raiz do projeto.',
  `SITE_DA_PORTARIA=${join(process.cwd(), 'apps', 'portaria', 'dist').split(sep).join('/')}`,
  'PORTA_DA_PORTARIA=8081',
  '# --- Demonstração: entrar no painel sem o segundo fator ---',
  '# E-mails, separados por vírgula, que entram SEM código de autenticador.',
  '# Vale só fora de produção: com NODE_ENV=production e a lista preenchida a',
  '# API se recusa a subir. Toda entrada assim vai para a auditoria.',
  '# Escrito por scripts/demo/criar-sindico.ts.',
  'MFA_DISPENSADO_PARA=',
  '# --- E-mail e recuperação de conta (Fase 7) ---',
  '# Endereço público do painel; entra no link do e-mail de recuperação. NUNCA',
  '# é lido do cabeçalho Host do pedido: isso deixaria qualquer um mandar um',
  '# e-mail de recuperação de verdade apontando para o site dele.',
  '# Endereço com que OUTRAS PESSOAS alcançam o sistema. Entra no link de',
  '# recuperação de senha e no CONVITE que o síndico manda aos moradores — e um',
  '# convite apontando para localhost morre no celular de todo mundo. Em teste,',
  '# use o IP do seu PC na Wi-Fi; em produção, o domínio com HTTPS.',
  'ENDERECO_DO_PAINEL=http://localhost:4000',
  '# Sem SMTP_HOST, o e-mail é GRAVADO em dados-locais/emails/ em vez de',
  '# enviado — é assim que se testa a recuperação sem contratar serviço nenhum.',
  '# Com SMTP_USUARIO e SMTP_SENHA, o STARTTLS passa a ser obrigatório.',
  '# SMTP_HOST=',
  '# SMTP_PORTA=587',
  '# SMTP_USUARIO=',
  '# SMTP_SENHA=',
  '# EMAIL_REMETENTE=SmartGate <nao-responda@seu-dominio>',
  '# --- Push do aplicativo do morador (Fase 7) ---',
  '# Chaves VAPID (RFC 8292). A pública vai para o navegador dentro de cada',
  '# inscrição; trocar o par invalida todas as inscrições existentes.',
  `VAPID_PUBLICA=${vapid.getPublicKey('base64url')}`,
  `VAPID_PRIVADA=${vapid.getPrivateKey('base64url')}`,
  '# Contato que o serviço de push usa se este servidor se comportar mal.',
  'VAPID_CONTATO=mailto:suporte@smartgate.local',
  '# --- Backup (Fase 7) ---',
  '# Chave do backup, SEPARADA da CHAVE_DE_CIFRA: quem obtiver o backup não',
  '# ganha a chave dos campos, e vice-versa.',
  `BACKUP_CHAVE=${randomBytes(32).toString('base64')}`,
  '# O papel da APLICAÇÃO não consegue fazer backup: as tabelas têm FORCE ROW',
  '# LEVEL SECURITY, que vale até para o dono. Crie um papel só para o backup,',
  '# com BYPASSRLS (o SQL está em docs/10), e aponte para ele aqui.',
  '# BACKUP_DATABASE_URL=',
  '# BACKUP_LOCAL_DATABASE_URL=',
  '',
];
writeFileSync(arquivo, linhas.join('\n'), { mode: 0o600 });
console.log(`${arquivo} criado com segredos novos.`);
