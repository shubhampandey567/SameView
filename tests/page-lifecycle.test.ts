import { EventEmitter } from "node:events";
import { chromium, type Browser, type CDPSession, type Frame, type Page } from "playwright";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as api from "sameview";
import { withTestingHooks } from "sameview/testing";
import { fixtureConfig } from "../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../fixtures/oracle-builds/server.mjs";

let browser: Browser;
let server: Awaited<ReturnType<typeof startFixtureServer>>;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  server = await startFixtureServer({ port: 0, build: "fixed" });
});
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function caller(targetBrowser = browser) {
  const context = await api.createGuardedSenderContext(targetBrowser);
  const page = await context.newPage();
  await page.goto(server.origin + "/issues?assignee=priya");
  const sessions: CDPSession[] = [];
  const children: { frame: Frame; session: CDPSession }[] = [];
  const attach = context.newCDPSession.bind(context);
  vi.spyOn(context, "newCDPSession").mockImplementation(async target => {
    const session = await attach(target);
    if (target === page) sessions.push(session);
    else children.push({ frame: target as Frame, session });
    return session;
  });
  return { page, sessions, children, context };
}

function emit(session: CDPSession, event: string, data: Record<string, unknown>) {
  (session as unknown as EventEmitter).emit(event, data);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

const initial = (page: Page, contract = fixtureConfig("demo-fixed", server.origin)) =>
  api.expectShareable(page, contract, { transitionMode: "initial-load" });

test.each([
  ["storage-illusion", { reloadVerdict: "PASS", storageIllusionSuspected: true }],
  ["broken", { reloadVerdict: "MISMATCH", storageIllusionSuspected: false }],
  ["order-swap", { reloadVerdict: "MISMATCH", storageIllusionSuspected: false }],
  ["reload-dataset-drift", { reloadVerdict: "INCOMPLETE", reloadReason: "dataset_revision_changed", storageIllusionSuspected: false }],
] as const)("diagnoses the real %s replacement document", async (variant, reloadDiagnostic) => {
  const { page, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    await page.goto(server.origin + "/issues?mode=" + variant);
    const previousCommitToken = await api.captureCommitToken(page, contract);
    await page.getByTestId("assignee-select").selectOption("priya");
    await expect(api.expectShareable(page, contract, {
      previousCommitToken, diagnoseStorageIllusion: true,
    })).rejects.toMatchObject({ report: { verdict: "MISMATCH", reloadDiagnostic } });
  } finally {
    await context.close();
  }
}, 20_000);

test("rejects a reload if the final frame tree shows the original document", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    await page.goto(server.origin + "/issues?mode=broken");
    const previousCommitToken = await api.captureCommitToken(page, contract);
    await page.getByTestId("assignee-select").selectOption("priya");
    const [core] = sessions as [CDPSession, CDPSession];
    const original = await core.send("Page.getFrameTree");
    const check = withTestingHooks({ onBeforeRecipientReplay: async () => {
      const send = core.send.bind(core);
      let checksAfterSnapshot = 0;
      let sawReplacementSnapshot = false;
      vi.spyOn(core, "send").mockImplementation(async (method, params) => {
        if (method === "Page.getFrameTree" && sawReplacementSnapshot && ++checksAfterSnapshot === 2) return original;
        const result = await send(method, params);
        if (method === "Runtime.evaluate" && (result as { result?: { value?: { snapshot?: unknown } } })
          .result?.value?.snapshot) sawReplacementSnapshot = true;
        return result;
      });
    } }, () => api.expectShareable(page, contract, { previousCommitToken, diagnoseStorageIllusion: true }));
    await expect(check).rejects.toMatchObject({ report: {
      verdict: "MISMATCH", reloadDiagnostic: { reloadVerdict: "INCOMPLETE", reloadReason: "wrong_route", storageIllusionSuspected: false },
    } });
  } finally {
    await context.close();
  }
}, 20_000);

