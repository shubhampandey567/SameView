import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("./dist/standalone.js", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "cjs", target: "node20",
  external: ["koffi", "playwright", "re2js"],
});
await writeFile(new URL("./dist/standalone.cjs.gz", import.meta.url), gzipSync(outputFiles[0].contents));
