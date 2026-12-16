import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import type { ElementHandle } from "playwright";
import type { ControlValue, LocatorDescriptor, ShareableContract } from "./contract.js";
import { DeadlineExpired, raceWithDeadline } from "./deadline.js";
import { invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import type { PageGuard } from "./pageGuard.js";
import { getTestingHooks } from "./testing.js";

export type Snapshot = {
  href: string;
  docId: string;
  token: string;
  datasetRevision: string | null;
  controls: Record<string, ControlValue>;
  ids: string[];
};

export function modeAContract(contract: ShareableContract): ShareableContract {
  const descriptors = [
    contract.results.container, contract.results.row, contract.results.emptyMarkerLocator,
    ...contract.controls.flatMap(control => [control.locator, control.itemLocator]),
  ];
  if (!contract.readiness.commitTokenLocator ||
      descriptors.some(locator => locator?.kind === "role" || locator?.kind === "label")) throw invalidContract();
  return contract;
}

export const phaseDeadline = (contract: ShareableContract) => performance.now() + (contract.readiness.timeoutMs ?? 5_000);

function inBrowserMatches(locator: LocatorDescriptor, root: Document | Element = document): Element[] {
  if (locator.kind !== "css" && locator.kind !== "testId") return [];
  const nodes = root.querySelectorAll(locator.kind === "css" ? locator.selector : "[data-testid]");
  return Array.from(nodes).filter(element => element !== root && root.contains(element) &&
    element.getRootNode() === document &&
    (locator.kind !== "testId" || element.getAttribute("data-testid") === locator.value) &&
    getComputedStyle(element).visibility === "visible" &&
    element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0);
}

export async function validateBrowserSelectors(guard: PageGuard, contract: ShareableContract, deadline: number): Promise<void> {
  const descriptors = [
    contract.readiness.locator, contract.readiness.commitTokenLocator, contract.datasetRevision?.locator,
    contract.results.container, contract.results.row, contract.results.emptyMarkerLocator,
    ...contract.controls.flatMap(control => [control.locator, control.itemLocator]),
  ];
  const css = descriptors.flatMap(locator => locator?.kind === "css" ? [locator.selector] : []);
  if (css.length && !await guard.evaluate<boolean>(`(() => {
    try { for (const selector of ${JSON.stringify(css)}) document.querySelector(selector); return true; }
    catch { return false; }
  })()`, deadline)) throw invalidContract();
}

type Read = { href: string; snapshot?: Snapshot; reason?: IncompleteReason };

function readDocument(contract: ShareableContract, docId: string, baseline: boolean,
  matches: typeof inBrowserMatches): Read {
  const href = location.href;
  const cardinality = (nodes: Element[], missing: IncompleteReason = "missing_locator") =>
    ({ href, reason: nodes.length > 1 ? "ambiguous_locator" as const : missing });
  const readiness = matches(contract.readiness.locator);
  if (readiness.length !== 1) return cardinality(readiness);
  const { name, equals } = contract.readiness.settledAttribute;
  if (readiness[0]!.getAttribute(name) !== equals) return { href, reason: "readiness_timeout" };
  const tokens = matches(contract.readiness.commitTokenLocator!);
  const token = tokens[0]?.textContent?.trim();
  if (tokens.length !== 1 || !token) return cardinality(tokens);
  const snapshot: Snapshot = { href, docId, token, datasetRevision: null, controls: {}, ids: [] };
  if (baseline) return { href, snapshot };

  const containers = matches(contract.results.container);
  if (containers.length !== 1) return cardinality(containers, "missing_route_container");
  if (contract.datasetRevision) {
    const revisions = matches(contract.datasetRevision.locator);
    const revision = revisions[0]?.textContent?.trim();
    if (revisions.length !== 1 || !revision) return cardinality(revisions);
    snapshot.datasetRevision = revision;
  }

  const controls: Array<[string, ControlValue]> = [];
  for (const control of contract.controls) {
    const elements = matches(control.locator);
    if (elements.length !== 1) return cardinality(elements);
    const element = elements[0]!;
    let value: ControlValue;
    switch (control.type) {
      case "input":
        if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return { href, reason: "invalid_contract" };
        value = element.value;
        break;
      case "select":
        if (!(element instanceof HTMLSelectElement)) return { href, reason: "invalid_contract" };
        value = element.value;
        break;
      case "checkbox":
        if (!(element instanceof HTMLInputElement) || element.type !== "checkbox") return { href, reason: "invalid_contract" };
        value = element.checked;
        break;
      case "chip": {
        const raw = element.getAttribute(control.attribute);
        if (raw === null) return { href, reason: "missing_locator" };
        value = raw.trim();
        break;
      }
      case "multi":
        value = matches(control.itemLocator, element).map(item =>
          (control.attribute ? item.getAttribute(control.attribute) : item.textContent)?.trim() ?? "");
        break;
      case "text":
        value = element.textContent?.trim() ?? "";
        break;
    }
    controls.push([control.id, value]);
  }
  snapshot.controls = Object.fromEntries(controls);
  const container = containers[0]!;
  const { row, idAttribute, allowEmpty, emptyMarkerLocator } = contract.results;
  const ids = matches(row, container).map(node =>
    (idAttribute === "text" ? node.textContent : node.getAttribute(idAttribute))?.trim() ?? "");
  const emptyMarkers = emptyMarkerLocator ? matches(emptyMarkerLocator, container).length : 0;
  if (ids.some(id => !id) || new Set(ids).size !== ids.length || (ids.length && emptyMarkers) || emptyMarkers > 1) {
    return { href, reason: "invalid_result_identifiers" };
  }
  if (ids.length === 0 && (!allowEmpty || !emptyMarkers)) return { href, reason: "unexpected_empty_results" };
  snapshot.ids = ids;
  return { href, snapshot };
}

export async function snapshotModeA(guard: PageGuard, contract: ShareableContract, deadline: number,
  options: { baseline?: boolean; previousToken?: string } = {}): Promise<Snapshot> {
  let terminalReason: IncompleteReason = "readiness_timeout";
  let terminalStamp: ReturnType<PageGuard["stamp"]> | undefined;
  let callIndex = 0;
  const delay = getTestingHooks()?.modeAEvalDelayOnce;
  while (performance.now() < deadline) {
    const boundary = guard.boundary();
    if (boundary) throw toSanitizedOutcomeError(undefined, boundary);
    const stamp = guard.stamp();
    try {
      const docId = await guard.ensureDocumentIdentity(deadline, stamp.context);
      let read = guard.evaluate<Read>(
        `(${readDocument.toString()})(${JSON.stringify(contract)}, sameviewDocument.identity(),
          ${options.baseline === true}, ${inBrowserMatches.toString()})`, deadline, stamp.context);
      if (!options.baseline && delay?.callIndex === ++callIndex) {
        read = read.then(async value => {
          await sleep(delay.delayMs);
          if (delay.settleBehavior === "reject") throw new Error("Delayed evaluation rejected");
          return value;
        });
      }
      const result = await raceWithDeadline(read, deadline);
      if (await guard.promotable(result.href, stamp, deadline) && performance.now() < deadline) {
        const { snapshot, reason } = result;
        if (snapshot?.docId === docId && snapshot.token !== options.previousToken) return snapshot;
        terminalReason = reason ?? "readiness_timeout";
        terminalStamp = stamp;
        if (reason === "invalid_result_identifiers" || reason === "unexpected_empty_results" || reason === "invalid_contract") {
          throw toSanitizedOutcomeError(undefined, reason);
        }
      }
    } catch (error) {
      if (guard.closed(error)) throw toSanitizedOutcomeError(undefined, "page_closed");
      const clean = toSanitizedOutcomeError(error);
      if (clean.sanitizedByCore && error === clean) throw clean;
      if (error instanceof DeadlineExpired) break;
      if (stamp.context && guard.stamp().context === stamp.context) throw clean;
    }
    await sleep(Math.min(20, Math.max(0, deadline - performance.now())));
  }
  const stamp = guard.stamp();
  const reason = terminalStamp?.context === stamp.context && terminalStamp?.generation === stamp.generation
    ? terminalReason : "readiness_timeout";
  throw toSanitizedOutcomeError(undefined, guard.boundary() ?? reason);
}

export async function runSetup(guard: PageGuard, contract: ShareableContract, deadline: number): Promise<void> {
  for (const action of contract.setup.actions) {
    const target = contract.controls.find(control => control.id === action.targetControlId)!;
    let handle: ElementHandle | null = null;
    const acquisition = guard.page.evaluateHandle<Element | null>(
      `(() => {
        const elements = (${inBrowserMatches.toString()})(${JSON.stringify(target.locator)});
        if (elements.length !== 1) return null;
        const element = elements[0];
        if (${action.kind === "fill"} && element.localName !== "textarea" &&
            (element.localName !== "input" || !["text", "search", "email", "url", "tel", "password", "number"].includes(element.type)))
          return null;
        return element;
      })()`);
    try {
      handle = (await raceWithDeadline(acquisition, deadline)).asElement();
      if (!handle) throw new Error("Setup action target is unavailable");
      const timeout = deadline - performance.now();
      if (timeout <= 0) throw new DeadlineExpired();
      const options = { timeout };
      switch (action.kind) {
        case "click": await raceWithDeadline(handle.click(options), deadline); break;
        case "check": await raceWithDeadline(handle.check(options), deadline); break;
        case "uncheck": await raceWithDeadline(handle.uncheck(options), deadline); break;
        case "fill": await raceWithDeadline(handle.fill(action.value, options), deadline); break;
        case "selectOption": await raceWithDeadline(handle.selectOption({ value: action.value }, options), deadline); break;
        case "selectOptions": await raceWithDeadline(handle.selectOption(action.value.map(value => ({ value })), options), deadline); break;
      }
    } catch (error) {
      await guard.setupActionFailed(error, deadline);
    } finally {
      void acquisition.then(value => value.dispose()).catch(() => {});
    }
  }
}