test.each([
  ["closed before evaluation", "page_closed"],
  ["closed during evaluation", "page_closed"],
  ["closed before initiation", "page_closed"],
  ["closed after initiation", "page_closed"],
  ["missing reload request", "wrong_route"],
  ["wrong requested URL", "wrong_route"],
  ["duplicate reload", "wrong_route"],
  ["duplicate reload start", "wrong_route"],
  ["pre-bind document buffer overflow", "wrong_route"],
  ["pre-bind document failure", "navigation_failed"],
  ["second request ID cannot replace the first", "navigation_failed"],
  ["competing navigation after document failure", "wrong_route"],
  ["subresource failure with the same ID", "wrong_route"],
  ["blocked Fetch after document failure", "wrong_route"],
] as const)("reload classifies %s", async (scenario, reloadReason) => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  contract.readiness.timeoutMs = 750;
  const closed = new Error("Target page, context or browser has been closed");
  try {
    await page.goto(server.origin + "/issues?mode=broken");
    const previousCommitToken = await api.captureCommitToken(page, contract);
    await page.getByTestId("assignee-select").selectOption("priya");
    const [core, network] = sessions as [CDPSession, CDPSession];
    const { frameTree: { frame: { id: frameId } } } = await core.send("Page.getFrameTree");
    const check = withTestingHooks({ onBeforeRecipientReplay: async ({ settledUrl }) => {
      const send = core.send.bind(core);
      let triggered = false;
      let onBarrier: (() => void) | undefined;
      vi.spyOn(core, "send").mockImplementation(async (method, params) => {
        if (method === "Page.getFrameTree" && (scenario === "closed before evaluation" ||
          (triggered && (scenario === "closed before initiation" || scenario === "closed after initiation")))) throw closed;
        if (method === "Page.getFrameTree" && onBarrier) {
          const deliver = onBarrier;
          onBarrier = undefined;
          deliver();
        }
        if (method !== "Runtime.evaluate" || !(params as { expression?: string }).expression?.includes("location.reload()")) {
          return send(method, params);
        }
        if (scenario === "closed during evaluation") throw closed;
        triggered = true;
        if (scenario === "closed before initiation") return { result: { type: "string", value: "triggered" } };
        const loaderId = "reload-loader";
        const requestId = "reload-request";
        const request = { frameId, loaderId, requestId, type: "Document", request: { url: settledUrl } };
        const requestNav = { frameId, disposition: "currentTab", reason: "reload",
          url: scenario === "wrong requested URL" ? settledUrl + "&different=1" : settledUrl };
        const start = { frameId, loaderId, navigationType: "reload", url: settledUrl };
        emit(network, "Network.requestWillBeSent", request);
        if (scenario === "pre-bind document buffer overflow") {
          for (let index = 1; index <= 64; index++) emit(network, "Network.requestWillBeSent", request);
        }
        if (scenario === "second request ID cannot replace the first") {
          emit(network, "Network.requestWillBeSent", { ...request, requestId: "second-request" });
        }
        if (scenario.includes("failure") || scenario === "closed after initiation" ||
            scenario === "second request ID cannot replace the first") emit(network, "Network.loadingFailed", {
          requestId, type: scenario.startsWith("subresource") ? "Script" : "Document", errorText: "net::ERR_FAILED",
        });
        if (scenario !== "missing reload request") emit(core, "Page.frameRequestedNavigation", requestNav);
        emit(core, "Page.frameStartedNavigating", start);
        if (scenario === "duplicate reload") emit(core, "Page.frameRequestedNavigation", requestNav);
        if (scenario === "duplicate reload start") emit(core, "Page.frameStartedNavigating", start);
        if (scenario.startsWith("competing")) onBarrier = () => emit(core, "Page.frameStartedNavigating", {
          ...start, navigationType: "differentDocument", loaderId: "foreign-loader",
        });
        if (scenario.startsWith("blocked Fetch")) onBarrier = () => emit(network, "Fetch.requestPaused", {
          frameId, requestId: "fetch-request", resourceType: "Document", request: { url: server.secondOrigin + "/steal" },
        });
        return { result: { type: "string", value: "triggered" } };
      });
    } }, () => api.expectShareable(page, contract, { previousCommitToken, diagnoseStorageIllusion: true }));
    await expect(check).rejects.toMatchObject({ report: {
      verdict: "MISMATCH", reloadDiagnostic: { reloadVerdict: "INCOMPLETE", reloadReason, storageIllusionSuspected: false },
    } });
  } finally {
    await context.close();
  }
}, 20_000);

