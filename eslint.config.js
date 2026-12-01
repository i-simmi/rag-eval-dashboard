// ESLint flat config: TypeScript rules everywhere, React hook rules for the dashboard.
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "docs/**", "tools/**", "runs/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-console": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // The CLI and the mock target print to the terminal on purpose; a console call there is fine.
    files: ["apps/cli/**", "apps/mock-target/**", "apps/api/src/server.ts"],
    rules: { "no-console": "off" },
  },
);
