import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
    resolve: {
        // powerbi-visuals-api — лише типи; під час тестів підставляємо значення const enum.
        alias: { "powerbi-visuals-api": fileURLToPath(new URL("./test/pbi-shim.ts", import.meta.url)) },
    },
    test: {
        // Типове середовище — node. jsdom вмикається лише в окремих файлах коментарем @vitest-environment jsdom.
        environment: "node",
        include: ["test/**/*.test.ts"],
        coverage: {
            provider: "v8",
            include: ["src/**/*.ts"],
            reporter: ["text-summary", "text"],
        },
    },
});
