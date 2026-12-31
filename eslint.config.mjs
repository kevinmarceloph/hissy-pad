// One job: React's two hooks rules, over every package and app. Types are tsc's and the
// style is the code's own; this only catches a hook called where it may not be, and an
// effect or memo that reads a value it does not name.
import tseslint from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.expo/**', '**/coverage/**', 'apps/mac/**', 'apps/chrome/**', 'supabase/**', 'apps/mobile/targets/**', 'apps/mobile/native/**', 'apps/mobile/plugins/**', 'apps/mobile/android/**', 'apps/mobile/ios/**'] },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': hooks, '@typescript-eslint': tseslint.plugin },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
]