test("retirement rejects stale arming and identity stamping without changing live fields", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  delete contract.readiness.commitTokenLocator;
  try {
    await api.captureCommitToken(page, contract);
    const core = sessions[0]!;
    const { frameTree } = await core.send("Page.getFrameTree");
    const { executionContextId } = await core.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "sameview_internal" });
    const evaluate = async (expression: string) => (await core.send("Runtime.evaluate", {
      contextId: executionContextId, expression, returnByValue: true,
    })).result.value;
    const before = await evaluate("sameviewDocument.identity()");
    expect(before.ownerEpoch).toBe(1);
    await api.cleanupShareableMonitor(page);
    const retired = await evaluate("sameviewDocument.identity()");
    expect(retired).toMatchObject({ docId: before.docId, ownerEpoch: 2 });
    expect(await evaluate(`sameviewDocument.ensureMonitorArmed(${JSON.stringify(before.docId)}, 1, {})`)).toBe(false);
    expect(await evaluate('sameviewDocument.ensureDocumentIdentity(null, "forged", 3)')).toBeNull();
    expect(await evaluate(`sameviewDocument.ensureDocumentIdentity(${JSON.stringify(before.docId)}, "forged", 2)`)).toBeNull();
    expect(await evaluate("sameviewDocument.identity()")).toEqual(retired);
    await expect(api.captureCommitToken(page, contract)).resolves.toBe(before.token);
    expect(sessions).toHaveLength(2);
  } finally {
    await context.close();
  }
});

test.each([0, 1])("unexpected lifetime CDP session %s loss prevents reuse", async index => {
  const { page, sessions, context } = await caller();
  try {
    await api.captureCommitToken(page, fixtureConfig("demo-fixed", server.origin));
    await api.cleanupShareableMonitor(page);
    await sessions[index]!.detach();
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("a canceled startup navigation permits a baseline after both pipe barriers", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    await api.captureCommitToken(page, contract);
    const core = sessions[0]!;
    const { frameTree } = await core.send("Page.getFrameTree");
    const { id: frameId } = frameTree.frame;
    emit(core, "Page.frameRequestedNavigation", { frameId, disposition: "currentTab" });
    emit(core, "Page.frameClearedScheduledNavigation", { frameId });
    await api.cleanupShareableMonitor(page);
    await expect(api.captureCommitToken(page, contract)).resolves.toEqual(expect.any(String));
  } finally {
    await context.close();
  }
});

test.each(["loader", "startup", "overlap", "same-document"])(
  "unresolved %s navigation vetoes success and quarantines the caller page",
  async scenario => {
    const { page, sessions, context } = await caller();
    try {
      const check = withTestingHooks({ onBeforeRecipientReplay: async () => {
        const core = sessions[0]!;
        const { frameTree } = await core.send("Page.getFrameTree");
        const { id: frameId } = frameTree.frame;
        if (scenario === "startup" || scenario === "overlap") {
          const request = { frameId, disposition: "currentTab" };
          emit(core, "Page.frameRequestedNavigation", request);
          if (scenario === "overlap") {
            emit(core, "Page.frameRequestedNavigation", request);
            emit(core, "Page.frameClearedScheduledNavigation", { frameId });
          }
        } else {
          emit(core, "Page.frameStartedNavigating", { frameId, loaderId: "uncommitted",
            navigationType: scenario === "loader" ? "differentDocument" : "sameDocument", url: page.url() });
        }
        emit(core, "Page.frameStoppedLoading", { frameId });
      } }, () => initial(page));
      await expect(check).rejects.toMatchObject({ reasonCode: "invalid_contract" });
      const nav = await page.goto(server.secondOrigin + "/issues").catch(() => null);
      expect(nav).toBeNull();
      await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
    } finally {
      await context.close();
    }
  },
);

test("a queued caller that times out releases its ticket and cannot consume a live owner", async () => {
  const { page, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    const held = deferred();
    const ready = deferred();
    const current = withTestingHooks({ onBeforeRecipientReplay: async () => {
      ready.resolve();
      await held.promise;
    } }, () => initial(page));
    await ready.promise;
    try {
      const impatient = { ...contract, readiness: { ...contract.readiness, timeoutMs: 50 } };
      await expect(initial(page, impatient)).rejects.toMatchObject({ reasonCode: "readiness_timeout" });
    } finally {
      held.resolve();
    }
    await expect(current).resolves.toMatchObject({ verdict: "PASS" });
    await expect(api.captureCommitToken(page, contract)).resolves.toEqual(expect.any(String));
  } finally {
    await context.close();
  }
});

test("a caller keeps its CDP guard through remote to local to remote iframe swaps", async () => {
  const isolated = await chromium.launch({ headless: true, chromiumSandbox: true, args: ["--site-per-process"] });
  try {
    const { page, children } = await caller(isolated);
    const contract = fixtureConfig("demo-fixed", server.origin);
    await api.captureCommitToken(page, contract);
    const remote = new URL(server.secondOrigin + "/issues?" + "x".repeat(4_100));
    remote.hostname = "localhost";
    const firstLoad = page.waitForEvent("framenavigated", frame => frame.url() === remote.href);
    await page.evaluate(url => {
      const frame = document.createElement("iframe");
      frame.src = url;
      document.body.append(frame);
    }, remote.href);
    const frame = await firstLoad;
    const liveSession = async () => {
      for (const entry of children.filter(candidate => candidate.frame === frame).reverse()) {
        if (await entry.session.send("Page.getFrameTree").then(() => true, () => false)) return entry.session;
      }
      throw new Error("Child CDP session has not been retained");
    };
    const first = await vi.waitFor(liveSession);
    await api.cleanupShareableMonitor(page);
    const navigateIframe = async (url: string) => {
      const committed = page.waitForEvent("framenavigated", target => target === frame && target.url() === url);
      await page.locator("iframe").evaluate((element, target) => { element.setAttribute("src", target); }, url);
      await committed;
    };
    await navigateIframe(server.origin + "/issues");
    await vi.waitFor(() => expect(first.send("Page.getFrameTree")).rejects.toThrow());
    await navigateIframe(remote.href);
    await expect(vi.waitFor(liveSession)).resolves.not.toBe(first);
    await expect(initial(page)).resolves.toMatchObject({ verdict: "PASS" });
  } finally {
    await isolated.close();
  }
}, 10_000);

test.each(["expires", "new owner"])("an unattributed idle fetch pause %s", async scenario => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    await api.captureCommitToken(page, contract);
    await api.cleanupShareableMonitor(page);
    const [core, fetch] = sessions as [CDPSession, CDPSession];
    const { frameTree } = await core.send("Page.getFrameTree");
    const send = vi.spyOn(fetch, "send");
    emit(fetch, "Fetch.requestPaused", { frameId: frameTree.frame.id, requestId: "idle-attribution-probe",
      networkId: "unknown-network-id", resourceType: "Document", request: { url: page.url() } });
    if (scenario === "new owner") await expect(api.captureCommitToken(page, contract)).resolves.toEqual(expect.any(String));
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith("Fetch.failRequest", {
      requestId: "idle-attribution-probe", errorReason: "BlockedByClient",
    }));
    if (scenario === "expires") await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("Page.getFrameTree has a snapshot deadline and an abandoned reply cannot promote", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  contract.readiness.timeoutMs = 350;
  try {
    const token = await api.captureCommitToken(page, contract);
    const core = sessions[0]!;
    const send = core.send.bind(core);
    let nextTree = true;
    vi.spyOn(core, "send").mockImplementation((method, params) => {
      if (method === "Page.getFrameTree" && nextTree) {
        nextTree = false;
        return new Promise(() => {});
      }
      return send(method, params);
    });
    await page.getByTestId("assignee-select").selectOption("anyone");
    await expect(api.expectShareable(page, contract, { previousCommitToken: token }))
      .rejects.toMatchObject({ reasonCode: "readiness_timeout" });
    await expect(api.captureCommitToken(page, contract)).resolves.toEqual(expect.any(String));
  } finally {
    await context.close();
  }
});

