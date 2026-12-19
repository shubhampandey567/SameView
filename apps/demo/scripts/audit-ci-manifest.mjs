import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCiEvidenceManifestV1, parseFidelityReportV1 } from "../../../packages/core/dist/contract.js";

const variants = ["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

export async function auditManifest({ manifestPath, baseDir, expectedCommitSha, expectedFixtureVersion }) {
  const manifest = parseCiEvidenceManifestV1(JSON.parse(await readFile(manifestPath, "utf8")));
  const drifts = [];
  const add = (variant, field, expected, actual) => drifts.push({ variant, field, expected, actual });
  if (manifest.commitSha !== expectedCommitSha) add("", "commitSha", expectedCommitSha, manifest.commitSha);
  if (manifest.fixtureVersion !== expectedFixtureVersion) add("", "fixtureVersion", expectedFixtureVersion, manifest.fixtureVersion);
  for (const variant of variants) {
    const entry = manifest.variants[variant];
    for (const [field, pathField] of [["reportSha256", "reportJsonPath"], ["screenshotSha256", "screenshotPath"]]) {
      const path = resolve(baseDir, "." + entry[pathField]);
      const rel = relative(resolve(baseDir), path);
      if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(`Artifact path escapes baseDir: ${entry[pathField]}`);
      const bytes = await readFile(path);
      const actual = sha(bytes);
      let parsed = true;
      if (field === "reportSha256") {
        try { parseFidelityReportV1(JSON.parse(bytes.toString("utf8"))); }
        catch { parsed = false; }
      }
      if (entry[field] !== actual) add(variant, field, entry[field], actual);
      else if (!parsed) add(variant, field, entry[field], "invalid report JSON/schema");
    }
  }
  return drifts.length ? { ok: false, drifts } : { ok: true, commitSha: manifest.commitSha, fixtureVersion: manifest.fixtureVersion, checkedVariants: 5 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifestPath = resolve(process.argv[2] ?? "apps/demo/public/ci-evidence/manifest.json");
  const baseDir = resolve(process.argv[3] ?? "apps/demo/public");
  const expectedCommitSha = process.env.NEXT_PUBLIC_EXPECTED_COMMIT_SHA;
  const expectedFixtureVersion = process.env.NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION;
  if (!expectedCommitSha || !expectedFixtureVersion) {
    console.error("Set NEXT_PUBLIC_EXPECTED_COMMIT_SHA and NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION.");
    process.exitCode = 2;
  } else {
    try {
      const result = await auditManifest({ manifestPath, baseDir, expectedCommitSha, expectedFixtureVersion });
      console.log(JSON.stringify(result, null, 2));
      if (!result.ok) process.exitCode = 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
