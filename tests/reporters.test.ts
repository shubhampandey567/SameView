import { expect, test } from "vitest";
import { chromium } from "playwright";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import * as api from "sameview";
import { fixtureConfig } from "../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../fixtures/oracle-builds/server.mjs";
import * as urls from "../packages/core/src/publicUrl.js";
import { marked } from "marked";
import { assignPublicControlKeys } from "../packages/core/src/reporters.js";
import { sentinel } from "../fixtures/oracle-builds/queue.mjs";

test("literal reservation precedes fallbacks and overlong approved labels are opaque", () => {
  const config = api.parseShareableContract(fixtureConfig("demo-fixed", "https://example.test"));
  const [control] = config.controls;
  const denied = (value: string) => api.matchesDenyPatterns([api.compilePolicyRegex("denied")], value);
  const keys = assignPublicControlKeys([
    { ...control!, id: "denied-id", label: "First" },
    { ...control!, id: "control-1", label: "Visible" },
    { ...control!, id: "too-long", label: "a".repeat(4097) },
  ], denied);
  expect([...keys.values()]).toEqual([
    { key: "control-2", label: "control-2", literal: false },
    { key: "control-1", label: "Visible", literal: true },
    { key: "control-3", label: "control-3", literal: false },
  ]);
});

test("denied label cannot reserve a public key or suppress an independently approved value", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const config = api.parseShareableContract(fixtureConfig("demo-fixed", server.origin));
    config.controls[0]!.label = "private label";
    config.publicSafePolicy.denyPatterns = ["private", "^control-1$"];
    const sender = await api.createGuardedSenderContext(browser);
    const report = await api.checkShareable(await sender.newPage(), config);
    expect(report.controlDiffs?.[0]).toMatchObject({
      controlKey: "control-1", label: "control-1", senderValue: "priya", recipientValue: "priya",
    });
  } finally {
    await browser.close();
    await server.close();
  }
}, 20_000);

test("failed Sentinel Playwright run keeps logs and result metadata free of private data", async () => {
  const directory = await mkdtemp(join(tmpdir(), "playwright-sentinel-"));
  try {
    const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
    const env: NodeJS.ProcessEnv = { ...process.env, SAMEVIEW_SENTINEL_FAIL: "1" };
    delete env.FORCE_COLOR;
    delete env.NO_COLOR;
    const result = await promisify(execFile)(process.execPath, [
      cli, "test", "--project=sentinel", "sentinel.spec.ts", "--output", directory, "--reporter=line",
    ], { env, timeout: 20_000 })
      .then(value => ({ ...value, code: 0 }), error => error as { stdout: string; stderr: string; code: number });
    expect(result.stdout, result.stdout + result.stderr).toContain("SameViewAssertionError: SameView found a fidelity mismatch.");
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).not.toContain(sentinel);
    expect(await readdir(directory)).toEqual([".last-run.json"]);
    const metadata = await readFile(join(directory, ".last-run.json"), "utf8");
    expect(JSON.parse(metadata)).toMatchObject({ status: "failed", failedTests: [expect.any(String)] });
    expect(metadata).not.toContain(sentinel);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 25_000);

test.each([true, false])("partial ID approval suppresses every array with publishableCount=%s", async counts => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const config = api.parseShareableContract(fixtureConfig("demo-fixed", server.origin));
    delete config.controls[0]!.publishable;
    config.results.publishableCount = counts;
    config.results.publishableIds = { mode: "exact", allowedIds: ["#104"] };
    const sender = await api.createGuardedSenderContext(browser);
    const report = await api.checkShareable(await sender.newPage(), config);
    expect(report).toMatchObject({ verdict: "PASS", exportAvailable: false,
      exportUnavailableReason: "non_publishable_export_data",
      controlDiffs: [{ controlKey: "assignee", label: "Assignee", senderValue: "[REDACTED]", recipientValue: "[REDACTED]" }],
      idDiff: {
        senderCount: counts ? 2 : null, recipientCount: counts ? 2 : null, missingCount: counts ? 0 : null,
        extraCount: counts ? 0 : null, orderMismatch: counts ? false : null,
        senderIds: null, recipientIds: null, missingIds: null, extraIds: null,
      },
      redactedFields: ["assignee", "idDiff"],
    });
  } finally {
    await browser.close();
    await server.close();
  }
}, 20_000);