test("early CDP initialization failure releases the mutex and allows a new session", async () => {
  const { page, context } = await caller();
  vi.mocked(context.newCDPSession).mockRestore();
  const attach = context.newCDPSession.bind(context);
  let fail = true;
  vi.spyOn(context, "newCDPSession").mockImplementation(async frame => {
    const session = await attach(frame);
    if (fail) {
      fail = false;
      const send = session.send.bind(session);
      vi.spyOn(session, "send").mockImplementation((method, params) =>
        method === "Page.enable" ? Promise.reject(new Error("raw-initialization-fault")) : send(method, params));
    }
    return session;
  });
  try {
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "navigation_failed", sanitizedByCore: true });
    await expect(initial(page)).resolves.toMatchObject({ verdict: "PASS" });
  } finally {
    await context.close();
  }
});

test.each([
  ["empty-but-present", "readiness_timeout"],
  ["ambiguous", "ambiguous_locator"],
  ["pending-revision", "unstable_render_revision"],
  ["transient-revision", "unstable_render_revision"],
  ["returning-off-route-probe", "wrong_route"],
  ["rejecting-login-probe", "access_required"],
  ["pending-and-closed-probe", "page_closed"],
] as const)("deadline probe uses live locator state and boundary precedence for %s", async (scenario, reasonCode) => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  contract.readiness.timeoutMs = 350;
  if (scenario === "pending-revision" || scenario === "transient-revision") contract.readiness.revisionLocator = { kind: "testId", value: "render-rev" };
  try {
    await api.captureCommitToken(page, contract);
    await api.cleanupShareableMonitor(page);
    await page.getByTestId("queue-root").evaluate(element => element.removeAttribute("data-testid"));
    const core = sessions[0]!;
    const send = core.send.bind(core);
    let reads = 0;
    vi.spyOn(core, "send").mockImplementation(async (method, params) => {
      if (method !== "Runtime.evaluate" || !params || !("expression" in params)) return send(method, params);
      const { expression } = params;
      if (expression.includes("const target = null") && ++reads === 2) {
        await page.evaluate(state => {
          if (state === "pending-revision") document.querySelector('[data-testid="render-rev"]')!.textContent = "pending:r2";
          if (state === "transient-revision") {
            const text = document.querySelector('[data-testid="render-rev"]')!.firstChild as Text;
            const ready = text.data;
            text.data = "pending:r2";
            text.data = ready;
          }
          if (state === "ambiguous" || state === "empty-but-present") {
            for (let count = state === "ambiguous" ? 2 : 1; count > 0; count--) {
              const marker = document.createElement("div");
              marker.dataset.testid = "queue-root";
              marker.style.height = "10px";
              document.body.append(marker);
            }
          }
        }, scenario);
        return new Promise(() => {});
      }
      if (expression.includes("const target = {")) {
        if (scenario === "returning-off-route-probe" || scenario === "rejecting-login-probe") {
          const path = scenario === "returning-off-route-probe" ? "/settings" : "/login";
          await page.evaluate(url => history.pushState({}, "", url), path);
          if (scenario === "rejecting-login-probe") throw new Error("probe sentinel");
        }
        if (scenario === "pending-and-closed-probe") {
          await page.close();
          return new Promise(() => {});
        }
      }
      return send(method, params);
    });
    await expect(initial(page, contract)).rejects.toMatchObject({ reasonCode });
  } finally {
    await context.close();
  }
});

