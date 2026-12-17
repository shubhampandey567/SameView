import { isDeepStrictEqual } from "node:util";
import { Marked } from "marked";
import { compareIds } from "./compare.js";
import { parseFidelityReportV1, type ControlDiff, type ControlSpec, type ControlValue, type FidelityReportV1,
  type PassOrMismatchExportAvailability, type ShareableContract } from "./contract.js";
import { invalidContract } from "./errors.js";
import type { Snapshot } from "./modeA.js";
import { boundedHttpUrl, compilePolicyRegex, matchesDenyPatterns, matchesPublishableId } from "./regexPolicy.js";
import { redactPublicUrl } from "./publicUrl.js";

export function denySourceStrings(contract: ShareableContract): (value: string) => boolean {
  const patterns = (contract.publicSafePolicy.denyPatterns ?? []).map(compilePolicyRegex);
  return value => matchesDenyPatterns(patterns, value);
}

export function assignPublicControlKeys(controls: readonly ControlSpec[], denied: (value: string) => boolean) {
  const claimed = new Set(controls.filter(control =>
    control.publishableLabel === true && !denied(control.id) && !denied(control.label)).map(control => control.id));
  let next = 1;
  return new Map<string, { key: string; label: string; literal: boolean }>(controls.map(control => {
    if (claimed.has(control.id)) return [control.id, { key: control.id, label: control.label, literal: true }] as const;
    while (claimed.has("control-" + next)) next++;
    const key = "control-" + next++;
    return [control.id, { key, label: key, literal: false }] as const;
  }));
}

export function isPublicControlValue(control: ControlSpec, value: ControlValue, denied: (value: string) => boolean): boolean {
  return Boolean(control.publishable && control.publishable.allowedValues.some(allowed => isDeepStrictEqual(allowed, value)) &&
    (Array.isArray(value) ? value.every(item => !denied(item)) : typeof value !== "string" || !denied(value)));
}

export function publicIdRule(contract: ShareableContract, denied: (value: string) => boolean) {
  const rule = contract.results.publishableIds;
  const pattern = rule && rule.mode === "pattern" ? compilePolicyRegex(rule.regex) : null;
  return (id: string) => Boolean(rule && !denied(id) &&
    (rule.mode === "exact" ? rule.allowedIds.includes(id) : pattern && matchesPublishableId(pattern, id)));
}

export type UrlProvenance = { rawRequestedUrl: string | null; rawSettledUrl: string | null };

export function publicUrls(contract: ShareableContract, provenance: UrlProvenance, denied = denySourceStrings(contract)) {
  const { rawRequestedUrl, rawSettledUrl } = provenance;
  const disclose = (raw: string | null) => raw === null
    ? null : redactPublicUrl(raw, contract.baseOrigin, contract.publicSafePolicy, denied);
  const requestedUrl = disclose(rawRequestedUrl);
  const settledUrl = disclose(rawSettledUrl);
  const redactedFields: string[] = [];
  if (rawRequestedUrl !== null && requestedUrl === null) redactedFields.push("requestedUrl");
  if (rawSettledUrl !== null && settledUrl === null) redactedFields.push("settledUrl");
  return { requestedUrl, settledUrl, redactedFields };
}

export function publicComparison(contract: ShareableContract, sender: Snapshot, recipient: Snapshot,
  provenance: UrlProvenance, availability: PassOrMismatchExportAvailability):
  Extract<FidelityReportV1, { verdict: "PASS" | "MISMATCH" }> {
  const denied = denySourceStrings(contract);
  const { requestedUrl, settledUrl, redactedFields } = publicUrls(contract, provenance);
  const keys = assignPublicControlKeys(contract.controls, denied);
  const controlDiffs: ControlDiff[] = contract.controls.map(control => {
    const senderValue = sender.controls[control.id]!;
    const recipientValue = recipient.controls[control.id]!;
    const { key: controlKey, label, literal } = keys.get(control.id)!;
    const senderApproved = isPublicControlValue(control, senderValue, denied);
    const recipientApproved = isPublicControlValue(control, recipientValue, denied);
    if (!literal || !senderApproved || !recipientApproved) redactedFields.push(controlKey);
    return {
      controlKey, type: control.type, label, matched: isDeepStrictEqual(senderValue, recipientValue),
      senderValue: senderApproved ? senderValue : "[REDACTED]",
      recipientValue: recipientApproved ? recipientValue : "[REDACTED]",
    };
  });
  const diff = compareIds(sender.ids, recipient.ids);
  const counts = contract.results.publishableCount === true;
  const ids = counts && [...sender.ids, ...recipient.ids].every(publicIdRule(contract, denied));
  if (!counts || !ids) redactedFields.push("idDiff");
  return {
    schemaVersion: "1.0", verdict: diff.matched && controlDiffs.every(control => control.matched) ? "PASS" : "MISMATCH",
    reasonCode: null, requestedUrl, settledUrl, controlDiffs, redactedFields: [...new Set(redactedFields)],
    ...availability,
    idDiff: {
      matched: diff.matched, senderCount: counts ? diff.senderCount : null, recipientCount: counts ? diff.recipientCount : null,
      missingCount: counts ? diff.missingCount : null, extraCount: counts ? diff.extraCount : null,
      missingIds: ids ? diff.missingIds : null, extraIds: ids ? diff.extraIds : null,
      senderIds: ids ? diff.senderIds : null, recipientIds: ids ? diff.recipientIds : null,
      orderMismatch: counts ? diff.orderMismatch : null,
    },
  };
}

export function renderJsonReport(report: FidelityReportV1): string {
  return JSON.stringify(parseFidelityReportV1(report), null, 2);
}

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeMarkup = (value: string) => value.replace(/[&<>"']/gu, char => entities[char]!);

function reportSummary(report: FidelityReportV1): string {
  return [report.verdict, ...report.controlDiffs?.map(diff => diff.label) ?? []].join(" · ");
}

export function renderHtmlReport(report: FidelityReportV1): string {
  const clean = parseFidelityReportV1(report);
  return `<article><h1>${escapeMarkup(reportSummary(clean))}</h1><pre>${escapeMarkup(renderJsonReport(clean))}</pre></article>`;
}

export function renderSvgReport(report: FidelityReportV1): string {
  const text = reportSummary(parseFidelityReportV1(report));
  const xml = text.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "�");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="32"><text x="8" y="21">${escapeMarkup(xml)}</text></svg>`;
}

const markdown = new Marked();

export function renderMarkdownReport(report: FidelityReportV1): string {
  const clean = parseFidelityReportV1(report);
  const body = JSON.stringify(clean).replace(/[^A-Za-z0-9 ]/gu, char => `&#${char.codePointAt(0)};`);
  const links = [clean.requestedUrl, clean.settledUrl].flatMap((url, index) =>
    url && boundedHttpUrl(url)?.href === url && !/\s/u.test(url)
      ? [{ url, label: index === 0 ? "Requested URL" : "Settled URL" }]
      : []);
  const text = [`# ${clean.verdict}`, ...links.map(({ url, label }) => `[${label}](<${url.replace(/[<>\\]/gu, "\\$&")}>)`),
    body].join("\n\n");
  const actual: string[] = [];
  let unsafe = false;
  markdown.walkTokens(markdown.lexer(text), token => {
    if (token.type === "link") actual.push(token.href);
    if (token.type === "html" || token.type === "image") unsafe = true;
  });
  if (unsafe || !isDeepStrictEqual(actual, links.map(link => link.url))) throw invalidContract();
  return text;
}
