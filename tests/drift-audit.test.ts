import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { auditManifest } from "../apps/demo/scripts/audit-ci-manifest.mjs";

const root = process.cwd();
const temp = await mkdtemp(join(tmpdir(), "sameview-drift-"));
afterAll(async () => rm(temp, { recursive: true, force: true }));

test("accepts current CI evidence", async () => {
  const result = await auditManifest({
    manifestPath: resolve(root, "apps/demo/public/ci-evidence/manifest.json"),
    baseDir: resolve(root, "apps/demo/public"),
    expectedCommitSha: JSON.parse(await readFile(resolve(root, "apps/demo/public/ci-evidence/manifest.json"), "utf8")).commitSha,
    expectedFixtureVersion: (await readFile(resolve(root, "fixtures/oracle-builds/VERSION"), "utf8")).trim(),
  });
  expect(result).toMatchObject({ ok: true, checkedVariants: 5 });
});

test("diagnoses a labeled stale broken report manifest", async () => {
  const source = resolve(root, "apps/demo/public/ci-evidence");
  const baseDir = join(temp, "stale-manifest-fixture");
  await cp(source, join(baseDir, "ci-evidence"), { recursive: true });
  const manifestPath = join(baseDir, "ci-evidence/manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const expected = "0".repeat(64);
  const staleCommit = "0".repeat(40);
  manifest.commitSha = staleCommit;
  manifest.variants.broken.reportSha256 = expected;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await writeFile(join(baseDir, "ci-evidence/reports/broken.json"), (await readFile(join(baseDir, "ci-evidence/reports/broken.json"), "utf8")) + "\n");
  const result = await auditManifest({ manifestPath, baseDir, expectedCommitSha: "current-commit", expectedFixtureVersion: "1.0.0" });
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected stale manifest detection");
  expect(result.drifts).toContainEqual({ variant: "broken", field: "reportSha256", expected, actual: expect.any(String) });
  expect(result.drifts).toContainEqual({ variant: "", field: "commitSha", expected: "current-commit", actual: staleCommit });
});
