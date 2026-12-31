// eslint.config.js
// Self-contained flat ESLint 9 config (uses built-in rules without uninstalled React plugins).
export default [
  { ignores: ["dist/**", "android/**", "node_modules/**"] },
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      "no-unused-vars": "off", // JSX component usages require eslint-plugin-react
      "no-undef": "off",
      "no-constant-condition": "warn",
      "no-debugger": "error",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "warn",
      "eqeqeq": ["warn", "smart"],
    },
  },
];
