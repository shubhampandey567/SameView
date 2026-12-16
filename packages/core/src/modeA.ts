import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import type { ElementHandle } from "playwright";
import type { ControlValue, LocatorDescriptor, ShareableContract } from "./contract.js";
import { DeadlineExpired, raceWithDeadline } from "./deadline.js";
import { invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import type { PageGuard } from "./pageGuard.js";
import { takeModeAEvalDelay } from "./testing.js";
import { inBrowserMatches } from "./isolatedWorld.js";

export type Snapshot = {
  href: string;
  docId: string;
  token: string;
  datasetRevision: string | null;
  controls: Record<string, ControlValue>;
  ids: string[];
};

function snapshotDescriptors(contract: ShareableContract) {
  return [contract.results.container, contract.results.row, contract.results.emptyMarkerLocator,
    ...contract.controls.flatMap(control => [control.locator, control.itemLocator])];
}

export const phaseDeadline = (contract: ShareableContract) => performance.now() + (contract.readiness.timeoutMs ?? 5_000);

export async function validateBrowserSelectors(guard: PageGuard, contract: ShareableContract, deadline: number): Promise<void> {
  const descriptors = [
    contract.readiness.locator, contract.readiness.commitTokenLocator, contract.datasetRevision?.locator,
    contract.readiness.revisionLocator, ...snapshotDescriptors(contract),
  ];
  const css = descriptors.flatMap(locator => locator?.kind === "css" ? [locator.selector] : []);
  if (css.length && !await guard.evaluate<boolean>(`(() => {
    try { for (const selector of ${JSON.stringify(css)}) document.querySelector(selector); return true; }
    catch { return false; }
  })()`, deadline)) throw invalidContract();
}

type FailingTarget = {
  field: "readiness" | "revisionLocator" | "commitToken" | "container" | "datasetRevision" | "control";
  descriptor: LocatorDescriptor;
  expectedPredicate: "count_eq_1" | "container_present" | "nonblank_text";
  recordedCount: number;
};
type BrowserIdentity = { docId: string; ownerEpoch: number; pendingSeq: number; token: string };
type Tuple = BrowserIdentity & {
  href: string; readinessCount: number; settledMatches: boolean; revisionCount: number;
  revisionText: string; revisionPending: boolean;
};
type Read = Tuple & {
  snapshot?: Snapshot; reason?: IncompleteReason; failingTarget?: FailingTarget; locatorRejected?: true;
};
type Candidate = { read: Read; stamp: ReturnType<PageGuard["stamp"]> };

function isCurrentCandidate(guard: PageGuard, candidate: Candidate): boolean {
  const live = guard.stamp();
  return candidate.stamp.context === live.context && candidate.stamp.generation === live.generation &&
    candidate.stamp.loader === live.loader && candidate.read.href === guard.page.url();
}

function readTuple(contract: ShareableContract, identity: BrowserIdentity, matches: typeof inBrowserMatches): Tuple {
  const readiness = matches(contract.readiness.locator);
  const { name, equals } = contract.readiness.settledAttribute;
  const revision = contract.readiness.revisionLocator;
  const revisions = revision ? matches(revision) : [];
  const revisionText = revisions[0]?.textContent?.trim() ?? "";
  return {
    ...identity, href: location.href, readinessCount: readiness.length,
    settledMatches: readiness.length === 1 && readiness[0]!.getAttribute(name) === equals,
    revisionCount: revisions.length, revisionText,
    revisionPending: revisionText.startsWith(contract.readiness.pendingRevisionPrefix ?? "pending:"),
  };
}

function readDocument(contract: ShareableContract, state: Tuple, baseline: boolean,
  matches: typeof inBrowserMatches, previousToken: string | null): Read {
  const cardinality = (field: FailingTarget["field"], descriptor: LocatorDescriptor, count: number,
    expectedPredicate: FailingTarget["expectedPredicate"]): Read =>
    ({ ...state, failingTarget: { field, descriptor, expectedPredicate, recordedCount: count },
      reason: count > 1 ? "ambiguous_locator" : expectedPredicate === "container_present" ? "missing_route_container" : "missing_locator" });
  const { readiness } = contract;
  if (state.revisionPending) return { ...state, reason: "unstable_render_revision" };
  if (state.readinessCount !== 1) return cardinality("readiness", readiness.locator, state.readinessCount, "count_eq_1");
  if (!state.settledMatches) return { ...state, reason: "readiness_timeout" };
  if (readiness.revisionLocator && (state.revisionCount !== 1 || !state.revisionText)) {
    return cardinality("revisionLocator", readiness.revisionLocator, state.revisionCount, "nonblank_text");
  }
  let token = state.token;
  if (readiness.commitTokenLocator) {
    const tokens = matches(readiness.commitTokenLocator);
    token = tokens[0]?.textContent?.trim() ?? "";
    if (tokens.length !== 1 || !token) return cardinality("commitToken", readiness.commitTokenLocator, tokens.length, "nonblank_text");
  }
  const snapshot: Snapshot = { href: state.href, docId: state.docId, token, datasetRevision: null, controls: {}, ids: [] };
  if (baseline) return { ...state, snapshot };

  const containers = matches(contract.results.container);
  if (containers.length !== 1) return cardinality("container", contract.results.container, containers.length, "container_present");
  if (contract.datasetRevision) {
    const revisions = matches(contract.datasetRevision.locator);
    const revision = revisions[0]?.textContent?.trim();
    if (revisions.length !== 1 || !revision) return cardinality("datasetRevision", contract.datasetRevision.locator, revisions.length, "nonblank_text");
    snapshot.datasetRevision = revision;
  }

  const controls: Array<[string, ControlValue]> = [];
  for (const control of contract.controls) {
    const elements = matches(control.locator);
    if (elements.length !== 1) return cardinality("control", control.locator, elements.length, "count_eq_1");
    const element = elements[0]!;
    let value: ControlValue;
    switch (control.type) {
      case "input":
        if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return { ...state, reason: "invalid_contract" };
        value = element.value;
        break;
      case "select":
        if (!(element instanceof HTMLSelectElement)) return { ...state, reason: "invalid_contract" };
        value = element.value;
        break;
      case "checkbox":
        if (!(element instanceof HTMLInputElement) || element.type !== "checkbox") return { ...state, reason: "invalid_contract" };
        value = element.checked;
        break;
      case "chip": {
        const raw = element.getAttribute(control.attribute);
        if (raw === null) return { ...state, reason: "missing_locator" };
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
  if (snapshot.token === previousToken) return { ...state, snapshot };
  const container = containers[0]!;
  const { row, idAttribute, allowEmpty, emptyMarkerLocator } = contract.results;
  const ids = matches(row, container).map(node =>
    (idAttribute === "text" ? node.textContent : node.getAttribute(idAttribute))?.trim() ?? "");
  const emptyMarkers = emptyMarkerLocator ? matches(emptyMarkerLocator, container).length : 0;
  if (ids.some(id => !id) || new Set(ids).size !== ids.length || (ids.length && emptyMarkers) || emptyMarkers > 1) {
    return { ...state, reason: "invalid_result_identifiers" };
  }
  if (ids.length === 0 && (!allowEmpty || !emptyMarkers)) return { ...state, reason: "unexpected_empty_results" };
  snapshot.ids = ids;
  return { ...state, snapshot };
}

const isAsyncLocator = (descriptor?: LocatorDescriptor): descriptor is Extract<LocatorDescriptor, { kind: "role" | "label" }> =>
  descriptor?.kind === "role" || descriptor?.kind === "label";

function validRevision(tuple: Tuple): boolean {
  return tuple.revisionCount === 1 && tuple.revisionText !== "" && !tuple.revisionPending;
}

function sameBracket(pre: Tuple, post: Tuple): boolean {
  return pre.ownerEpoch === post.ownerEpoch && pre.docId === post.docId && pre.href === post.href &&
    pre.revisionCount === post.revisionCount && pre.revisionText === post.revisionText &&
    pre.settledMatches === post.settledMatches && pre.readinessCount === post.readinessCount &&
    pre.pendingSeq === post.pendingSeq;
}

async function resolveAsyncSelectors(guard: PageGuard, descriptors: LocatorDescriptor[], deadline: number) {
  const selectors = new Map<string, string>();
  for (const descriptor of descriptors) {
    const key = JSON.stringify(descriptor);
    if (selectors.has(key) || !isAsyncLocator(descriptor)) continue;
    const locator = descriptor.kind === "role"
      ? guard.page.getByRole(descriptor.role, {
        ...(descriptor.name !== undefined && { name: descriptor.name }),
        ...(descriptor.exact !== undefined && { exact: descriptor.exact }),
      })
      : guard.page.getByLabel(descriptor.value, { ...(descriptor.exact !== undefined && { exact: descriptor.exact }) });
    const paths = await raceWithDeadline(locator.evaluateAll(nodes => nodes.flatMap(node => {
      if (!document.contains(node) || node.getRootNode() !== document) return [];
      const path: string[] = [];
      for (let cursor = node; cursor.parentElement; cursor = cursor.parentElement) {
        path.unshift(":nth-child(" + (Array.from(cursor.parentElement.children).indexOf(cursor) + 1) + ")");
      }
      return [[":root", ...path].join(" > ")];
    })), deadline);
    if (performance.now() >= deadline) throw new DeadlineExpired();
    selectors.set(key, paths.join(","));
  }
  return Object.fromEntries(selectors);
}

async function readSnapshot(guard: PageGuard, contract: ShareableContract, context: string, deadline: number,
  baseline: boolean, previousToken?: string, target?: FailingTarget): Promise<Read> {
  const tuple = `(${readTuple.toString()})(
    ${JSON.stringify(contract)}, sameviewDocument.identity(), ${inBrowserMatches.toString()})`;
  const modeB = contract.readiness.revisionLocator !== undefined;
  // A synchronous terminal predicate can be checked with its revision fence in one turn.
  const pre = modeB && (!target || isAsyncLocator(target.descriptor))
    ? await guard.evaluate<Tuple>(tuple, deadline, context) : null;
  if (performance.now() >= deadline) throw new DeadlineExpired();
  if (pre?.revisionPending) return { ...pre, reason: "unstable_render_revision" };
  if (pre && (pre.readinessCount === 1 ? !pre.settledMatches : !validRevision(pre))) return pre;
  const descriptors = target ? [target.descriptor] : baseline ? [] : snapshotDescriptors(contract);
  let selectors = {};
  let locatorRejected = false;
  if (pre?.settledMatches && validRevision(pre)) {
    try {
      selectors = await resolveAsyncSelectors(guard, descriptors.filter(isAsyncLocator), deadline);
    } catch (error) {
      if (guard.closed(error) || error instanceof DeadlineExpired || performance.now() >= deadline) throw error;
      locatorRejected = true;
    }
  }
  if (performance.now() >= deadline) throw new DeadlineExpired();
  return guard.evaluate<Read>(`(() => {
    const state = ${tuple};
    const sync = ${inBrowserMatches.toString()};
    const selections = ${JSON.stringify(selectors)};
    const matches = (descriptor, root = document) => {
      if (descriptor.kind === "css" || descriptor.kind === "testId") return sync(descriptor, root);
      const selector = selections[JSON.stringify(descriptor)];
      return selector ? sync({kind: "css", selector}).filter(el => el !== root && root.contains(el)) : [];
    };
    const pre = ${JSON.stringify(pre)};
    const target = ${JSON.stringify(target ?? null)};
    if (state.revisionPending || (pre && !(${sameBracket.toString()})(pre, state))) {
      return { ...state, reason: "unstable_render_revision" };
    }
    if (${locatorRejected}) return { ...state, locatorRejected: true };
    if (!target) return (${readDocument.toString()})(
      ${JSON.stringify(contract)}, state, ${baseline}, matches, ${JSON.stringify(previousToken ?? null)});
    if (target.field !== "readiness" && (state.readinessCount !== 1 || !state.settledMatches)) return state;
    if (${modeB} && target.field !== "revisionLocator" && !(${validRevision.toString()})(state)) return state;
    const elements = matches(target.descriptor);
    if (elements.length > 1) return { ...state, reason: "ambiguous_locator" };
    if (!elements.length || (target.expectedPredicate === "nonblank_text" && !elements[0].textContent?.trim())) {
      return { ...state, reason: target.expectedPredicate === "container_present" ? "missing_route_container" : "missing_locator" };
    }
    return state;
  })()`, deadline, context);
}

export async function captureSnapshot(guard: PageGuard, contract: ShareableContract, deadline: number,
  options: { baseline?: boolean; previousToken?: string; onAccepted?: (stamp: ReturnType<PageGuard["stamp"]>) => void } = {}): Promise<Snapshot> {
  let candidate: Candidate | undefined;
  const usesAsyncLocators = snapshotDescriptors(contract).some(isAsyncLocator);
  let revisionUnstable = false;
  while (performance.now() < deadline) {
    const boundary = guard.boundary();
    if (boundary) throw toSanitizedOutcomeError(undefined, boundary);
    const stamp = guard.stamp();
    try {
      const docId = await guard.ensureDocumentIdentity(deadline, stamp.context, contract);
      if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
      if (performance.now() >= deadline) break;
      let read = readSnapshot(guard, contract, stamp.context, deadline, options.baseline === true, options.previousToken);
      const delay = !usesAsyncLocators && !options.baseline ? takeModeAEvalDelay() : undefined;
      if (delay) {
        read = read.then(async value => {
          await sleep(delay.delayMs, undefined, { ref: false });
          if (delay.settleBehavior === "reject") throw new Error("Delayed evaluation rejected");
          return value;
        });
      }
      const result = await raceWithDeadline(read, deadline);
      if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
      if (performance.now() >= deadline) break;
      const promotable = await guard.promotable(result.href, stamp, deadline);
      if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
      if (performance.now() >= deadline) break;
      if (result.docId !== docId || result.ownerEpoch !== stamp.epoch) {
        revisionUnstable = true;
        candidate = undefined;
      } else if (promotable) {
        revisionUnstable = result.reason === "unstable_render_revision";
        guard.confirmCurrentDocument();
        if (revisionUnstable) {
          candidate = undefined;
        } else {
          const { snapshot, reason } = result;
          if (snapshot && snapshot.token !== options.previousToken) {
            options.onAccepted?.(stamp);
            return snapshot;
          }
          if (!result.locatorRejected || !candidate || !sameBracket(candidate.read, result)) {
            candidate = { read: result, stamp };
          }
          if (reason === "invalid_result_identifiers" || reason === "unexpected_empty_results" || reason === "invalid_contract") {
            throw toSanitizedOutcomeError(undefined, reason);
          }
        }
      }
    } catch (error) {
      if (guard.closed(error)) throw toSanitizedOutcomeError(undefined, "page_closed");
      if (error instanceof DeadlineExpired || performance.now() >= deadline) break;
      const clean = toSanitizedOutcomeError(error);
      if (error === clean) throw clean;
      if (guard.stamp().generation !== stamp.generation) candidate = undefined;
    }
    await sleep(Math.min(20, Math.max(0, deadline - performance.now())));
  }
  let reason: IncompleteReason | undefined;
  if (candidate && !isCurrentCandidate(guard, candidate)) {
    revisionUnstable = true;
    candidate = undefined;
  }
  if (candidate?.read.failingTarget) {
    const probeDeadline = performance.now() + 200;
    try {
      const probe = await raceWithDeadline(readSnapshot(guard, contract, candidate.stamp.context, probeDeadline,
        options.baseline === true, options.previousToken, candidate.read.failingTarget), probeDeadline);
      if (performance.now() >= probeDeadline) throw new DeadlineExpired();
      const promotable = await guard.promotable(probe.href, candidate.stamp, probeDeadline);
      if (performance.now() < probeDeadline) {
        revisionUnstable ||= probe.docId !== candidate.read.docId || probe.ownerEpoch !== candidate.stamp.epoch ||
          probe.href !== candidate.read.href || probe.pendingSeq !== candidate.read.pendingSeq || probe.revisionPending ||
          probe.reason === "unstable_render_revision";
        if (promotable && !revisionUnstable && probe.revisionText === candidate.read.revisionText) reason = probe.reason;
      }
    } catch (error) {
      if (guard.closed(error)) throw toSanitizedOutcomeError(undefined, "page_closed");
      if (error === toSanitizedOutcomeError(error)) throw error;
    } finally {
      const boundary = guard.boundary();
      if (boundary) throw toSanitizedOutcomeError(undefined, boundary);
      if (!isCurrentCandidate(guard, candidate)) {
        revisionUnstable = true;
        reason = undefined;
      }
    }
  } else if (candidate?.read.settledMatches && candidate.read.snapshot?.token === options.previousToken) {
    reason = "readiness_timeout";
  } else {
    reason = candidate?.read.reason;
  }
  throw toSanitizedOutcomeError(undefined, guard.boundary() ?? reason ??
    (revisionUnstable || guard.sawDocumentTear ? "unstable_render_revision" : "readiness_timeout"));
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
