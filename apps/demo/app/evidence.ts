import { parseCiEvidenceManifestV1, parseFidelityReportV1, type DemoVariantKey, type FidelityReportV1 } from "sameview/contract";

export const variants = ["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"] as const;
export const senderIds = ["#104", "#108"];
export const allIds = ["#102", "#104", "#108", "#111", "#114", "#119", "#122"];
export function recipientView(variant: DemoVariantKey) {
  const value = variant === "broken" || variant === "storage-illusion" ? "anyone" : "priya";
  const ids = variant === "fixed" ? senderIds : variant === "deceptive-substitute" ? ["#104", "#119"] : allIds;
  return { value, ids };
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function VerifyVariantReport(variant: DemoVariantKey, report: FidelityReportV1) {
  const { value, ids } = recipientView(variant);
  const missingIds = senderIds.filter(id => !ids.includes(id));
  const extraIds = ids.filter(id => !senderIds.includes(id));
  const expectedVerdict = variant === "fixed" ? "PASS" : "MISMATCH";
  if (report.verdict !== expectedVerdict) throw new Error(variant + " parsed-verdict mismatch");
  const assignee = report.controlDiffs.find(diff => diff.controlKey === "assignee");
  const chip = report.controlDiffs.find(diff => diff.controlKey === "assigneeChip");
  const label = value === "priya" ? "Priya" : "Anyone";
  if (!assignee || assignee.type !== "select" || assignee.senderValue !== "priya" || assignee.recipientValue !== value ||
      assignee.matched !== (value === "priya") || report.controlDiffs.length !== 2 ||
      !chip || chip.type !== "chip" || chip.senderValue !== "Priya" || chip.recipientValue !== label || chip.matched !== (label === "Priya"))
    throw new Error(variant + " control diff mismatch");
  const diff = report.idDiff;
  if (!equal(diff.senderIds, senderIds) || !equal(diff.recipientIds, ids) ||
      !equal(diff.missingIds, missingIds) || !equal(diff.extraIds, extraIds) ||
      diff.senderCount !== 2 || diff.recipientCount !== ids.length || diff.missingCount !== missingIds.length ||
      diff.extraCount !== extraIds.length || diff.orderMismatch !== false || diff.matched !== (variant === "fixed"))
    throw new Error(variant + " ID diff mismatch");
  if (variant === "storage-illusion") {
    if (report.verdict !== "MISMATCH" || report.reloadDiagnostic?.reloadVerdict !== "PASS" ||
        report.reloadDiagnostic.storageIllusionSuspected !== true || Object.hasOwn(report.reloadDiagnostic, "reloadReason"))
      throw new Error(variant + " reload mismatch");
  } else if (Object.hasOwn(report, "reloadDiagnostic")) throw new Error(variant + " unexpected reload");
}
async function fetchBytes(path: string, digest?: string) {
  let response: Response;
  try { response = await fetch((process.env.NEXT_PUBLIC_BASE_PATH || "") + path, { redirect: "error", cache: "no-store" }); }
  catch { throw new Error("Fetch failure " + path); }
  if (!response.ok || response.redirected || new URL(response.url).origin !== location.origin)
    throw new Error("Fetch failure " + response.status + " " + path);
  const bytes = await response.arrayBuffer();
  if (digest) {
    const actual = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
    if (actual !== digest) throw new Error("SHA-256 mismatch " + path);
  }
  return bytes;
}
function parseJson(bytes: ArrayBuffer) { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
export async function verifyEvidence() {
  const manifestBytes = await fetchBytes("/ci-evidence/manifest.json");
  let manifest;
  try { manifest = parseCiEvidenceManifestV1(parseJson(manifestBytes)); }
  catch { throw new Error("Manifest schema validation failed"); }
  if (manifest.commitSha !== process.env.NEXT_PUBLIC_EXPECTED_COMMIT_SHA) throw new Error("Commit SHA mismatch");
  if (manifest.fixtureVersion !== process.env.NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION) throw new Error("Fixture version mismatch");
  return Promise.all(variants.map(async variant => {
    const entry = manifest.variants[variant];
    const [json, png] = await Promise.all([fetchBytes(entry.reportJsonPath, entry.reportSha256), fetchBytes(entry.screenshotPath, entry.screenshotSha256)]);
    let report;
    try { report = parseFidelityReportV1(parseJson(json)); }
    catch { throw new Error(variant + " report schema validation failed"); }
    if (report.verdict !== entry.expectedVerdict) throw new Error(variant + " parsed-verdict mismatch");
    VerifyVariantReport(variant, report);
    if (!equal(Array.from(new Uint8Array(png, 0, Math.min(8, png.byteLength))), [137,80,78,71,13,10,26,10]))
      throw new Error(variant + " invalid PNG bytes");
    const blob = new Blob([png], { type: "image/png" });
    try { const bitmap = await createImageBitmap(blob); bitmap.close(); }
    catch { throw new Error(variant + " invalid PNG bytes"); }
    return { variant, report, blob };
  }));
}
