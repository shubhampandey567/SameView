import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { startFixtureServer } from "../fixtures/oracle-builds/server.mjs";
import { oracleCases, fixtureConfig } from "../fixtures/configs/oracle-cases.mjs";
import { createGuardedSenderContext } from "../packages/core/src/index.js";
import { isGuardedSenderContext } from "../packages/core/src/senderContext.js";

const all = ["#102", "#104", "#108", "#111", "#114", "#119", "#122"];
const filtered = ["#104", "#108"];
let server: Awaited<ReturnType<typeof startFixtureServer>>;
let browser: Browser;

beforeAll(async () => {
  server = await startFixtureServer({ port: 0 });
  browser = await chromium.launch({ headless: true, chromiumSandbox: true });
});
afterAll(async () => {
  try { await browser?.close(); }
  finally { await server?.close(); }
});

test("vends guarded sender contexts with service workers blocked", async () => {
  const sender = await createGuardedSenderContext(browser, {
    serviceWorkers: "allow", viewport: { width: 800, height: 600 },
  });
  const ordinary = await browser.newContext();
  try {
    expect(isGuardedSenderContext(sender)).toBe(true);
    expect(isGuardedSenderContext(ordinary)).toBe(false);
    const page = await sender.newPage();
    await page.goto(server.origin + "/VERSION");
    expect(await page.evaluate(() => innerWidth)).toBe(800);
    expect(await page.evaluate(async () => Boolean(await navigator.serviceWorker.register("/missing-worker.js")))).toBe(false);
  } finally {
    await Promise.all([sender.close(), ordinary.close()]);
  }
});

test("serves the pin over localhost and releases both listeners", async () => {
  const instance = await startFixtureServer({ port: 0 });
  try {
    const response = await fetch(`${instance.origin}/VERSION`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("1.0.0\n");
    expect(await fetch(`${instance.origin}/missing`, { method: "HEAD" })).toHaveProperty("status", 404);
  } finally {
    await instance.close();
  }
  for (const origin of [instance.origin, instance.secondOrigin]) {
    await expect(fetch(`${origin}/VERSION`)).rejects.toThrow();
  }
});

test("records the exact anonymous Basic challenge and a credentialed 200", async () => {
  const url = `${server.origin}/isolation-http-401?assignee=priya`;
  const denied = await fetch(url);
  expect(denied.status).toBe(401);
  expect(denied.headers.get("www-authenticate")).toBe('Basic realm="SameView fixture"');
  const html = await denied.text();
  expect(html).toContain('data-testid="queue-root" data-ready="true"');
  expect(html).not.toContain('data-testid="issue-list"');
  const allowed = await fetch(url, { headers: {
    authorization: "Basic c2VuZGVyOnNhbWV2aWV3", cookie: "sameview-sender=1", "x-sameview-parent": "1",
  } });
  expect(allowed.status).toBe(200);
  expect(await allowed.text()).toContain('data-testid="issue-list"');
  expect(server.requests.filter(({ path }) => path === "/isolation-http-401")).toEqual([
    expect.objectContaining({ authorization: false, cookie: false, parentHeader: false, status: 401 }),
    expect.objectContaining({ authorization: true, cookie: true, parentHeader: true, status: 200 }),
  ]);
});

test("serves two exact 302 hops with a separately observed destination", async () => {
  for (const [path, location] of [["/start", "/hop1"], ["/hop1", `${server.secondOrigin}/steal`]]) {
    const response = await fetch(server.origin + path, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(location);
  }
  expect(server.secondRequests).toEqual([]);
  expect(await fetch(`${server.origin}/start`)).toHaveProperty("url", `${server.secondOrigin}/steal`);
  expect(server.secondRequests.map(({ path }) => path)).toEqual(["/steal"]);
});

test("pins one input per Decision 4 case and resolves all fixture builds", async () => {
  const activeDesign = new URL("../openspec/changes/sameview-mvp/design.md", import.meta.url);
  const archivedDesign = new URL("../openspec/changes/archive/2026-12-19-sameview-mvp/design.md", import.meta.url);
  const design = readFileSync(existsSync(activeDesign) ? activeDesign : archivedDesign, "utf8");
  const ids = [...design.split("### Decision 4:")[1]!.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]);
  expect(ids).toHaveLength(105);
  expect(Object.keys(oracleCases).sort()).toEqual(ids.sort());
  expect(fixtureConfig("url-fragment", server.origin).publicSafePolicy.allowFragments).toEqual(["lab?status=pending"]);
  expect(fixtureConfig("inc-invalid-contract", server.origin).senderPrecondition.expectedControls).toEqual({});
  const taggedConfig = fixtureConfig("url-repeated-tags", server.origin);
  taggedConfig.controls[1].itemLocator.value = "changed-in-one-run";
  expect(fixtureConfig("url-repeated-tags", server.origin).controls[1].itemLocator).toEqual({ kind: "testId", value: "tag-item" });
  for (const [id, scenario] of Object.entries(oracleCases)) {
    const config = fixtureConfig(id, server.origin);
    expect(config.baseOrigin).toBe(server.origin);
    const response = await fetch(`${server.origin}/issues?mode=${scenario.build}`, { redirect: "manual" });
    expect(response.status, id).toBe(200);
    await response.text();
  }
});

test("keeps the result container visible when the filtered fixture has no rows", async () => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await page.goto(`${server.origin}/issues?mode=inc-unexpected-empty&assignee=priya`);
    expect(await page.getByTestId("issue-list").isVisible()).toBe(true);
    expect(await page.getByTestId("issue-row").count()).toBe(0);
    expect(await page.getByTestId("empty-marker").count()).toBe(0);
  } finally {
    await page.close();
  }
});

