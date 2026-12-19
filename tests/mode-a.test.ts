import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { expect, test, vi } from "vitest";
import { fixtureConfig, oracleCases } from "../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../fixtures/oracle-builds/server.mjs";
import * as api from "sameview";
import { performance } from "node:perf_hooks";
import { raceWithDeadline, DeadlineExpired } from "../packages/core/src/deadline.js";
import { Readable } from "node:stream";

const run = promisify(execFile);
const cliFixtureRoot = process.env.SAMEVIEW_TRUSTED_TEST_ROOT ?? process.cwd();
const missingTrustedVolume = process.platform === "win32" && !process.env.SAMEVIEW_TRUSTED_TEST_ROOT;

test("offline demo verifies each pinned variant and reports its verdict, control and chip", async () => {
  const { stdout, stderr } = await run(process.execPath, ["packages/cli/dist/index.js", "demo"], { timeout: 45_000 });
  expect(stderr).toBe("");
  const { variants } = JSON.parse(stdout);
  expect(variants.map(({ id, report }: { id: string; report: api.PassReportV1 | api.MismatchReportV1 }) => [
    id, report.verdict, report.controlDiffs.map(control => control.recipientValue),
    report.idDiff.recipientIds, report.idDiff.orderMismatch,
    Object.hasOwn(report, "reloadDiagnostic") ? report.reloadDiagnostic : null,
  ])).toEqual([
    ["demo-fixed", "PASS", ["priya", "Priya"], ["#104", "#108"], false, null],
    ["demo-broken", "MISMATCH", ["anyone", "Anyone"], ["#102", "#104", "#108", "#111", "#114", "#119", "#122"], false, null],
    ["demo-deceptive-substitute", "MISMATCH", ["priya", "Priya"], ["#104", "#119"], false, null],
    ["order-swap", "MISMATCH", ["priya", "Priya"], ["#108", "#104"], true, null],
    ["storage-illusion", "MISMATCH", ["anyone", "Anyone"], ["#102", "#104", "#108", "#111", "#114", "#119", "#122"], false,
      { reloadVerdict: "PASS", storageIllusionSuspected: true }],
  ]);
}, 50_000);