test("a pending Fetch decision transfers across a locator lease and vetoes a settled sender", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    const token = await api.captureCommitToken(page, contract);
    const [core, fetch] = sessions as [CDPSession, CDPSession];
    const { frameTree } = await core.send("Page.getFrameTree");
    const send = fetch.send.bind(fetch);
    const continuing = deferred();
    let failContinue!: (error: Error) => void;
    const pause = new Promise<never>((_, reject) => { failContinue = reject; });
    vi.spyOn(fetch, "send").mockImplementation((method, params) => {
      if (method === "Fetch.continueRequest") {
        continuing.resolve();
        return pause;
      }
      if (method === "Fetch.failRequest") return Promise.resolve(Object.create(null));
      return send(method, params);
    });
    await page.getByTestId("commit-token").evaluate(element => { element.textContent = "new-commit"; });
    emit(fetch, "Fetch.requestPaused", { frameId: frameTree.frame.id, requestId: "action-window-document",
      resourceType: "Document", request: { url: page.url() } });
    await continuing.promise;
    const evaluating = deferred();
    const sendCore = core.send.bind(core);
    vi.spyOn(core, "send").mockImplementation((method, params) => {
      if (method === "Runtime.evaluate") evaluating.resolve();
      return sendCore(method, params);
    });
    const check = api.expectShareable(page, contract, { previousCommitToken: token });
    await evaluating.promise;
    failContinue(new Error("synthetic continue failure"));
    await expect(check).rejects.toMatchObject({ reasonCode: "navigation_failed" });
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("retirement reconciles every touched live context even when a document identity reply is lost", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  delete contract.readiness.commitTokenLocator;
  contract.readiness.timeoutMs = 400;
  try {
    const token = await api.captureCommitToken(page, contract);
    const core = sessions[0]!;
    const { frameTree } = await core.send("Page.getFrameTree");
    const frameId = frameTree.frame.id;
    const { executionContextId: firstId } = await core.send("Page.createIsolatedWorld", {
      frameId, worldName: "sameview_internal",
    });
    const seen = new Map<number, string>();
    core.on("Runtime.executionContextCreated", ({ context: created }) => seen.set(created.id, created.uniqueId));
    const { executionContextId: secondId } = await core.send("Page.createIsolatedWorld", {
      frameId, worldName: "retirement-test-second-context",
    });
    const second = seen.get(secondId)!;
    expect(second).toBeTruthy();
    const { isolatedWorldScript } = await import("../packages/core/dist/isolatedWorld.js");
    await core.send("Runtime.evaluate", { uniqueContextId: second, expression: isolatedWorldScript });
    emit(core, "Runtime.executionContextCreated", { context: {
      id: secondId, uniqueId: second, name: "sameview_internal", auxData: { frameId, isDefault: false },
    } });
    const send = core.send.bind(core);
    let discardedDocId: string | undefined;
    vi.spyOn(core, "send").mockImplementation(async (method, params) => {
      const result = await send(method, params);
      if (method === "Runtime.evaluate" && params && "expression" in params &&
          params.expression.startsWith("sameviewDocument.ensureDocumentIdentity(") && discardedDocId === undefined) {
        discardedDocId = (result as { result: { value: { docId: string } } }).result.value.docId;
        return new Promise(() => {});
      }
      return result;
    });
    await expect(api.expectShareable(page, contract, { previousCommitToken: token }))
      .rejects.toMatchObject({ reasonCode: "readiness_timeout" });
    const identities = await Promise.all([firstId, secondId].map(async contextId =>
      (await core.send("Runtime.evaluate", { contextId, expression: "sameviewDocument.identity()", returnByValue: true })).result.value));
    expect(identities).toMatchObject([{ ownerEpoch: 2 }, { ownerEpoch: 2, docId: discardedDocId }]);
    await expect(api.captureCommitToken(page, contract)).resolves.toBe(discardedDocId + ":0");
  } finally {
    await context.close();
  }
});

