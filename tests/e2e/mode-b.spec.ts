import { setTimeout as sleep } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { test as guardedTest, expect } from "sameview/fixture";
import { captureCommitToken, expectShareable, type ShareableContract } from "sameview";
import { withTestingHooks } from "sameview/testing";
import { fixtureConfig } from "../../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../../fixtures/oracle-builds/server.mjs";
import { PageGuard } from "../../packages/core/dist/pageGuard.js";
import { takeModeAEvalDelay } from "../../packages/core/dist/testing.js";

const test = guardedTest.extend<{ contract: ShareableContract }>({
  contract: async ({ page }, use) => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      await page.goto(server.origin + "/issues?assignee=priya");
      const contract: ShareableContract = fixtureConfig("modeB-single-docId-recover", server.origin);
      contract.readiness.timeoutMs = 500;
      await use(contract);
    } finally {
      await server.close();
    }
  },
});

const initialLoad = { transitionMode: "initial-load" } as const;

for (const target of ["render-rev", "dataset-rev", "queue-root"]) {
  for (const shape of ["missing", "blank", "ambiguous"]) {
    if (target === "queue-root" && shape === "blank") continue;
    test(`Mode B classifies ${shape} ${target} at the deadline`, async ({ page, contract }) => {
      await page.getByTestId(target).evaluate((element, shape) => {
        if (shape === "missing") element.removeAttribute("data-testid");
        if (shape === "blank") element.textContent = "   ";
        if (shape === "ambiguous") {
          const copy = element.cloneNode(false);
          copy.textContent = "duplicate";
          element.after(copy);
        }
      }, shape);
      await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({
        reasonCode: shape === "ambiguous" ? "ambiguous_locator" : "missing_locator",
      });
    });
  }
}

test("Mode B readiness cardinality requires a nonblank revision fence", async ({ page, contract }) => {
  await page.getByTestId("queue-root").evaluate(element => element.removeAttribute("data-testid"));
  await page.getByTestId("render-rev").evaluate(element => { element.textContent = ""; });
  await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({ reasonCode: "readiness_timeout" });
});

test("Mode B times out on an unchanged token before classifying invalid result IDs", async ({ page, contract }) => {
  const previousCommitToken = await captureCommitToken(page, contract);
  await page.getByRole("listitem").first().evaluate(element => element.removeAttribute("data-id"));
  await expect(expectShareable(page, contract, { previousCommitToken }))
    .rejects.toMatchObject({ reasonCode: "readiness_timeout" });
});

test("Mode B drops a cached readiness error if the revision becomes ambiguous in the terminal probe", async ({ page, contract }) => {
  await page.getByTestId("queue-root").evaluate(element => element.removeAttribute("data-testid"));
  const evaluate = PageGuard.prototype.evaluate;
  let probed = false;
  PageGuard.prototype.evaluate = async function <T>(this: PageGuard, expression: string, deadline: number, context?: string) {
    if (expression.includes('"expectedPredicate":"count_eq_1"')) {
      await page.getByTestId("render-rev").evaluate(element => element.after(element.cloneNode(true)));
      probed = true;
    }
    return evaluate.bind(this)<T>(expression, deadline, context);
  };
  try {
    await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({ reasonCode: "readiness_timeout" });
    expect(probed).toBe(true);
  } finally {
    PageGuard.prototype.evaluate = evaluate;
  }
});

for (const state of ["unsettled", "ambiguous", "pending"] as const) {
  test(`Mode B rechecks cached revision errors when the terminal document becomes ${state}`, async ({ page, contract }) => {
    await page.getByTestId("render-rev").evaluate(element => { element.textContent = " "; });
    const evaluate = PageGuard.prototype.evaluate;
    let probed = false;
    PageGuard.prototype.evaluate = async function <T>(this: PageGuard, expression: string, deadline: number, context?: string) {
      if (!probed && expression.includes('"field":"revisionLocator"')) {
        await page.evaluate(state => {
          const readiness = document.querySelector('[data-testid="queue-root"]')!;
          if (state === "unsettled") readiness.setAttribute("data-ready", "false");
          if (state === "ambiguous") {
            const copy = readiness.cloneNode(false);
            copy.textContent = "duplicate";
            readiness.after(copy);
          }
          if (state === "pending") document.querySelector('[data-testid="render-rev"]')!.textContent = "pending:r2";
        }, state);
        probed = true;
      }
      return evaluate.bind(this)<T>(expression, deadline, context);
    };
    try {
      await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({
        reasonCode: state === "pending" ? "unstable_render_revision" : "readiness_timeout",
      });
      expect(probed).toBe(true);
    } finally {
      PageGuard.prototype.evaluate = evaluate;
    }
  });
}

