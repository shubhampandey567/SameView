import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { checkShareable, createGuardedSenderContext, exportSpec, parseShareableContract } from "sameview";
import { fixtureConfig } from "../fixtures/configs/oracle-cases.mjs";
import { builds, queueHtml, sentinel } from "../fixtures/oracle-builds/queue.mjs";

const run = promisify(execFile);
const node = process.execPath;
let consumer: string;

beforeAll(async () => {
  consumer = await mkdtemp(join(tmpdir(), "standalone-consumer-"));
  await writeFile(join(consumer, "package.json"), '{"private":true,"type":"module"}');
  await writeFile(join(consumer, "playwright.config.ts"), `
    import { defineConfig } from "@playwright/test";
    export default defineConfig({ testDir: ".", reporter: "line", use: { trace: "on", screenshot: "on", video: "on" } });
  `);
  const npm = process.env.npm_execpath ?? join(dirname(node), "node_modules", "npm", "bin", "npm-cli.js");
  await run(node, [npm, "install", "--no-audit", "--no-fund", "--save-exact",
    "@playwright/test@1.66.0", "playwright@1.66.0", "re2js@2.11.0", "koffi@3.5.0"], { cwd: consumer, timeout: 50_000 });
}, 55_000);

afterAll(async () => {
  if (consumer) await rm(consumer, { recursive: true, force: true });
});

type Mutation = "substitute" | "fixed" | "novel" | "control" | "sender-url" | "recipient-url" | "recipient-query" |
  "redirect-drift" | "redirect-same-tail";
const privateId = "#887766";
const privateControl = "private-live-control";
const privateUrl = sentinel;

async function fixture(queryParity = false) {
  let mutation: Mutation = "substitute";
  let initialized = false;
  const script = await readFile(new URL("../fixtures/oracle-builds/queue.mjs", import.meta.url));
  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://localhost");
    if (url.pathname === "/queue.mjs") {
      response.writeHead(200, { "content-type": "text/javascript" }).end(script);
      return;
    }
    const recipient = url.searchParams.has("assignee");
    if (mutation === "redirect-same-tail") {
      if (url.pathname === "/init-cookie") {
        response.writeHead(302, { location: "/issues?assignee=priya", "set-cookie": "initialized=1; Path=/" }).end();
        return;
      }
      if (recipient && !initialized) {
        initialized = true;
        response.writeHead(302, { location: "/init-cookie" }).end();
        return;
      }
    }
    if (mutation === "redirect-drift" && recipient && !request.headers.cookie && url.searchParams.get("page") === "1") {
      response.writeHead(302, { location: "/issues?assignee=priya", "set-cookie": "initialized=1; Path=/" }).end();
      return;
    }
    const build = mutation === "substitute" ||
      ((mutation === "redirect-drift" || mutation === "redirect-same-tail") && !request.headers.cookie)
      ? builds["deceptive-substitute"]! : builds.fixed!;
    let html = queueHtml("fixed", build, url, false);
    if (queryParity || mutation === "redirect-drift") {
      const query = mutation === "sender-url" ? "&q=a+b" : queryParity ? "&q=a%20b" : "&page=1";
      html = html.replace("<main", `<script>
        const original = history.pushState;
        history.pushState = function(data, title, url) { original.call(this, data, title, String(url) + ${JSON.stringify(query)}); };
      </script><main`);
    }
    if (mutation === "novel" && recipient) html = html.replaceAll("#108", privateId);
    if (mutation === "control" && recipient) html = html.replace("value=\"priya\" selected", `value="${privateControl}" selected`);
    if ((mutation === "recipient-query" || mutation === "recipient-url") && recipient) {
      const raw = "/issues?assignee=priya&q=a+b" + (mutation === "recipient-url" ? "#" + privateUrl : "");
      html = html.replace("<main", `<script>history.replaceState(null, "", ${JSON.stringify(raw)});</script><main`);
    }
    response.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing fixture address");
  const config = parseShareableContract(fixtureConfig("demo-fixed", `http://127.0.0.1:${address.port}`));
  if (queryParity) config.publicSafePolicy.allowQueryParams!.q = ["a b"];
  return {
    config,
    serve(next: Mutation) { mutation = next; },
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}

async function capture(config: Awaited<ReturnType<typeof fixture>>["config"]) {
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await createGuardedSenderContext(browser);
    return await checkShareable(await context.newPage(), config);
  } finally {
    await browser.close();
  }
}