test.each(["network ID", "loader ID", "no network ID"] as const)("late idle Fetch pause quarantines on %s", async kind => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    await api.captureCommitToken(page, contract);
    const [core, fetch] = sessions as [CDPSession, CDPSession];
    const { frameTree } = await core.send("Page.getFrameTree");
    const { id: frameId, loaderId } = frameTree.frame;
    emit(fetch, "Network.requestWillBeSent", { frameId, loaderId, type: "Document", requestId: "previous-document" });
    await api.cleanupShareableMonitor(page);
    const send = vi.spyOn(fetch, "send");
    const network = kind === "network ID" ? { networkId: "previous-document" } :
      kind === "loader ID" ? { networkId: "loader-alias" } : {};
    emit(fetch, "Fetch.requestPaused", { ...network, requestId: "late-document", frameId,
      resourceType: "Document", request: { url: page.url() } });
    if (kind === "loader ID") {
      emit(fetch, "Network.requestWillBeSent", { frameId, loaderId, type: "Document", requestId: "loader-alias" });
    } else {
      expect(send).toHaveBeenCalledWith("Fetch.failRequest", { requestId: "late-document", errorReason: "BlockedByClient" });
    }
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith("Fetch.failRequest", {
      requestId: "late-document", errorReason: "BlockedByClient",
    }));
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("a route change delivered in the Fetch pipe barrier vetoes the completed browser read", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    await api.captureCommitToken(page, contract);
    await api.cleanupShareableMonitor(page);
    const fetch = sessions[1]!;
    const send = fetch.send.bind(fetch);
    let done = false;
    vi.spyOn(fetch, "send").mockImplementation(async (method, params) => {
      if (method === "Network.enable" && !done) {
        done = true;
        await page.evaluate(() => history.pushState({}, "", "/settings"));
      }
      return send(method, params);
    });
    const beforeReplay = vi.fn(async () => {});
    await expect(withTestingHooks({ onBeforeRecipientReplay: beforeReplay }, () => initial(page, contract)))
      .rejects.toMatchObject({ reasonCode: "wrong_route" });
    expect(beforeReplay).not.toHaveBeenCalled();
  } finally {
    await context.close();
  }
});

test("Mode B observes page_closed during a bracketed snapshot", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("modeB-single-docId-recover", server.origin);
  try {
    await api.captureCommitToken(page, contract);
    await api.cleanupShareableMonitor(page);
    const core = sessions[0]!;
    const send = core.send.bind(core);
    vi.spyOn(core, "send").mockImplementation(async (method, params) => {
      if (method === "Runtime.evaluate" && params && "expression" in params && params.expression.includes("const target = null")) {
        await page.close();
      }
      return send(method, params);
    });
    await expect(initial(page, contract)).rejects.toMatchObject({ reasonCode: "page_closed" });
  } finally {
    await context.close();
  }
});

