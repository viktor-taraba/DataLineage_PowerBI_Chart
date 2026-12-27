import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** Заміри: npm run bench (не входять у npm test). Результати — bench/out/results.json. */
export default defineConfig({
    resolve: {
        alias: { "powerbi-visuals-api": fileURLToPath(new URL("./test/pbi-shim.ts", import.meta.url)) },
    },
    test: { environment: "node", include: ["bench/**/*.bench.ts"], testTimeout: 300000, fileParallelism: false },
});
