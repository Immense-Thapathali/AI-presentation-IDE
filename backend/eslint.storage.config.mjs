import tseslint from 'typescript-eslint';

export default [{
  files: ['src/**/*.{ts,mjs}'],
  ignores: ['src/core/node-file-system.ts', 'src/core/node-project-store.mjs', 'src/core/project-trust.ts', 'src/documents/pos.ts', 'src/documents/session.ts'],
  languageOptions: {
    parser: tseslint.parser,
  },
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [{
        group: ['node:fs', 'node:fs/**', 'fs', 'fs/**'],
        message: 'Import filesystem APIs only from the core storage modules.',
      }],
    }],
  },
}];