test.each([undefined, "unregistered-frame"])("a guarded Fetch pause rejects absent or unknown frame %s", async frameId => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    const token = await api.captureCommitToken(page, contract);
    const fetch = sessions[1]!;
    const send = vi.spyOn(fetch, "send");
    emit(fetch, "Fetch.requestPaused", { frameId, resourceType: "Document", requestId: "unknown-frame", request: { url: page.url() } });
    expect(send).toHaveBeenCalledWith("Fetch.failRequest", { requestId: "unknown-frame", errorReason: "BlockedByClient" });
    await expect(api.expectShareable(page, contract, { previousCommitToken: token })).rejects.toMatchObject({ reasonCode: "wrong_route" });
  } finally {
    await context.close();
  }
});

test.each(["network-first", "page-first"])("%s Document promotion survives a same-document completion", async order => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  contract.readiness.timeoutMs = 400;
  try {
    const token = await api.captureCommitToken(page, contract);
    const [core, fetch] = sessions as [CDPSession, CDPSession];
    const { frameTree } = await core.send("Page.getFrameTree");
    const frameId = frameTree.frame.id;
    const url = page.url();
    const request = () => emit(fetch, "Network.requestWillBeSent",
      { frameId, loaderId: "replacement-loader", requestId: "replacement-document", type: "Document" });
    const start = () => emit(core, "Page.frameStartedNavigating",
      { frameId, loaderId: "replacement-loader", navigationType: "sameDocument", url });
    if (order === "network-first") { request(); start(); }
    else { start(); request(); }
    emit(core, "Page.navigatedWithinDocument", { frameId, url });
    emit(core, "Page.frameStoppedLoading", { frameId });
    await page.getByTestId("commit-token").evaluate(node => { node.textContent = "new-commit"; });
    await expect(api.expectShareable(page, contract, { previousCommitToken: token }))
      .rejects.toMatchObject({ reasonCode: "readiness_timeout" });
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test.each([false, true])("classifies canceled Document with superseding commit %s", async superseded => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    const token = await api.captureCommitToken(page, contract);
    const [core, fetch] = sessions as [CDPSession, CDPSession];
    const { frameTree } = await core.send("Page.getFrameTree");
    const frameId = frameTree.frame.id;
    const requestId = "canceled-document";
    emit(fetch, "Network.requestWillBeSent", { frameId, loaderId: "canceled-loader", requestId, type: "Document" });
    if (superseded) {
      emit(core, "Page.frameStartedNavigating",
        { frameId, loaderId: frameTree.frame.loaderId, navigationType: "differentDocument", url: page.url() });
      emit(core, "Page.frameNavigated", { frame: frameTree.frame });
    }
    emit(fetch, "Network.loadingFailed", { requestId, type: "Document", canceled: true });
    await page.getByTestId("commit-token").evaluate(node => { node.textContent = "new-commit"; });
    const outcome = expect(api.expectShareable(page, contract, { previousCommitToken: token }));
    if (superseded) await outcome.resolves.toMatchObject({ verdict: "PASS" });
    else await outcome.rejects.toMatchObject({ reasonCode: "navigation_failed" });
  } finally {
    await context.close();
  }
});

