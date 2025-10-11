import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    root: __dirname,
    environment: "jsdom",
    globals: true,
  include: ["tests/ui/**/*.test.js"],
    css: false,
  },
});