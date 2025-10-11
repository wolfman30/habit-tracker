import { startVitest } from "vitest/node";

async function main() {
  const argv = process.argv.slice(2);
  const ctx = await startVitest("test", argv.length > 0 ? argv : undefined, {
    run: true,
    config: "vitest.config.ts",
  });

  if (ctx) {
    await ctx.close();
    const failed = ctx.vitest?.state.getCount?.("fail") ?? 0;
    if (failed > 0) {
      process.exitCode = 1;
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
