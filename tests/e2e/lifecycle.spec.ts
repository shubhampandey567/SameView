import { test, expect } from "sameview/fixture";
import * as api from "sameview";
import { resetTestingHooks, withTestingHooks } from "sameview/testing";
import { fixtureConfig } from "../../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../../fixtures/oracle-builds/server.mjs";

test("closing the tab during a real reload keeps the primary mismatch report", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "reload-page-closed" });
  try {
    const contract = fixtureConfig("reload-page-closed", server.origin);
    await page.goto(server.origin + "/issues");
    const previousCommitToken = await api.captureCommitToken(page, contract);
    await page.getByTestId("assignee-select").selectOption("priya");
    const diagnostic = expect(api.expectShareable(page, contract, { previousCommitToken, diagnoseStorageIllusion: true }))
      .rejects.toMatchObject({
        report: { verdict: "MISMATCH", reloadDiagnostic: {
          reloadVerdict: "INCOMPLETE", reloadReason: "page_closed", storageIllusionSuspected: false,
        } },
      });
    await Promise.all([
      diagnostic,
      expect(page.getByTestId("queue-root")).toHaveAttribute("data-reload-pending", "true").then(() => page.close()),
    ]);
  } finally {
    await server.close();
  }
});

test("reset keeps the outer testing scope locked until the callback exits", async () => {
  await withTestingHooks({}, async () => {
    resetTestingHooks();
    await Promise.resolve();
    expect(() => withTestingHooks({}, () => {})).toThrow();
  });
  expect(() => withTestingHooks({}, () => {})).not.toThrow();
});

for (const tokenSource of ["locator", "observer"] as const) {
  test(`${tokenSource} post-action requires the matching lease and preserves it across rejected calls`, async ({ page }) => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      const contract = fixtureConfig("demo-fixed", server.origin);
      if (tokenSource === "observer") delete contract.readiness.commitTokenLocator;
      await page.goto(server.origin + "/issues");
      const call = (previousCommitToken: string) => api.expectShareable(page, contract, { previousCommitToken });
      await expect(call("unleased")).rejects.toMatchObject({ reasonCode: "invalid_contract" });
      const token = await api.captureCommitToken(page, contract);
      await expect(api.captureCommitToken(page, contract)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
      await expect(call(token + "mismatch")).rejects.toMatchObject({ reasonCode: "invalid_contract" });
      await expect(api.expectShareable(page, contract, { transitionMode: "initial-load" }))
        .rejects.toMatchObject({ reasonCode: "invalid_contract" });
      await page.getByTestId("assignee-select").selectOption("priya");
      if (tokenSource === "observer") {
        await page.evaluate(() => {
          const readiness = document.querySelector('[data-testid="queue-root"]');
          if (!readiness) return;
          const replacement = readiness.cloneNode(false) as HTMLElement;
          delete replacement.dataset.testid;
          replacement.append(...readiness.childNodes);
          readiness.replaceWith(replacement);
          setTimeout(() => { replacement.dataset.testid = "queue-root"; }, 20);
        });
      }
      await expect(call(token)).resolves.toMatchObject({ verdict: "PASS" });
      await expect(api.expectShareable(page, contract, { transitionMode: "initial-load" }))
        .resolves.toMatchObject({ verdict: "PASS" });
    } finally {
      await server.close();
    }
  });
}

for (const fault of ["faultRetirementOnceInTeardown", "faultCleanupOnceInTeardown"] as const) {
  test(`${fault} rejects primary success and determines page reuse`, async ({ page }) => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      const contract = fixtureConfig("demo-fixed", server.origin);
      await page.goto(server.origin + "/issues?assignee=priya");
      const check = () => api.expectShareable(page, contract, { transitionMode: "initial-load" });
      await expect(withTestingHooks({ [fault]: true }, check)).rejects.toMatchObject({ reasonCode: "invalid_contract" });
      if (fault === "faultCleanupOnceInTeardown") await expect(check()).resolves.toMatchObject({ verdict: "PASS" });
      else await expect(check()).rejects.toMatchObject({ reasonCode: "invalid_contract" });
    } finally {
      await server.close();
    }
  });
}

test("page scripts and multi-batch moves cannot advance an observer lease", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  try {
    await page.goto(server.origin + "/issues?assignee=priya");
    const contract = fixtureConfig("demo-fixed", server.origin);
    delete contract.readiness.commitTokenLocator;
    contract.readiness.timeoutMs = 350;
    const token = await api.captureCommitToken(page, contract);
    await page.evaluate(async () => {
      Object.assign(window, { sameviewDocument: { identity: () => "forged" }, ensureIsolatedWorldReady: () => false });
      window.MutationObserver = class extends MutationObserver { override observe() {} };
      const root = document.querySelector('[data-testid="queue-root"]')!;
      const parent = root.parentNode!;
      root.remove();
      await new Promise(resolve => setTimeout(resolve, 30));
      parent.appendChild(root);
    });
    await expect(api.expectShareable(page, contract, { previousCommitToken: token }))
      .rejects.toMatchObject({ reasonCode: "readiness_timeout" });
  } finally {
    await server.close();
  }
});

