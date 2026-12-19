import { expect, test } from "@playwright/test";
import { startFixtureServer } from "../../fixtures/oracle-builds/server.mjs";

test("clean recipient opens the public queue without sender storage access", async ({ browser }) => {
  const fixture = await startFixtureServer({ port: 0, build: "storage-illusion" });
  const context = await browser.newContext();
  const storageReads: string[] = [];
  await context.addInitScript(() => {
    const reads = [] as string[];
    Object.defineProperty(window, "__sameviewStorageReads", { value: reads });
    for (const name of ["localStorage", "sessionStorage"] as const) {
      const storage = window[name];
      const proxy = new Proxy(storage, {
        get(target, property) {
          if (property === "getItem" || property === "setItem" || property === "removeItem") {
            return (...args: string[]) => {
              (window as typeof window & { __sameviewStorageReads: string[] }).__sameviewStorageReads.push(`${name}.${String(property)}`);
              return Reflect.apply(Reflect.get(target, property), target, args);
            };
          }
          return Reflect.get(target, property, target);
        },
      });
      Object.defineProperty(window, name, { configurable: true, value: proxy });
    }
  });
  try {
    const page = await context.newPage();
    await page.goto(`${fixture.origin}/?mode=storage-illusion&recipient=clean`);
    await expect(page.getByTestId("assignee-chip")).toHaveAttribute("data-chip-label", "Anyone");
    await expect(page.getByTestId("issue-row")).toHaveCount(7);
    for (const row of await page.getByTestId("issue-row").all()) await expect(row).toHaveAttribute("data-id", /^#/);
    storageReads.push(...await page.evaluate(() =>
      (window as typeof window & { __sameviewStorageReads: string[] }).__sameviewStorageReads));
    expect(storageReads).toEqual([]);
  } finally {
    await context.close();
    await fixture.close();
  }
});
