import { defineConfig } from "vite";
export default defineConfig({ build: { target: "es2022", outDir: "dist-p0", rollupOptions: { input: "p0/worker-test.html" } }, worker: { format: "es" } });
