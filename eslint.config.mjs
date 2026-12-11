// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/prisma/migrations/**', '**/generated/**', '**/gerado/**', 'credenciais/**', 'dados-locais/**', '**/.venv/**', '**/__pycache__/**'] },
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
  { files: ['**/*.ts'], rules: { 'no-undef': 'off' } },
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
