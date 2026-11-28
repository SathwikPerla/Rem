// ESLint flat config. The rule that matters most here is the second block: request handlers must not import the raw database
// client, so a query can never skip the tenant filter (PRODUCT_PLAN 11.3). Handlers get repo(ctx) from server/tenant.ts.
import Module, { createRequire } from 'node:module';

// typescript-eslint needs the TypeScript compiler API, which TypeScript 7 (the native compiler) does not ship. @typescript/typescript6
// does, so it answers `require('typescript')` for the linter only. `tsc` (typecheck) still uses TypeScript 7.
const require = createRequire(import.meta.url);
const ts6 = require('@typescript/typescript6');
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'typescript' ? ts6 : load.call(this, request, ...rest);
};

const { default: js } = await import('@eslint/js');
const { default: tseslint } = await import('typescript-eslint');

export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**', 'public/sw.js', 'server/generated/**', 'docs/**', '**/*.tsbuildinfo'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // The text sanitizers strip control characters on purpose (\x00-\x1f).
      'no-control-regex': 'off',
    },
  },
  {
    // Route and handler files: no raw database access. Use repo(ctx) (tenant-scoped) and the service modules.
    files: ['server/http/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/db', '**/db.ts'], message: 'Route files must not import the raw db. Use repo(ctx) from ../tenant (tenant-scoped) or a service module.' },
            { group: ['**/generated/**', '@prisma/**', 'pg'], allowTypeImports: true, message: 'Route files must not create or import a database client (types are fine).' },
          ],
        },
      ],
      // import('../db') would slip past no-restricted-imports, so dynamic imports are not allowed in route files at all.
      'no-restricted-syntax': ['error', { selector: 'ImportExpression', message: 'Route files must not use dynamic import(): it bypasses the import restrictions.' }],
    },
  },
  {
    // The super admin console has no decrypt path and no patient-data module (PRODUCT_PLAN 3.2, 9). Admin code may not import them.
    // (Admin routes under server/http/admin also keep the route-file bans, because this block replaces the one above for them.)
    files: ['server/admin/**/*.ts', 'server/http/admin/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/crypto'], importNames: ['decrypt'], message: 'Admin code has no decrypt path.' },
            { group: ['**/people', '**/helpers', '**/patients', '**/patientDetail', '**/records', '**/messaging', '**/inbox', '**/bot/**', '**/identity', '**/tenant'], message: 'The admin console must not touch patient-data modules.' },
          ],
        },
      ],
    },
  },
  {
    files: ['server/http/admin/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/db', '**/db.ts'], message: 'Admin routes use the service modules in server/admin, not the raw db.' },
            { group: ['**/generated/**', '@prisma/**', 'pg'], allowTypeImports: true, message: 'Route files must not create or import a database client (types are fine).' },
            { group: ['**/crypto'], importNames: ['decrypt'], message: 'Admin code has no decrypt path.' },
            { group: ['**/people', '**/helpers', '**/patients', '**/patientDetail', '**/records', '**/messaging', '**/inbox', '**/bot/**', '**/identity', '**/tenant'], message: 'The admin console must not touch patient-data modules.' },
          ],
        },
      ],
    },
  },
  {
    // Server code logs through server/log.ts, which redacts phone numbers, names and message text.
    files: ['server/**/*.ts'],
    ignores: ['server/log.ts', 'server/scripts/**', 'server/**/*.test.ts', 'server/test/**'],
    rules: { 'no-console': 'error' },
  },
);