for (const shift of ["", "pending:r2", "r2", "reload", "reject"] as const) {
  test(`Mode B retries after a post-bracket shift to ${JSON.stringify(shift)}`, async ({ page, contract }) => {
    contract.readiness.timeoutMs = 2_000;
    const getByRole = page.getByRole.bind(page);
    let attempts = 0;
    page.getByRole = (...args) => {
      const locator = getByRole(...args);
      const evaluateAll = locator.evaluateAll.bind(locator);
      locator.evaluateAll = async (...args) => {
        if (++attempts === 1) {
          if (shift === "reject") throw new Error("Transient locator rejection");
          if (shift === "reload") await page.reload();
          else await page.evaluate(shift => {
            const revision = document.querySelector('[data-testid="render-rev"]')!;
            revision.textContent = shift;
            if (shift !== "r2") setTimeout(() => { revision.textContent = "r2"; }, 100);
          }, shift);
        }
        return evaluateAll(...args);
      };
      return locator;
    };
    await expect(expectShareable(page, contract, initialLoad)).resolves.toMatchObject({ verdict: "PASS" });
    expect(attempts).toBeGreaterThan(1);
  });
}

test("Mode B classifies sustained same-URL document replacements as unstable", async ({ page, contract }) => {
  const getByRole = page.getByRole.bind(page);
  let replacements = 0;
  page.getByRole = (...args) => {
    const locator = getByRole(...args);
    const evaluateAll = locator.evaluateAll.bind(locator);
    locator.evaluateAll = async (...args) => {
      await page.reload();
      replacements++;
      return evaluateAll(...args);
    };
    return locator;
  };
  await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({ reasonCode: "unstable_render_revision" });
  expect(replacements).toBeGreaterThan(1);
});

test("Mode B rechecks a fenced dataset error after transient locator rejections", async ({ page, contract }) => {
  await page.getByTestId("dataset-rev").evaluate(element => { element.textContent = " "; });
  const getByRole = page.getByRole.bind(page);
  let attempts = 0;
  page.getByRole = (...args) => {
    if (++attempts > 1) throw new Error("Transient role resolution failure");
    return getByRole(...args);
  };
  await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({ reasonCode: "missing_locator" });
  expect(attempts).toBeGreaterThan(1);
});

for (const behavior of ["transient", "sustained"]) {
  test(`Mode B classifies a ${behavior} pending revision on an unsettled document`, async ({ page, contract }) => {
    await page.evaluate(behavior => {
      document.querySelector('[data-testid="queue-root"]')!.setAttribute("data-ready", "false");
      const revision = document.querySelector('[data-testid="render-rev"]')!;
      revision.textContent = "pending:r1";
      if (behavior === "transient") setTimeout(() => { revision.textContent = "r2"; }, 200);
    }, behavior);
    await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({
      reasonCode: behavior === "transient" ? "readiness_timeout" : "unstable_render_revision",
    });
  });
}

for (const behavior of ["never", "fulfill", "reject"] as const) {
  test(`Mode B bounds a ${behavior} locator evaluation by the deadline`, async ({ page, contract }) => {
    const getByRole = page.getByRole.bind(page);
    let entered = false;
    page.getByRole = (...args) => {
      const locator = getByRole(...args);
      const evaluateAll = locator.evaluateAll.bind(locator);
      locator.evaluateAll = async (...args) => {
        entered = true;
        if (behavior === "never") return new Promise<never>(() => {});
        const value = await evaluateAll(...args);
        // Keep the runner timer queued so the post-await clock check decides the outcome.
        const afterDeadline = performance.now() + contract.readiness.timeoutMs!;
        while (performance.now() < afterDeadline) { /* Wait on the monotonic clock. */ }
        if (behavior === "reject") throw new Error("Late locator rejection");
        return value;
      };
      return locator;
    };
    await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({ reasonCode: "readiness_timeout" });
    expect(entered).toBe(true);
  });
}

for (const settleBehavior of ["fulfill", "reject"] as const) {
  test(`Mode A discards delayed ${settleBehavior} and isolates concurrent hook scopes`, async ({ page, context, contract }) => {
    const other = await context.newPage();
    await other.goto(page.url());
    delete contract.readiness.revisionLocator;
    contract.results.row = { kind: "testId", value: "issue-row" };
    const fast = structuredClone(contract);
    fast.readiness.timeoutMs = 2_000;
    contract.readiness.timeoutMs = 250;
    let replays = 0;
    await Promise.all([
      withTestingHooks({ modeAEvalDelayOnce: { callIndex: 1, delayMs: 400, settleBehavior } }, async () => {
        await expect(expectShareable(page, contract, initialLoad)).rejects.toMatchObject({ reasonCode: "readiness_timeout" });
        expect(takeModeAEvalDelay()).toBeUndefined();
      }),
      expect(withTestingHooks({ onBeforeRecipientReplay: async () => { replays++; } },
        () => expectShareable(other, fast, initialLoad))).resolves.toMatchObject({ verdict: "PASS" }),
    ]);
    expect(replays).toBe(1);
    await sleep(400); // Let the losing await settle while the test still observes unhandled rejections.
  });
}