async function truth(page: Page) {
  await page.locator('[data-testid="queue-root"][data-ready="true"]').waitFor();
  return [await page.getByTestId("assignee-select").inputValue(),
    await page.getByTestId("assignee-chip").getAttribute("data-chip-label"),
    await page.getByTestId("issue-row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-id")))];
}

test("renders exact sender and fresh-recipient DOM, including storage-only reloads", async () => {
  const sender = await browser.newPage({ serviceWorkers: "block" });
  const recipient = await browser.newPage({ serviceWorkers: "block" });
  const builds = [
    ["fixed", "priya", "Priya", filtered],
    ["broken", "anyone", "Anyone", all],
    ["deceptive-substitute", "priya", "Priya", ["#104", "#119"]],
    ["deceptive-unfiltered", "priya", "Priya", all],
    ["order-swap", "priya", "Priya", ["#108", "#104"]],
    ...["storage-illusion", "storage-local", "storage-session"].map((build) => [build, "anyone", "Anyone", all]),
  ];
  for (const [build, value, chip, ids] of builds) {
    const url = `${server.origin}/issues?mode=${build}`;
    await sender.goto(url);
    expect(await truth(sender)).toEqual(["anyone", "Anyone", all]);
    await sender.getByTestId("assignee-select").selectOption("priya");
    expect(await truth(sender)).toEqual(["priya", "Priya", filtered]);
    await recipient.goto(sender.url());
    expect(await truth(recipient)).toEqual([value, chip, ids]);
    if (String(build).startsWith("storage-")) {
      expect(sender.url()).toBe(url);
      await sender.reload();
      expect(await truth(sender)).toEqual(["priya", "Priya", filtered]);
    }
  }
  const before = server.requests.length;
  const denied = await recipient.goto(`${server.origin}/isolation-http-401?assignee=priya`);
  expect(denied?.status()).toBe(401);
  expect(await recipient.getByTestId("queue-root").getAttribute("data-ready")).toBe("true");
  expect(await recipient.getByTestId("issue-list").count()).toBe(0);
  expect(server.requests.slice(before).filter(({ path }) => path === "/isolation-http-401")).toEqual([
    expect.objectContaining({ authorization: false, cookie: false, parentHeader: false, status: 401 }),
  ]);
  await Promise.all([sender.close(), recipient.close()]);
}, 20000);

test("keeps SSR pending until the held response releases hydration", async () => {
  const instance = await startFixtureServer({ port: 0, build: "delayed-wrong", holdHydration: true });
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await page.goto(`${instance.origin}/issues?assignee=priya`, { waitUntil: "domcontentloaded" });
    expect(await page.getByTestId("queue-root").getAttribute("data-ready")).toBe("false");
    expect(await page.getByTestId("issue-row").allTextContents()).toEqual(["Issue #104", "Issue #108"]);
    instance.releaseHydration();
    expect(await truth(page)).toEqual(["priya", "Priya", ["#104", "#119"]]);
  } finally {
    await page.close();
    await instance.close();
  }
});

test("keeps pre-action markers valid and isolates each readiness mutation", async () => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    for (const [build, count, revision, ready, token] of [
      ["readiness-zero", 0, "r2", null, "7"],
      ["readiness-two", 2, "r2", "true", "7"],
      ["pending-unset", 1, "pending:r2", "false", "7"],
      ["blank-revision", 1, " ", "true", "8"],
      ["unstable-revision", 1, /^pending:r[0-9]+$/, "true", "8"],
    ] as const) {
      await page.goto(`${server.origin}/issues?mode=${build}`);
      expect(await page.getByTestId("queue-root").getAttribute("data-ready", { timeout: 500 })).toBe("true");
      expect(await page.getByTestId("render-rev").textContent()).toBe("r1");
      await page.getByTestId("assignee-select").selectOption("priya");
      const roots = page.getByTestId("queue-root");
      expect(await roots.count()).toBe(count);
      if (count) expect(await roots.first().getAttribute("data-ready")).toBe(ready);
      const actualRevision = await page.getByTestId("render-rev").textContent();
      if (typeof revision === "string") expect(actualRevision).toBe(revision);
      else expect(actualRevision).toMatch(revision);
      expect(await page.getByTestId("commit-token").textContent()).toBe(token);
    }
  } finally {
    await page.close();
  }
});

