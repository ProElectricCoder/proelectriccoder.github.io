// Catches the mistakes that only show up at runtime in a no-build codebase: undefined names, duplicate keys,
// unreachable code. Run with:  npm run lint
import globals from 'globals';
export default [
  { ignores: ['js/vendor/**'] },
  {
    files: ['js/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.browser, saveAs: 'readonly', marked: 'readonly', hljs: 'readonly', JSZip: 'readonly', Babel: 'readonly', prettier: 'readonly', prettierPlugins: 'readonly' } },
    rules: { 'no-undef': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-redeclare': 'error', 'no-const-assign': 'error', 'no-import-assign': 'error', 'no-self-assign': 'error', 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }] },
  },
];