test("cleanup adopts a lease and preserves a marked primary error through retirement failure", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  try {
    await page.goto(server.origin + "/issues?assignee=priya");
    const contract = fixtureConfig("demo-fixed", server.origin);
    await api.captureCommitToken(page, contract);
    await expect(withTestingHooks({ faultCleanupOnceInTeardown: true }, () => api.cleanupShareableMonitor(page)))
      .rejects.toMatchObject({ reasonCode: "invalid_contract" });
    await api.captureCommitToken(page, contract);
    await api.cleanupShareableMonitor(page);
    const primary = api.toSanitizedOutcomeError({ verdict: "MISMATCH" });
    const check = () => api.expectShareable(page, contract, { transitionMode: "initial-load" });
    await expect(withTestingHooks({
      faultRetirementOnceInTeardown: true, onBeforeRecipientReplay: async () => { throw primary; },
    }, check)).rejects.toBe(primary);
  } finally {
    await server.close();
  }
});

test("sender precondition failure records only captured URL provenance", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  try {
    await page.goto(server.origin + "/issues?private=never-publish-this");
    const contract = fixtureConfig("demo-fixed", server.origin);
    await expect(api.expectShareable(page, contract, { transitionMode: "initial-load" }))
      .rejects.toMatchObject({
        reasonCode: "sender_precondition_failed",
        report: { requestedUrl: null, settledUrl: null, redactedFields: ["requestedUrl"] },
      });
  } finally {
    await server.close();
  }
});

test("accepts Mode B bracketed role rows on a preloaded caller page", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  try {
    await page.goto(server.origin + "/issues?assignee=priya");
    const contract = fixtureConfig("modeB-single-docId-recover", server.origin);
    await expect(api.expectShareable(page, contract, { transitionMode: "initial-load" }))
      .resolves.toMatchObject({ verdict: "PASS", idDiff: { senderIds: ["#104", "#108"] } });
  } finally {
    await server.close();
  }
});

for (const mode of ["A", "B"] as const) {
  for (const count of [0, 2]) {
    test(`Mode ${mode} baselines and initial checks classify ${count} readiness elements`, async ({ page }) => {
      const server = await startFixtureServer({ port: 0, build: "fixed" });
      try {
        await page.goto(server.origin + "/issues?assignee=priya");
        const contract = fixtureConfig(mode === "A" ? "demo-fixed" : "modeB-single-docId-recover", server.origin);
        contract.readiness.timeoutMs = 400;
        await page.evaluate(cardinality => {
          const root = document.querySelector('[data-testid="queue-root"]')!;
          if (cardinality === 0) root.removeAttribute("data-testid");
          else {
            const marker = root.cloneNode(false);
            marker.textContent = "Second readiness marker";
            root.after(marker);
          }
        }, count);
        const error = { reasonCode: count === 0 ? "missing_locator" : "ambiguous_locator" };
        await expect(api.captureCommitToken(page, contract)).rejects.toMatchObject(error);
        await expect(api.expectShareable(page, contract, { transitionMode: "initial-load" })).rejects.toMatchObject(error);
      } finally {
        await server.close();
      }
    });
  }
}

for (const kind of ["unsettled", "blank-token"] as const) {
  test(`${kind} baseline fails without stranding the caller page`, async ({ page }) => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      await page.goto(server.origin + "/issues?assignee=priya");
      const contract = fixtureConfig("demo-fixed", server.origin);
      contract.readiness.timeoutMs = 400;
      const selector = kind === "unsettled" ? "queue-root" : "commit-token";
      const element = page.getByTestId(selector);
      const original = await element.textContent();
      await element.evaluate((node, state) => {
        if (state === "unsettled") node.setAttribute("data-ready", "false");
        else node.textContent = " ";
      }, kind);
      await expect(api.captureCommitToken(page, contract)).rejects.toMatchObject({
        reasonCode: kind === "unsettled" ? "readiness_timeout" : "missing_locator",
      });
      await element.evaluate((node, options) => {
        if (options.kind === "unsettled") node.setAttribute("data-ready", "true");
        else node.textContent = options.original;
      }, { kind, original });
      await expect(api.captureCommitToken(page, contract)).resolves.toEqual(expect.any(String));
    } finally {
      await server.close();
    }
  });
}

test("a real replay mismatch survives epoch retirement failure", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "deceptive-substitute" });
  try {
    await page.goto(server.origin + "/issues");
    const contract = fixtureConfig("demo-deceptive-substitute", server.origin);
    const token = await api.captureCommitToken(page, contract);
    await page.getByTestId("assignee-select").selectOption("priya");
    await expect(withTestingHooks({ faultRetirementOnceInTeardown: true },
      () => api.expectShareable(page, contract, { previousCommitToken: token })))
      .rejects.toMatchObject({ verdict: "MISMATCH", report: { idDiff: { missingIds: ["#108"], extraIds: ["#119"] } } });
  } finally {
    await server.close();
  }
});