test("benign page=1 can be projected after a matching clean verification replay", async () => {
  const server = await startFixtureServer({ port: 0, build: "url-benign-page1" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const config = api.parseShareableContract(fixtureConfig("url-benign-page1", server.origin));
    const sender = await api.createGuardedSenderContext(browser);
    const report = await api.checkShareable(await sender.newPage(), config);
    expect(report).toMatchObject({ verdict: "PASS", exportAvailable: true,
      requestedUrl: server.origin + "/issues?assignee=priya&page=1",
      settledUrl: server.origin + "/issues?assignee=priya",
    });
    expect(api.getExportedSpecPayload(report)?.runtimeDestinationPolicy.approvedReplayUrl).toBe(report.settledUrl);
    expect(server.requests.filter(entry => entry.search === "?assignee=priya")).toHaveLength(2);
  } finally {
    await browser.close();
    await server.close();
  }
}, 20_000);

test("planning an export rechecks the route grammar after stripping page=1", async () => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const config = api.parseShareableContract(fixtureConfig("url-benign-page1", server.origin));
    config.setup.relativeUrl = "/issues?page=1";
    config.routePattern = "/issues\\?page=1(?:&assignee=priya)?";
    const sender = await api.createGuardedSenderContext(browser);
    const report = await api.checkShareable(await sender.newPage(), config);
    expect(report).toMatchObject({ verdict: "PASS", exportAvailable: false, exportUnavailableReason: "unallowlisted_url" });
  } finally {
    await browser.close();
    await server.close();
  }
}, 20_000);