async function runSpec(preload?: string) {
  const env = { ...process.env };
  delete env.NODE_PATH;
  delete env.NODE_OPTIONS;
  delete env.FORCE_COLOR;
  delete env.NO_COLOR;
  if (preload) env.NODE_OPTIONS = `--require="${preload.replaceAll("\\", "/")}"`;
  const cli = join(consumer, "node_modules", "@playwright", "test", "cli.js");
  return run(node, [cli, "test", "--workers=1"], { cwd: consumer, env, timeout: 30_000 })
    .then(value => ({ ...value, code: 0 }), error => {
      if (typeof error.code !== "number" || error.killed) throw error;
      return error as { stdout: string; stderr: string; code: number };
    });
}

async function assertNoRecordings() {
  const results = join(consumer, "test-results");
  expect(await readdir(results)).toEqual([".last-run.json"]);
  expect(await readFile(join(results, ".last-run.json"), "utf8")).not.toMatch(/private-|887766|standalone-stderr/);
  expect(await readFile(join(results, ".last-run.json"), "utf8")).not.toContain(sentinel);
}

test("export-cold-mismatch-fixed-rerun", async () => {
  const app = await fixture(true);
  try {
    app.config.controls[0]!.label = "</script><img src=x onerror=alert(1)>";
    const report = await capture(app.config);
    expect(report.verdict).toBe("MISMATCH");
    const source = exportSpec(report)!;
    expect(source).not.toContain("</script>");
    await writeFile(join(consumer, "regression.spec.ts"), source);

    const regression = await runSpec();
    expect(regression, regression.stdout + regression.stderr).toMatchObject({ code: 1, stderr: "" });
    expect(regression.stdout).toContain('"missingIds":["#108"],"extraIds":["#119"]');
    await assertNoRecordings();

    app.serve("fixed");
    const fixed = await runSpec();
    expect(fixed, fixed.stdout + fixed.stderr).toMatchObject({ code: 0, stderr: "" });
  } finally {
    await app.close();
  }
}, 38_000);

test("standalone suppresses novel IDs and control values with consumer recording enabled", async () => {
  const app = await fixture(true);
  try {
    const source = exportSpec(await capture(app.config))!;
    await writeFile(join(consumer, "regression.spec.ts"), source);
    for (const [mutation, reason, forbidden] of [
      ["novel", "value_mismatch", privateId],
      ["control", "control_mismatch", privateControl],
      ["sender-url", "url_mismatch", "?assignee=priya&q=a+b"],
      ["recipient-url", "url_mismatch", privateUrl],
    ] as const) {
      app.serve(mutation);
      const exit = await runSpec();
      expect(exit).toMatchObject({ code: 1, stderr: "" });
      expect(exit.stdout).toContain(`"reason":"${reason}"`);
      expect(exit.stdout).not.toContain(forbidden);
      expect(exit.stdout).not.toContain(app.config.baseOrigin);
      if (mutation === "novel") expect(exit.stdout).toContain('"missingIds":null,"extraIds":null');
      if (mutation === "control") expect(exit.stdout).toContain('{"key":"assignee","label":"Assignee","matched":false}');
      await assertNoRecordings();
    }
  } finally {
    await app.close();
  }
}, 45_000);

