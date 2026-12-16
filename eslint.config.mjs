// @ts-check
import eslint from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/prisma/migrations/**',
      '**/generated/**',
      '**/gerado/**',
      'credenciais/**',
      'dados-locais/**',
      '**/.venv/**',
      '**/__pycache__/**',
      // O aplicativo de celular tem o próprio ESLint e o próprio TypeScript
      // (Expo SDK 58 fixa a versão dele). `npm run ci` roda os dois — ver
      // scripts/ci-celular.mjs.
      'apps/celular/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', fetch: 'readonly', URL: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly' },
    },
  },
  { files: ['**/*.ts', '**/*.tsx'], rules: { 'no-undef': 'off' } },
  {
    // Trabalhador de serviço: roda num escopo próprio, onde `self`, `caches` e
    // `clients` existem e `window` não. É JavaScript puro de propósito — o
    // navegador o carrega direto, sem passar pelo empacotador.
    files: ['apps/morador/public/sw.js'],
    languageOptions: {
      globals: { self: 'readonly', caches: 'readonly', clients: 'readonly', fetch: 'readonly', Response: 'readonly', Request: 'readonly' },
    },
  },
  // Telas: as regras de hook pegam bug de verdade (dependência esquecida que
  // congela o estado, hook dentro de condição). Erro, não aviso.
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
    },
  },
  {
    // O dado de um condomínio só se lê pelo Banco (com RLS ligado), nunca pelo cliente cru.
    files: ['apps/api/src/modulos/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['@prisma/client', '**/generated/**', '**/gerado/**', 'credenciais/**', 'dados-locais/**'],
          importNames: ['PrismaClient'],
          message: 'Use BancoService (comCondominio / comPlataforma): o cliente cru não aplica o isolamento.',
        }],
      }],
    },
  },
  {
    // NestJS injeta dependências lendo o tipo do construtor em tempo de execução;
    // `import type` apagaria esse valor.
    files: ['apps/api/**/*.ts', 'apps/local/**/*.ts'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
  {
    files: ['**/*.test.ts', '**/scripts/**', '**/prisma/seed.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off', 'no-restricted-imports': 'off' },
  },
);
