import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { incompleteReport, parseFidelityReportV1 } from "sameview";
import { encodeReplayFrame, runReplayWorker } from "sameview/worker";

const senderIds = ["#104", "#108"];
const allIds = ["#102", "#104", "#108", "#111", "#114", "#119", "#122"];
const extraIds = ["#102", "#111", "#114", "#119", "#122"];

export const demoVariants = [
  { id: "demo-fixed", build: "fixed", value: "priya", chip: "Priya", ids: senderIds, missing: [], extra: [], order: false, verdict: "PASS" },
  { id: "demo-broken", build: "broken", value: "anyone", chip: "Anyone", ids: allIds, missing: [], extra: extraIds, order: false, verdict: "MISMATCH" },
  { id: "demo-deceptive-substitute", build: "deceptive-substitute", value: "priya", chip: "Priya", ids: ["#104", "#119"],
    missing: ["#108"], extra: ["#119"], order: false, verdict: "MISMATCH" },
  { id: "order-swap", build: "order-swap", value: "priya", chip: "Priya", ids: ["#108", "#104"],
    missing: [], extra: [], order: true, verdict: "MISMATCH" },
  { id: "storage-illusion", build: "storage-illusion", value: "anyone", chip: "Anyone", ids: allIds,
    missing: [], extra: extraIds, order: false, verdict: "MISMATCH" },
] as const;

function verifyVariant(variant: (typeof demoVariants)[number], input: unknown) {
  const report = parseFidelityReportV1(input);
  if (report.verdict === "INCOMPLETE") throw new Error("Incomplete demo check");
  const { controlDiffs, idDiff } = report;
  const controls = controlDiffs.map(({ senderValue, recipientValue, matched }) => [senderValue, recipientValue, matched]);
  const reloadMatches = variant.id === "storage-illusion"
    ? report.reloadDiagnostic?.reloadVerdict === "PASS" && report.reloadDiagnostic.storageIllusionSuspected
    : !Object.hasOwn(report, "reloadDiagnostic");
  if (report.verdict !== variant.verdict || !reloadMatches ||
      !isDeepStrictEqual(controls, [["priya", variant.value, variant.value === "priya"], ["Priya", variant.chip, variant.chip === "Priya"]]) ||
      !isDeepStrictEqual(idDiff, {
        matched: variant.verdict === "PASS", senderIds, senderCount: senderIds.length,
        recipientIds: variant.ids, recipientCount: variant.ids.length, missingIds: variant.missing,
        missingCount: variant.missing.length, extraIds: variant.extra, extraCount: variant.extra.length,
        orderMismatch: variant.order,
      })) throw new Error("Unexpected demo check result");
  return { id: variant.id, report };
}

export async function demo() {
  try {
    const worker = fileURLToPath(new URL("./demoWorker.js", import.meta.url));
    const result = await runReplayWorker([worker], encodeReplayFrame({}), 40_000);
    if (!Array.isArray(result) || result.length !== demoVariants.length) throw new Error("Invalid demo result");
    return { verdict: "PASS" as const, variants: demoVariants.map((variant, index) => verifyVariant(variant, result[index])) };
  } catch {
    return incompleteReport("navigation_failed");
  }
}
