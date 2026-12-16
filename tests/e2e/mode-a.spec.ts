import { test, expect } from "sameview/fixture";
import { checkShareable } from "sameview";
import { fixtureConfig } from "../../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../../fixtures/oracle-builds/server.mjs";

test.use({
  serviceWorkers: "allow",
  httpCredentials: { username: "sender", password: "sameview" },
  extraHTTPHeaders: { "x-sameview-parent": "1" },
});

test("guarded sender fixture keeps worker credentials out of the replay process", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "fixed" });
  try {
    await page.context().addCookies([{ name: "sameview-sender", value: "1", url: server.origin }]);
    await expect(checkShareable(page, fixtureConfig("isolation-http-401", server.origin)))
      .rejects.toMatchObject({ reasonCode: "missing_route_container" });
    expect(server.requests).toContainEqual(expect.objectContaining({
      path: "/isolation-http-401", authorization: true, cookie: true, parentHeader: true, status: 200,
    }));
    expect(server.requests.filter(({ search, path }) => path === "/isolation-http-401" && search.includes("assignee")))
      .toEqual([expect.objectContaining({ authorization: false, cookie: false, parentHeader: false, status: 401 })]);
  } finally {
    await server.close();
  }
});