test.each(["crash", "timeout"])("offline demo suppresses child %s stderr and confirms descendant exit", async behavior => {
  const directory = await mkdtemp(join(tmpdir(), "sameview-demo-"));
  const pidFile = join(directory, "child.pid");
  const preload = join(directory, "inject-worker.mjs");
  const nestedWorker = `
    const { spawn } = require("node:child_process");
    const { writeFileSync } = require("node:fs");
    process.stdin.resume();
    process.stdin.once("end", () => {
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
        detached: true, stdio: "ignore", windowsHide: true,
      });
      writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
      child.unref();
      setInterval(() => {}, 1000);
    });
  `;
  const workerUrl = new URL("../packages/core/dist/replay.js", import.meta.url).href;
  const script = `
    import { existsSync } from "node:fs";
    import { encodeReplayFrame, readReplayFrame, runReplayWorker } from ${JSON.stringify(workerUrl)};
    await readReplayFrame(process.stdin);
    process.stderr.write("offline-demo-private-stderr");
    const nested = runReplayWorker(["-e", ${JSON.stringify(nestedWorker)}], encodeReplayFrame(null), 60000);
    if (${JSON.stringify(behavior)} === "crash") {
      const crash = setInterval(() => {
        if (existsSync(${JSON.stringify(pidFile)})) process.exit(42);
      }, 10);
      await nested.finally(() => clearInterval(crash));
    } else {
      await nested;
    }
  `;
  let pid: number | undefined;
  try {
    await writeFile(preload, `
      import childProcess from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      const spawn = childProcess.spawn;
      childProcess.spawn = (command, args, options) => args[1]?.endsWith("demoWorker.js")
        ? spawn(command, [args[0], "--input-type=module", "-e", ${JSON.stringify(script)}], options)
        : spawn(command, args, options);
      syncBuiltinESMExports();
    `);
    const result = await run(process.execPath, ["--import", pathToFileURL(preload).href, "packages/cli/dist/index.js", "demo"], { timeout: 52_000 })
      .then(value => ({ ...value, code: 0 }), error => error as { stdout: string; stderr: string; code: number });
    expect(result.code).toBe(2);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({ verdict: "INCOMPLETE", reasonCode: "navigation_failed" });
    pid = Number(await readFile(pidFile, "utf8"));
    expect(() => process.kill(pid!, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
  } finally {
    pid ??= Number(await readFile(pidFile, "utf8").catch(() => ""));
    if (pid) {
      try { process.kill(pid, "SIGKILL"); } catch { /* Already exited. */ }
    }
    await rm(directory, { recursive: true, force: true });
  }
}, 55_000);

test.skipIf(missingTrustedVolume).each([
  ["demo-fixed", 0, "PASS", [], [], false],
  ["demo-broken", 1, "MISMATCH", [], ["#102", "#111", "#114", "#119", "#122"], false],
  ["demo-deceptive-substitute", 1, "MISMATCH", ["#108"], ["#119"], false],
  ["order-swap", 1, "MISMATCH", [], [], true],
] as const)("sameview check %s", async (id, code, verdict, missingIds, extraIds, orderMismatch) => {
  const server = await startFixtureServer({ port: 0, build: oracleCases[id].build });
  const directory = await mkdtemp(join(cliFixtureRoot, "sameview-mode-a-"));
  try {
    const config = join(directory, id + ".json");
    await writeFile(config, JSON.stringify(fixtureConfig(id, server.origin)));
    const result = await run(process.execPath, ["packages/cli/dist/index.js", "check", config], {
      timeout: 20_000,
    }).then(value => ({ ...value, code: 0 }), (error: unknown) => {
      return error as { stdout: string; stderr: string; code: number };
    });
    expect(result.stderr).toBe("");
    expect(result.code).toBe(code);
    const recipientValue = id === "demo-broken" ? "anyone" : "priya";
    expect(api.parseCliCheckOutputV1(JSON.parse(result.stdout))).toMatchObject({
      verdict,
      controlDiffs: [{ label: "Assignee", senderValue: "priya", recipientValue, matched: recipientValue === "priya" }],
      idDiff: { senderCount: 2, recipientCount: id === "demo-broken" ? 7 : 2, missingIds, extraIds, orderMismatch },
    });
  } finally {
    await Promise.all([server.close(), rm(directory, { recursive: true, force: true })]);
  }
}, 25_000);

test.skipIf(missingTrustedVolume)("sameview check blocks a cross-origin redirect during recipient replay", async () => {
  const id = "redirect-multihop-blocked";
  const server = await startFixtureServer({ port: 0, build: oracleCases[id].build });
  const directory = await mkdtemp(join(cliFixtureRoot, "sameview-mode-a-"));
  try {
    const config = join(directory, id + ".json");
    await writeFile(config, JSON.stringify(fixtureConfig(id, server.origin)));
    await expect(run(process.execPath, ["packages/cli/dist/index.js", "check", config], { timeout: 20_000 }))
      .rejects.toMatchObject({
        code: 2,
        stderr: "",
        stdout: expect.stringContaining('"reasonCode":"wrong_route"'),
      });
    expect(server.requests.filter(({ path }) => path === "/start" || path === "/hop1")
      .map(({ path, status }) => [path, status])).toEqual([["/start", 302], ["/hop1", 302]]);
    expect(server.secondRequests).toEqual([]);
  } finally {
    await Promise.all([server.close(), rm(directory, { recursive: true, force: true })]);
  }
}, 25_000);

test("detects an order change among surviving IDs when other rows are replaced", () => {
  expect(api.compareIds(["#104", "#108", "#111"], ["#111", "#104", "#122"])).toMatchObject({
    missingIds: ["#108"], extraIds: ["#122"], orderMismatch: true,
  });
});

test("a valid-origin setup connection failure is navigation_failed", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  await server.close();
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    await expect(api.checkShareable(await context.newPage(), fixtureConfig("demo-fixed", server.origin)))
      .rejects.toMatchObject({ reasonCode: "navigation_failed" });
  } finally {
    await browser.close();
  }
}, 10_000);

test("credentialed sender replays once with a settled anonymous 401 and no inherited identity", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser, {
      httpCredentials: { username: "sender", password: "sameview" },
      extraHTTPHeaders: { "x-sameview-parent": "1" },
    });
    await context.addCookies([{ name: "sameview-sender", value: "1", url: server.origin }]);
    await expect(api.checkShareable(await context.newPage(), fixtureConfig("isolation-http-401", server.origin)))
      .rejects.toMatchObject({ reasonCode: "missing_route_container" });
    expect(server.requests.filter(({ path, search }) => path === "/isolation-http-401" && search.includes("assignee")))
      .toEqual([expect.objectContaining({ authorization: false, cookie: false, parentHeader: false, status: 401 })]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 15_000);

test.each(["fulfill", "reject"])("discards operations that %s after the monotonic deadline before the timer runs", async behavior => {
  const deadline = performance.now() + 5;
  await expect(raceWithDeadline(Promise.resolve().then(() => {
    while (performance.now() < deadline) { /* Keep the timer callback queued. */ }
    if (behavior === "reject") throw new Error("Late rejection");
    return "late value";
  }), deadline)).rejects.toBeInstanceOf(DeadlineExpired);
});

