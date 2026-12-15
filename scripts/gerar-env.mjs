// Gera o .env de um ambiente com segredos novos. Não imprime nenhum segredo.
// Uso: BANCO_BASE="postgresql://usuario:senha@host:5432" node scripts/gerar-env.mjs [arquivo]
import { existsSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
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
  '',
];
writeFileSync(arquivo, linhas.join('\n'), { mode: 0o600 });
console.log(`${arquivo} criado com segredos novos.`);
