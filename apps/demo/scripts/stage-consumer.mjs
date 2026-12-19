import { execFileSync, spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = new URL("../../../", import.meta.url);

export async function stageConsumer() {
  const target = resolve(process.env.SAMEVIEW_CONSUMER_DIR || await mkdtemp(join(tmpdir(), "sameview-consumer-")));
  if (!process.env.SAMEVIEW_STAGED_CONSUMER) {
    await mkdir(target, { recursive: true });
    const npmCli = process.env.npm_execpath ?? (process.platform === "win32"
      ? join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js") : undefined);
    const npm = (args, cwd) => execFileSync(npmCli ? process.execPath : "npm",
      npmCli ? [npmCli, ...args] : args,
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    const packs = ["core", "cli"].map(name => JSON.parse(npm(
      ["pack", "--json", "--pack-destination", target], new URL("packages/" + name + "/", repo)))[0].filename);
    await writeFile(join(target, "package.json"), JSON.stringify({ private: true, type: "module" }));
    npm(["install", "--no-audit", "--no-fund", ...packs.map(name => "./" + name), "@playwright/test@1.66.0"], target);
  }
  const require = createRequire(join(target, "package.json"));
  const core = await import(pathToFileURL(require.resolve("sameview")).href);
  const testing = await import(pathToFileURL(require.resolve("sameview/testing")).href);
  if (core.sameview !== "SameView" || typeof core.createGuardedSenderContext !== "function" ||
      typeof testing.withTestingHooks !== "function") throw new Error("Packed API unavailable");
  const binary = join(target, "node_modules", ".bin", "sameview");
  await access(process.platform === "win32" ? binary + ".cmd" : binary);
  const cli = spawnSync(process.execPath, [join(target, "node_modules/@sameview/cli/dist/index.js"), "check"],
    { cwd: target, encoding: "utf8" });
  if (cli.status !== 2 || JSON.parse(cli.stdout).verdict !== "INCOMPLETE") throw new Error("Packed CLI unavailable");
  return { target, core, chromium: require("playwright").chromium };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await stageConsumer();