test("concurrent hook scopes keep separate evaluation counts and reset locks", async () => {
  const { resetTestingHooks, takeModeAEvalDelay, withTestingHooks } = await import("../packages/core/dist/testing.js");
  await Promise.all((["fulfill", "reject"] as const).map(settleBehavior =>
    withTestingHooks({ modeAEvalDelayOnce: { callIndex: 2, delayMs: 400, settleBehavior } }, async () => {
      expect(takeModeAEvalDelay()).toBeUndefined();
      await Promise.resolve();
      expect(takeModeAEvalDelay()).toEqual({ callIndex: 2, delayMs: 400, settleBehavior });
      resetTestingHooks();
      expect(takeModeAEvalDelay()).toBeUndefined();
      expect(() => withTestingHooks({}, () => {})).toThrow("SameView testing hooks cannot be nested.");
    })));
  expect(() => withTestingHooks({}, () => {})).not.toThrow();
});

test("keeps the CDP guard ahead of a cross-origin redirect", async () => {
  const server = await startFixtureServer({ port: 0, build: "redirect-multihop-blocked" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const config = fixtureConfig("redirect-multihop-blocked", server.origin);
    config.setup.relativeUrl = "/start";
    await expect(api.checkShareable(await context.newPage(), config)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
    expect(server.requests.map(({ path }) => path)).toEqual(expect.arrayContaining(["/start", "/hop1"]));
    expect(server.secondRequests).toEqual([]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 10_000);

test("rejects both a route-tainted guarded page and an unregistered sender before setup", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const page = await context.newPage();
    await page.route("**/*", route => route.continue());
    await page.unrouteAll();
    const unregistered = await browser.newPage({ serviceWorkers: "block" });
    for (const sender of [page, unregistered]) {
      await expect(api.checkShareable(sender, fixtureConfig("demo-fixed", server.origin)))
        .rejects.toMatchObject({ reasonCode: "invalid_contract" });
    }
    expect(server.requests).toEqual([]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 10_000);

test("rejects a sender that registers a route between snapshots and comparison", async () => {
  const { withTestingHooks } = await import("sameview/testing");
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const page = await context.newPage();
    await expect(withTestingHooks({ onBeforeRecipientReplay: async () => {
      await context.route("**/*", route => route.continue());
    } }, () => api.checkShareable(page, fixtureConfig("demo-fixed", server.origin))))
      .rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await browser.close();
    await server.close();
  }
}, 10_000);

test("a caller can navigate after retirement and start a second Mode A check on the same page", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const page = await context.newPage();
    const contract = fixtureConfig("demo-fixed", server.origin);
    await expect(api.checkShareable(page, contract)).resolves.toMatchObject({ verdict: "PASS" });
    await page.goto(server.secondOrigin + "/issues");
    expect(page.url()).toBe(server.secondOrigin + "/issues");
    await expect(api.checkShareable(page, contract)).resolves.toMatchObject({ verdict: "PASS" });
  } finally {
    await browser.close();
    await server.close();
  }
}, 15_000);

test("closing the sender during the runtime snapshot wins over the deadline", async () => {
  const { withTestingHooks } = await import("sameview/testing");
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const page = await context.newPage();
    const config = fixtureConfig("demo-fixed", server.origin);
    config.readiness.timeoutMs = 1_000;
    await Promise.all([
      page.waitForURL(url => url.searchParams.get("assignee") === "priya", { waitUntil: "commit", timeout: 2_000 })
        .then(() => page.close()),
      expect(withTestingHooks({ modeAEvalDelayOnce: { callIndex: 1, delayMs: 1_200, settleBehavior: "fulfill" } },
        () => api.checkShareable(page, config))).rejects.toMatchObject({ reasonCode: "page_closed" }),
    ]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 10_000);

test("rejects truncated and oversized replay IPC before parsing a result", async () => {
  const { encodeReplayFrame, readReplayFrame } = await import("../packages/core/src/replay.js");
  const frame = encodeReplayFrame({ reasonCode: "page_closed" });
  await expect(readReplayFrame(Readable.from([frame.subarray(0, 2), frame.subarray(2)])))
    .resolves.toEqual({ reasonCode: "page_closed" });
  await expect(readReplayFrame(Readable.from([frame.subarray(0, -1)]))).rejects.toMatchObject({ reasonCode: "navigation_failed" });
  await expect(readReplayFrame(Readable.from([Buffer.alloc(1024 * 1024 + 5)]))).rejects.toMatchObject({ reasonCode: "navigation_failed" });
});

test.each(["crash", "timeout"])("sanitizes replay subprocess %s output", async behavior => {
  const replay = await import("../packages/core/dist/replay.js");
  const script = behavior === "crash"
    ? 'process.stderr.write("replay-stderr-sentinel"); process.exitCode = 42;'
    : 'process.stderr.write("replay-stderr-sentinel"); setInterval(() => {}, 1000);';
  const result = replay.runReplayWorker(["-e", script], replay.encodeReplayFrame({}), behavior === "crash" ? 2_000 : 250);
  await expect(result).rejects.toMatchObject({ reasonCode: "navigation_failed" });
  await expect(result).rejects.not.toThrow("replay-stderr-sentinel");
});

test("nested replay workers retain the outer supervisor's process scope", async () => {
  const workerUrl = new URL("../packages/core/dist/replay.js", import.meta.url).href;
  const { encodeReplayFrame, runReplayWorker } = await import("../packages/core/dist/replay.js");
  const outer = `
    const { encodeReplayFrame, readReplayFrame, runReplayWorker } = await import(${JSON.stringify(workerUrl)});
    await readReplayFrame(process.stdin);
    const parentScope = process.env.SAMEVIEW_CHILD_RUN_ID;
    const inner = \`
      const { encodeReplayFrame, readReplayFrame } = await import(${JSON.stringify(workerUrl)});
      await readReplayFrame(process.stdin);
      process.stdout.write(encodeReplayFrame(process.env.SAMEVIEW_CHILD_RUN_ID));
    \`;
    const childScope = await runReplayWorker(["--input-type=module", "-e", inner], encodeReplayFrame(null), 3000);
    process.stdout.write(encodeReplayFrame(childScope.startsWith(parentScope + ":")));
  `;
  await expect(runReplayWorker(["--input-type=module", "-e", outer], encodeReplayFrame(null), 5_000)).resolves.toBe(true);
}, 8_000);

test.each(["crash", "timeout", "invalid IPC", "abort"])("confirms replay descendants exit after %s", async behavior => {
  const { encodeReplayFrame, runReplayWorker } = await import("../packages/core/dist/replay.js");
  const directory = await mkdtemp(join(tmpdir(), "sameview-replay-"));
  const pidFile = join(directory, "child.pid");
  const script = `
    const { spawn } = require("node:child_process");
    const { writeFileSync } = require("node:fs");
    process.stdin.on("data", () => {});
    process.stdin.on("end", () => {
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 7000)"], {
        detached: true, stdio: "ignore", windowsHide: true,
      });
      writeFileSync(process.argv[1], String(child.pid));
      child.unref();
      if (process.argv[2] === "crash") process.exitCode = 42;
      else if (process.argv[2] === "invalid IPC") process.stdout.write("invalid");
      else setInterval(() => {}, 1000);
    });
  `;
  let pid: number | undefined;
  try {
    const controller = new AbortController();
    const outcome = expect(runReplayWorker(["-e", script, pidFile, behavior], encodeReplayFrame({}), 2_000, controller.signal))
      .rejects.toMatchObject({ reasonCode: behavior === "abort" ? "page_closed" : "navigation_failed" });
    if (behavior === "abort") {
      await vi.waitFor(() => readFile(pidFile, "utf8"));
      controller.abort();
    }
    await outcome;
    pid = Number(await readFile(pidFile, "utf8"));
    expect(() => process.kill(pid!, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
  } finally {
    if (pid) {
      try { process.kill(pid, "SIGKILL"); } catch { /* Already exited. */ }
    }
    await rm(directory, { recursive: true, force: true });
  }
}, 10_000);

test.each([
  ["within bounds", "login", "access_required"],
  ["over the limit", "login" + "x".repeat(4_096), "wrong_route"],
])("classifies a login fragment %s", async (_label, fragment, reasonCode) => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const page = await context.newPage();
    await page.addInitScript(value => {
      document.addEventListener("change", () => { location.hash = value; });
    }, fragment);
    const contract = fixtureConfig("demo-fixed", server.origin);
    contract.publicSafePolicy.hashLoginPattern = "login";
    await expect(api.checkShareable(page, contract)).rejects.toMatchObject({ reasonCode });
  } finally {
    await browser.close();
    await server.close();
  }
}, 10_000);

test("native setup fill rejects a file input before attempting an action", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await api.createGuardedSenderContext(browser);
    const page = await context.newPage();
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const input = document.createElement("input");
        input.type = "file";
        input.dataset.testid = "file-target";
        document.body.append(input);
      });
    });
    const contract = fixtureConfig("demo-fixed", server.origin);
    contract.controls[0] = { id: "assignee", label: "File", type: "input", locator: { kind: "testId", value: "file-target" } };
    contract.setup.actions[0] = { kind: "fill", targetControlId: "assignee", value: "file.txt" };
    await expect(api.checkShareable(page, contract)).rejects.toMatchObject({ reasonCode: "action_failed" });
  } finally {
    await browser.close();
    await server.close();
  }
}, 10_000);