test("MISMATCH can export sender expectations with approved observed IDs from both views", async () => {
  const server = await startFixtureServer({ port: 0, build: "deceptive-substitute" });
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const config = api.parseShareableContract(fixtureConfig("demo-deceptive-substitute", server.origin));
    config.publicSafePolicy.denyPatterns = ["private-policy-pattern"];
    config.controls[0]!.label = "</script> \` ${inert} 🚀";
    const sender = await api.createGuardedSenderContext(browser);
    const report = await api.checkShareable(await sender.newPage(), config);
    expect(report).toMatchObject({ verdict: "MISMATCH", exportAvailable: true, exportUnavailableReason: null });
    expect(api.getExportedSpecPayload(report)).toMatchObject({
      runtimeDestinationPolicy: { approvedReplayUrl: server.origin + "/issues?assignee=priya" },
      results: { approvedObservedIds: ["#104", "#108", "#119"] },
      expectedComparison: { orderedResultIds: ["#104", "#108"] },
    });
    const source = api.exportSpec(report);
    expect(source).not.toBeNull();
    expect(source).not.toMatch(/<\/script>|private-policy-pattern|allowPaths|publishableIds/);

    const page = await sender.newPage();
    await page.goto(server.origin + "/issues");
    const previousCommitToken = await api.captureCommitToken(page, config);
    await page.getByTestId("assignee-select").selectOption("priya");
    const error = await api.expectShareable(page, config, { previousCommitToken }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(api.SameViewAssertionError);
    const mismatch = (error as api.SameViewAssertionError).report!;
    expect(api.getExportedSpecPayload(mismatch)?.expectedComparison.orderedResultIds).toEqual(["#104", "#108"]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 20_000);

test("raw tails retain delimiters and form decoding only translates query plus signs", () => {
  const base = "https://example.test";
  for (const [tail, query, fragment, decoded] of [
    ["/issues?q=private+word&&flag", "?q=private+word&&flag", "", "/issues?q=private word&&flag"],
    ["/issues?", "?", "", "/issues?"],
    ["/issues#", "", "#", "/issues#"],
    ["/issues+path?q=a%2Bb#foo+bar", "?q=a%2Bb", "#foo+bar", "/issues+path?q=a+b#foo+bar"],
  ]) {
    const url = new URL(base + tail);
    expect(urls.rawUrlTail(url)).toEqual({ rawQueryWithPrefix: query, rawFragmentWithPrefix: fragment });
    expect(urls.formDecodedFullUrl(url)).toBe(base + decoded);
  }
  const ignored = [{ name: "flag", value: "" }];
  expect(urls.projectReplayUrl(new URL(base + "/issues?flag"), ignored)).toBe(base + "/issues?flag");
  expect(urls.projectReplayUrl(new URL(base + "/issues?flag="), ignored)).toBe(base + "/issues");
});

test("form-decoded full URL deny rules override query approval", () => {
  const origin = "https://example.test";
  const url = origin + "/issues?q=private+word";
  const policy = { allowPaths: ["/issues"], allowQueryParams: { q: ["private word"] } };
  expect(urls.redactPublicUrl(url, origin, policy, () => false)).toBe(url);
  expect(urls.redactPublicUrl(url, origin, policy, value => value === origin + "/issues?q=private word")).toBeNull();
});

test("HTML and SVG escape label text and SVG replaces invalid XML code points", () => {
  const report = {
    ...api.incompleteReport("navigation_failed"),
    controlDiffs: [{
      controlKey: "label", label: '<img src=x onerror="alert(1)">🚀\ud800\0', type: "text" as const,
      senderValue: "[REDACTED]", recipientValue: "[REDACTED]", matched: true,
    }],
  };
  expect(api.renderHtmlReport(report)).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  const svg = api.renderSvgReport(report);
  expect(svg).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;🚀��");
  expect(svg).not.toMatch(/<img|<script|<[^>]+\son\w+=/i);
});

test("Markdown permits only approved URL links even in nested tokens", () => {
  const url = "https://example.test/issues?q=a+b";
  const report = {
    ...api.incompleteReport("navigation_failed"),
    requestedUrl: url,
    controlDiffs: [{
      controlKey: "label", label: "> ![x](https://evil.test/i) [x](https://evil.test) <img> https://evil.test",
      type: "text" as const, senderValue: "", recipientValue: "", matched: true,
    }],
  };
  for (const requestedUrl of [url, urls.redactPublicUrl(url, "https://example.test", { allowPaths: [] }, () => false)]) {
    const tokens: string[] = [];
    marked.walkTokens(marked.lexer(api.renderMarkdownReport({ ...report, requestedUrl })), token => {
      if (token.type === "link" || token.type === "html" || token.type === "image") tokens.push(token.type);
    });
    expect(tokens).toEqual(requestedUrl ? ["link"] : []);
  }
});

test.skipIf(process.platform === "win32" && !process.env.SAMEVIEW_TRUSTED_TEST_ROOT)("sentinel-seeded CLI JSON and stderr suppress private source strings", async () => {
  const server = await startFixtureServer({ port: 0, build: "sentinel" });
  const directory = await mkdtemp(join(process.env.SAMEVIEW_TRUSTED_TEST_ROOT ?? process.cwd(), "reports-sentinel-"));
  try {
    const input = fixtureConfig("sec-sentinel-errors-reports", server.origin);
    const config = join(directory, "config.json");
    await writeFile(config, JSON.stringify(input));
    const cli = await promisify(execFile)(process.execPath, ["packages/cli/dist/index.js", "check", config])
      .then(value => ({ ...value, code: 0 }), error => error as { stdout: string; stderr: string; code: number });
    expect(cli.code).toBe(1);
    expect(cli.stderr).toBe("");
    expect(JSON.parse(cli.stdout)).toMatchObject({ verdict: "MISMATCH", requestedUrl: null, settledUrl: null });
    expect(cli.stdout + cli.stderr).not.toContain(sentinel);
    expect(cli.stdout).not.toMatch(/PublicSafePolicy|denyPatterns/);
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 20_000);
