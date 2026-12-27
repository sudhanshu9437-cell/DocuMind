import { defineConfig } from "vitest/config";

// Making and dropping the test database can take several seconds on a busy computer.
export default defineConfig({ test: { hookTimeout: 30_000 } });
