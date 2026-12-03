// ESLint for the React app, the cloud, the hub, the Windows shell, tests and scripts (workplan step 17).
//   npm run lint        (CI runs it on every push and pull request: .github/workflows/build.yml)
// archive/ (the retired Flutter app and its tooling) is not linted: it is kept only for reference.
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const unused = ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_' }];
// an empty catch is a deliberate "best effort, carry on" here (with a comment saying why); other empty blocks are not
const base = { 'no-unused-vars': unused, 'no-empty': ['error', { allowEmptyCatch: true }] };

export default [
  { ignores: ['dist/**', 'release/**', 'android/**', 'archive/**', 'node_modules/**', 'tests/.state/**', 'tests/.output/**', '.output/**', 'server/hub-core.mjs', 'electron/*.cjs', 'rebuild/app-shell/**', 'rebuild/dist-app/**', 'rebuild/dist/**', 'rebuild/node_modules/**', 'rebuild/shots/**', 'hub-data/**', '.harness*/**', 'site/**', 'out/**', 'website/**'] },
  js.configs.recommended,
  {
    // the app (browser, Electron renderer, Android WebView)
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...base,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // the app in TypeScript (3 Dec 2026): the same rules as its JavaScript, read by the TypeScript parser
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks, '@typescript-eslint': tseslint.plugin },
    rules: {
      ...base,
      // TypeScript checks names and types itself (npm run typecheck); the TS-aware rule replaces the JS one
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': unused,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // the cloud (Cloudflare Worker, also run by the hub in Node) and Cloudflare Pages functions
    files: ['worker/**/*.js', 'functions/**/*.js'],
    // WebSocketPair and the auto-response pair are Cloudflare's own (worker/live.ts)
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.worker, ...globals.serviceworker, WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly' } },
    rules: base,
  },
  {
    // the cloud in TypeScript (3 Dec 2026): the same rules, read by the TypeScript parser
    files: ['worker/**/*.ts'],
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.worker, ...globals.serviceworker } },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { ...base, 'no-undef': 'off', 'no-unused-vars': 'off', '@typescript-eslint/no-unused-vars': unused },
  },
  {
    // Node: the hub, tests, scripts, tools, build config
    files: ['server/**/*.{js,mjs}', 'tests/**/*.mjs', 'scripts/**/*.mjs', 'tools/**/*.{js,mjs}', 'relay/**/*.mjs', 'worker/test-harness.mjs', '*.js', '*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
    rules: base,
  },
  {
    // the rebuild's engine (ADR-0003): its build scripts run in Node, its two swapped files in the page and a worker
    files: ['rebuild/engine/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
    rules: base,
  },
  {
    files: ['rebuild/engine/storage.js', 'rebuild/engine/snapshot.worker.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser, ...globals.worker } },
    rules: base,
  },
  {
    // the Windows shell in TypeScript (electron/*.cts, CommonJS); the .cjs Electron loads are built from it
    files: ['electron/*.cts'],
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node } },
    plugins: { '@typescript-eslint': tseslint.plugin },
    // TypeScript checks names and redeclarations itself (each .cts file is its own module)
    rules: { ...base, 'no-undef': 'off', 'no-redeclare': 'off', 'no-unused-vars': 'off', '@typescript-eslint/no-unused-vars': unused },
  },
  {
    // the Windows shell and other CommonJS files
    files: ['**/*.cjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node } },
    rules: base,
  },
  {
    // the service worker and the browser-side snippets
    files: ['public/sw.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.serviceworker } },
  },
  {
    // tests drive pages through puppeteer: code inside page.evaluate() runs in the browser
    files: ['tests/**/*.mjs', 'tools/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    // tests unpack [status, body] pairs and keep the shape even when one check only reads one of them
    rules: { 'no-useless-assignment': 'off' },
  },
  {
    // pasted into the old system's browser console: its page provides $ and Livewire, the snippets' own helpers the rest
    files: ['tools/rxtera/browser-snippets.js'],
    languageOptions: { sourceType: 'script', globals: { RX: 'writable', rxSend: 'readonly', rxSleep: 'readonly', $: 'readonly', Livewire: 'readonly' } },
  },
];
