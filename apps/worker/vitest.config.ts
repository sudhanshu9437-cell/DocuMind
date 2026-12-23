import { defineConfig } from "vitest/config";

// Reading real PDFs and photos can take several seconds on a busy computer.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000 } });