test("same-origin cookie redirect requires successful direct-entry verification after stripping page=1", async () => {
  const app = await fixture();
  try {
    app.serve("redirect-drift");
    app.config.publicSafePolicy.allowQueryParams!.page = ["1"];
    const report = await capture(app.config);
    expect(report).toMatchObject({ verdict: "PASS", exportAvailable: false, exportUnavailableReason: "unallowlisted_url" });
  } finally {
    await app.close();
  }
}, 20_000);

test("a same-origin redirect that returns to the exact sender URL still requires verification", async () => {
  const app = await fixture();
  try {
    app.serve("redirect-same-tail");
    app.config.routePattern = "/issues|/issues\\?.*|/init-cookie";
    const report = await capture(app.config);
    expect(report).toMatchObject({ verdict: "PASS", exportAvailable: false, exportUnavailableReason: "unallowlisted_url" });
    expect(report.requestedUrl).toBe(report.settledUrl);
  } finally {
    await app.close();
  }
}, 20_000);

test("two allowlisted spellings of the same query value withhold export", async () => {
  const app = await fixture(true);
  try {
    app.serve("recipient-query");
    const report = await capture(app.config);
    expect(report).toMatchObject({
      verdict: "PASS", exportAvailable: false, exportUnavailableReason: "unallowlisted_url",
      requestedUrl: app.config.baseOrigin + "/issues?assignee=priya&q=a%20b",
      settledUrl: app.config.baseOrigin + "/issues?assignee=priya&q=a+b",
    });
    expect(exportSpec(report)).toBeNull();
  } finally {
    await app.close();
  }
}, 20_000);

test.each(["timeout", "crash", "oversized"])("standalone %s discards raw stderr and confirms descendant exit", async behavior => {
  const app = await fixture();
  const pidFile = join(consumer, behavior + ".pid");
  const preload = join(consumer, behavior + ".cjs");
  const sentinel = "standalone-stderr-" + behavior;
  let pid = 0;
  try {
    const source = exportSpec(await capture(app.config))!;
    await writeFile(join(consumer, "regression.spec.ts"),
      behavior === "timeout" ? source.replace(/const subprocessTimeoutMs = \d+;/, "const subprocessTimeoutMs = 2500;") : source);
    const workerFault = `
      const descendant = require("node:child_process").spawn(process.execPath,
        ["-e", "setInterval(() => {}, 1000)"], { detached: true, windowsHide: true, stdio: "ignore" });
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(descendant.pid));
      descendant.unref();
      process.stderr.write(${JSON.stringify(sentinel)}, () => {
        ${behavior === "crash" ? 'process.stdout.write(Buffer.from([0, 0])); process.exit(42);' : ""}
        ${behavior === "oversized" ? 'process.stdout.write(Buffer.alloc(1024 * 1024 + 1));' : ""}
        setInterval(() => {}, 1000);
      });
    `;
    await writeFile(preload, `
      const cp = require("node:child_process");
      const fs = require("node:fs");
      const spawn = cp.spawn;
      cp.spawn = (command, args, options) => {
        if (args?.[1] === "supervise" && args[0].endsWith("controller.cjs")) {
          const source = fs.readFileSync(args[0], "utf8");
          fs.writeFileSync(args[0], 'if (process.argv[2] === "run") {\\n' + ${JSON.stringify(workerFault)} +
            '\\n} else {\\n' + source + '\\n}');
        }
        return spawn(command, args, options);
      };
    `);
    const exit = await runSpec(preload);
    expect(exit).toMatchObject({ code: 1, stderr: "" });
    expect(exit.stdout).toContain('"reason":"navigation_failed","expectedCount":null,"actualCount":null');
    expect(exit.stdout + exit.stderr).not.toContain(sentinel);
    pid = Number(await readFile(pidFile, "utf8"));
    expect(pid).toBeGreaterThan(0);
    expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
    await assertNoRecordings();
  } finally {
    pid ||= Number(await readFile(pidFile, "utf8").catch(() => ""));
    if (pid) {
      try { process.kill(pid, "SIGKILL"); } catch { /* Already exited. */ }
    }
    await app.close();
  }
}, 35_000);