test("separates the fresh mismatch from the two reload edge states", async () => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    for (const build of ["reload-dataset-drift", "reload-page-closed"]) {
      const url = `${server.origin}/issues?mode=${build}`;
      await page.goto(url);
      await page.getByTestId("assignee-select").selectOption("priya");
      expect(await page.getByTestId("dataset-rev").textContent()).toBe("v1");
      const replayUrl = page.url();
      const fresh = await browser.newPage({ serviceWorkers: "block" });
      try {
        await fresh.goto(replayUrl);
        expect(await truth(fresh)).toEqual(["anyone", "Anyone", all]);
        expect(await fresh.getByTestId("dataset-rev").textContent()).toBe("v1");
      } finally {
        await fresh.close();
      }
      const response = await page.reload();
      expect(await response?.text()).toContain('data-testid="queue-root" data-ready="false"');
      if (build === "reload-dataset-drift") {
        expect(await truth(page)).toEqual(["priya", "Priya", filtered]);
        expect(await page.getByTestId("dataset-rev").textContent()).toBe("v2");
      } else {
        expect(await page.getByTestId("queue-root").getAttribute("data-reload-pending")).toBe("true");
        expect(await page.getByTestId("queue-root").getAttribute("data-ready")).toBe("false");
      }
    }
  } finally {
    await page.close();
  }
});

test("renders clean recipient with zero sender-storage reads or writes", async () => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await page.addInitScript(() => {
      let accesses = 0;
      Object.defineProperty(window, "storageAccesses", { get: () => accesses });
      for (const key of ["localStorage", "sessionStorage"]) {
        Object.defineProperty(window, key, { get() { accesses++; throw new Error("Attempted storage access"); } });
      }
    });
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.goto(`${server.origin}/?mode=storage-illusion&recipient=clean`);
    expect(await truth(page)).toEqual(["anyone", "Anyone", all]);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => Reflect.get(window, "storageAccesses"))).toBe(0);
  } finally {
    await page.close();
  }
});

test("moves a cross-site child back to the primary origin without moving the top page", async () => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    const top = `${server.origin}/issues?mode=subframe-hops`;
    await page.goto(top);
    const frame = page.frames().find((candidate) => candidate.url() === `${server.secondOrigin}/frame-document`);
    expect(frame).toBeDefined();
    await frame!.getByRole("link", { name: "Return to primary" }).click();
    await frame!.waitForURL(`${server.origin}/frame-finish`);
    expect(page.url()).toBe(top);
  } finally {
    await page.close();
  }
});

test("stages key-bound CI evidence mutations and the withheld artifact", async () => {
  const path = "/ci-evidence/manifest.json";
  async function manifest(evidence: string) {
    return (await fetch(`${server.origin}${path}?evidence=${evidence}`)).json();
  }
  const valid = await manifest("valid");
  expect(valid.fixtureVersion).toBe("1.0.0");
  expect(Object.keys(valid.variants)).toEqual(["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"]);
  expect(await manifest("bad-sha")).toEqual({ ...valid, commitSha: "f".repeat(40) });
  const wrongVariant = await manifest("wrong-variant");
  expect(wrongVariant.variants.unknown).toEqual(valid.variants.fixed);
  expect(wrongVariant.variants).not.toHaveProperty("fixed");
  expect(await manifest("missing-artifact")).toEqual(valid);
  expect((await manifest("omitted-field")).variants.fixed).not.toHaveProperty("screenshotPath");
  expect(await fetch(`${server.origin}${path}?evidence=manifest-302`, { redirect: "manual" })).toHaveProperty("status", 302);
  const artifact = valid.variants["deceptive-substitute"].screenshotPath;
  expect(await fetch(`${server.origin}${artifact}?evidence=missing-artifact`)).toHaveProperty("status", 404);
  for (const [key, entry] of Object.entries(valid.variants as Record<string, Record<string, string>>)) {
    for (const [kind, extension] of [["reportJson", "json"], ["screenshot", "png"]]) {
      const directory = extension === "json" ? "reports" : "screenshots";
      expect(entry[`${kind}Path`]).toBe(`/ci-evidence/${directory}/${key}.${extension}`);
      const response = await fetch(`${server.origin}${entry[`${kind}Path`]}`);
      expect(response.status).toBe(200);
      const digest = kind === "reportJson" ? entry.reportSha256 : entry.screenshotSha256;
      expect(createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex")).toBe(digest);
    }
  }
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await page.goto(`${server.origin}/issues`);
    expect(await page.evaluate(async (path) => {
      const response = await fetch(path);
      const bitmap = await createImageBitmap(await response.blob());
      return [bitmap.width, bitmap.height];
    }, artifact)).toEqual([1, 1]);
  } finally {
    await page.close();
  }
});
