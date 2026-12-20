import { readFileSync } from "node:fs";
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "artifacts/**",
      // Lint feature scripts in the closure that supplies their shared bindings.
      "src/webview/ui/features/*.js",
      "src/webview/ui/components/*.js",
      "dist/**",
      "eslint.config.mjs",
      "node_modules/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    ...tseslint.configs.disableTypeChecked,
    files: ["**/*.mjs", "src/webview/ui/**/*.js"],
  },
  {
    files: ["src/webview/ui/main.js"],
    processor: {
      preprocess(source) {
        return [
          source.replace(/\/\* @slot (\w+)Script \*\//gu, (_, feature) =>
            readFileSync(
              new URL(
                "./src/webview/ui/" +
                  (feature === "buttons" ? "components/" : "features/") +
                  feature +
                  ".js",
                import.meta.url,
              ),
              "utf8",
            ),
          ),
        ];
      },
      postprocess: ([messages]) => messages,
    },
    languageOptions: {
      globals: Object.fromEntries(
        [
          "DEFAULT_JIRA_BOARD_JQL",
          "acquireVsCodeApi",
          "window",
          "document",
          "DOMParser",
          "Node",
          "Element",
          "MutationObserver",
          "URL",
          "clearTimeout",
          "setTimeout",
        ].map((name) => [name, "readonly"]),
      ),
    },
    rules: {
      "@typescript-eslint/no-unused-expressions": [
        "error",
        { allowTernary: true },
      ],
    },
  },
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-floating-promises": "error",
    },
  },
);
