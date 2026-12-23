import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/.next/**", "**/.turbo/**", "**/next-env.d.ts"] },
  ...tseslint.configs.recommended,
  {
    // Only packages/config may read the environment (brief section 10).
    files: [
      "apps/*/src/**/*.ts",
      "apps/web/{app,components,lib}/**/*.{ts,tsx}",
      "packages/*/src/**/*.ts",
    ],
    ignores: ["packages/config/**"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "process", property: "env", message: "Read settings through @documind/config." },
      ],
    },
  },
);