test.each([true, false])("unresolved main frame blocks a guarded pause with supplied frame ID %s", async withFrame => {
  const { page, sessions, context } = await caller();
  const { PageGuard } = await import("../packages/core/dist/pageGuard.js");
  const contract = fixtureConfig("demo-fixed", server.origin);
  try {
    const guard = await PageGuard.acquire(page, api.parseShareableContract(contract), "runtime", performance.now() + 5000);
    const [core, fetch] = sessions as [CDPSession, CDPSession];
    const { frameTree } = await core.send("Page.getFrameTree");
    const send = vi.spyOn(fetch, "send");
    Reflect.set(guard, "mainFrameId", "");
    emit(fetch, "Fetch.requestPaused", {
      ...(withFrame && { frameId: frameTree.frame.id }),
      requestId: "unresolved-frame", resourceType: "Document", request: { url: page.url() },
    });
    expect(send).toHaveBeenCalledWith("Fetch.failRequest", { requestId: "unresolved-frame", errorReason: "BlockedByClient" });
    Reflect.set(guard, "mainFrameId", frameTree.frame.id);
    expect(guard.boundary()).toBe("wrong_route");
    await expect(guard.release()).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("an unconfirmed Fetch.enable keeps its caller in guarded quarantine", async () => {
  const { page, sessions, context } = await caller();
  const attach = vi.mocked(context.newCDPSession).getMockImplementation()!;
  vi.mocked(context.newCDPSession).mockImplementation(async target => {
    const session = await attach(target);
    if (sessions.length === 2 && target === page) {
      const send = session.send.bind(session);
      vi.spyOn(session, "send").mockImplementation(async (method, params) => {
        const reply = await send(method, params);
        if (method === "Fetch.enable") throw new Error("discarded interception acknowledgement");
        return reply;
      });
    }
    return session;
  });
  try {
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "navigation_failed" });
    await expect(page.goto(server.secondOrigin + "/issues")).rejects.toThrow();
    await expect(initial(page)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("promotion checks the committed frame-tree URL even before its navigation event", async () => {
  const { page, sessions, context } = await caller();
  const contract = fixtureConfig("demo-fixed", server.origin);
  contract.readiness.timeoutMs = 400;
  try {
    await api.captureCommitToken(page, contract);
    await api.cleanupShareableMonitor(page);
    const core = sessions[0]!;
    const send = core.send.bind(core);
    vi.spyOn(core, "send").mockImplementation(async (method, params) => {
      const result = await send(method, params);
      if (method === "Page.getFrameTree") {
        const { frameTree } = result as Awaited<ReturnType<typeof core.send<"Page.getFrameTree">>>;
        return { frameTree: { ...frameTree, frame: { ...frameTree.frame,
          loaderId: "new-committed-loader", url: server.origin + "/login", urlFragment: "#" + "x".repeat(4096),
        } } };
      }
      return result;
    });
    await expect(initial(page, contract)).rejects.toMatchObject({ reasonCode: "wrong_route" });
  } finally {
    await context.close();
  }
});

test.each(["page", "context"] as const)("a %s that attempted routeFromHAR cannot own a baseline", async target => {
  const { page, context } = await caller();
  try {
    const router = target === "page" ? page : context;
    await expect(router.routeFromHAR("tests/absent-lifecycle.har")).rejects.toThrow();
    await expect(api.captureCommitToken(page, fixtureConfig("demo-fixed", server.origin)))
      .rejects.toMatchObject({ reasonCode: "invalid_contract" });
  } finally {
    await context.close();
  }
});

test("an explicit undefined sender-context option is rejected before creating a context", async () => {
  const options = { viewport: undefined } as unknown as Parameters<typeof api.createGuardedSenderContext>[1];
  const count = browser.contexts().length;
  await expect(api.createGuardedSenderContext(browser, options)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
  expect(browser.contexts()).toHaveLength(count);
});

test("an active service-worker registration discovered during initialization prevents a baseline", async () => {
  const { page, sessions, context } = await caller();
  const attach = vi.mocked(context.newCDPSession).getMockImplementation()!;
  vi.mocked(context.newCDPSession).mockImplementation(async target => {
    const session = await attach(target);
    if (sessions.length === 1 && target === page) {
      const send = session.send.bind(session);
      vi.spyOn(session, "send").mockImplementation((method, params) => {
        if (method === "ServiceWorker.enable") {
          emit(session, "ServiceWorker.workerRegistrationUpdated", { registrations: [{ isDeleted: false }] });
        }
        return send(method, params);
      });
    }
    return session;
  });
  try {
    await expect(api.captureCommitToken(page, fixtureConfig("demo-fixed", server.origin)))
      .rejects.toMatchObject({ reasonCode: "invalid_contract" });
    expect(sessions).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("a foreign hook error is rebuilt with sanitized message, cause and stack", async () => {
  const { page, context } = await caller();
  try {
    const foreign = Object.assign(new Error("private-hook-message", { cause: "private-hook-cause" }), {
      reasonCode: "action_failed", stack: "private-hook-stack",
    });
    const error = await withTestingHooks({ onBeforeRecipientReplay: async () => { throw foreign; } },
      () => initial(page)).catch((caught: unknown) => caught);
    expect(error).not.toBe(foreign);
    expect(error).toMatchObject({ reasonCode: "action_failed", sanitizedByCore: true });
    expect(error).not.toHaveProperty("cause");
    expect((error as Error).message + (error as Error).stack).not.toContain("private-hook");
    expect(api.toSanitizedOutcomeError(error)).toBe(error);
  } finally {
    await context.close();
  }
});
