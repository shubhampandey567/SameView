import { createHash } from "node:crypto";
import { builds } from "./queue.mjs";

const root = "/ci-evidence";
const variants = ["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"];
const senderIds = ["#104", "#108"];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGL5//8/AAAA//+rxzhLAAAABklEQVQDAAYOAwJctCtXAAAAAElFTkSuQmCC", "base64");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function createEvidence(origin, commitSha, fixtureVersion) {
  const artifacts = new Map();
  const entries = Object.fromEntries(variants.map((variant) => {
    const build = builds[variant];
    const recipientIds = build.rows ?? (build.storage ? builds.broken.rows : senderIds);
    const recipientValue = build.value ?? (build.storage ? "anyone" : "priya");
    const missingIds = senderIds.filter((id) => !recipientIds.includes(id));
    const extraIds = recipientIds.filter((id) => !senderIds.includes(id));
    const expectedVerdict = variant === "fixed" ? "PASS" : "MISMATCH";
    const issueUrl = `${origin}/issues?assignee=priya`;
    const report = JSON.stringify({
      schemaVersion: "1.0", verdict: expectedVerdict, reasonCode: null,
      requestedUrl: build.storage ? `${origin}/issues` : issueUrl,
      settledUrl: build.storage ? `${origin}/issues` : issueUrl,
      redactedFields: [], exportAvailable: true, exportUnavailableReason: null,
      controlDiffs: [{ controlKey: "assignee", label: "Assignee", type: "select",
        matched: recipientValue === "priya", senderValue: "priya", recipientValue }],
      idDiff: { matched: !missingIds.length && !extraIds.length, senderIds, recipientIds, missingIds, extraIds,
        senderCount: senderIds.length, recipientCount: recipientIds.length,
        missingCount: missingIds.length, extraCount: extraIds.length, orderMismatch: false },
      ...(build.storage ? { reloadDiagnostic: { reloadVerdict: "PASS", storageIllusionSuspected: true } } : {}),
    });
    const reportJsonPath = `${root}/reports/${variant}.json`;
    const screenshotPath = `${root}/screenshots/${variant}.png`;
    artifacts.set(reportJsonPath, { body: report, type: "application/json" });
    artifacts.set(screenshotPath, { body: png, type: "image/png" });
    return [variant, { expectedVerdict, reportJsonPath, reportSha256: sha256(report), screenshotPath, screenshotSha256: sha256(png) }];
  }));

  return (path, scenario) => {
    if (path === `${root}/manifest.json`) {
      if (scenario === "manifest-302") return { status: 302, headers: { location: `${root}/manifest.json?evidence=valid` } };
      const manifest = { schemaVersion: "1.0", commitSha, fixtureVersion, variants: structuredClone(entries) };
      if (scenario === "bad-sha") manifest.commitSha = (commitSha === "f".repeat(40) ? "e" : "f").repeat(40);
      if (scenario === "wrong-variant") {
        manifest.variants.unknown = manifest.variants.fixed;
        delete manifest.variants.fixed;
      }
      if (scenario === "omitted-field") delete manifest.variants.fixed.screenshotPath;
      return { type: "application/json", body: JSON.stringify(manifest) };
    }
    if (scenario === "missing-artifact" && path === entries["deceptive-substitute"].screenshotPath) return { status: 404 };
    return artifacts.get(path) ?? { status: 404 };
  };
}
