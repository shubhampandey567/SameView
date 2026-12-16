import type { LocatorDescriptor, ReadinessSpec } from "./contract.js";

export const worldName = "sameview_internal";

export function inBrowserMatches(locator: LocatorDescriptor, root: Document | Element = document): Element[] {
  if (locator.kind !== "css" && locator.kind !== "testId") return [];
  const nodes = root.querySelectorAll(locator.kind === "css" ? locator.selector : "[data-testid]");
  return Array.from(nodes).filter(element => element !== root && root.contains(element) &&
    element.getRootNode() === document &&
    (locator.kind !== "testId" || element.getAttribute("data-testid") === locator.value) &&
    getComputedStyle(element).visibility === "visible" &&
    element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0);
}

function createDocumentState(matches: typeof inBrowserMatches) {
  let docId: string | null = null;
  let ownerEpoch = 0;
  let seq = 0;
  let pendingSeq = 0;
  let observer: MutationObserver | undefined;
  let revisionObserver: MutationObserver | undefined;
  let armedEpoch = 0;

  return {
    ensureDocumentIdentity(expectedDocId: string | null, candidate: string, expectedEpoch: number) {
      if (docId !== expectedDocId || expectedEpoch <= ownerEpoch) return null;
      docId ??= candidate;
      ownerEpoch = expectedEpoch;
      return { docId, ownerEpoch };
    },
    retire(floor: number) {
      if (ownerEpoch < floor) {
        observer?.disconnect();
        observer = undefined;
        revisionObserver?.disconnect();
        revisionObserver = undefined;
        ownerEpoch = floor;
      }
      return { docId, ownerEpoch };
    },
    ensureMonitorArmed(expectedDocId: string, expectedEpoch: number, readiness: ReadinessSpec) {
      if (docId !== expectedDocId || ownerEpoch !== expectedEpoch) return false;
      if (armedEpoch === expectedEpoch) return true;
      observer?.disconnect();
      revisionObserver?.disconnect();
      armedEpoch = expectedEpoch;
      const revisionLocator = readiness.revisionLocator;
      if (revisionLocator) {
        const prefix = readiness.pendingRevisionPrefix ?? "pending:";
        const pending = (text: string | null) => text?.trim().startsWith(prefix) === true;
        const observeRevision = (records: MutationRecord[]) => {
          if (matches(revisionLocator).some(element => pending(element.textContent) || records.some(record =>
            element.contains(record.target) && (
              (record.type === "characterData" && pending(record.oldValue)) ||
              Array.from(record.removedNodes).some(node => pending(node.textContent))
            )))) pendingSeq++;
        };
        observeRevision([]);
        revisionObserver = new MutationObserver(observeRevision);
        revisionObserver.observe(document, {
          subtree: true, childList: true, attributes: true, characterData: true, characterDataOldValue: true,
        });
      }
      if (readiness.commitTokenLocator) return true;
      const observedElements = new WeakMap<Element, boolean>();
      const { name, equals } = readiness.settledAttribute;
      const settled = (element: Element) => element.getAttribute(name) === equals;
      const initial = matches(readiness.locator);
      if (initial.length === 1) observedElements.set(initial[0]!, settled(initial[0]!));
      observer = new MutationObserver(records => {
        const elements = matches(readiness.locator);
        if (elements.length !== 1) return;
        const element = elements[0]!;
        const current = settled(element);
        const previous = observedElements.get(element);
        if (current && (previous === undefined || records.some(record =>
          record.type === "attributes" && record.target === element && record.attributeName === name &&
          (!previous || record.oldValue !== equals)))) seq++;
        observedElements.set(element, current);
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true });
      return true;
    },
    identity: () => ({ docId, ownerEpoch, pendingSeq, token: docId + ":" + seq }),
  };
}

export const isolatedWorldScript = `
const sameviewDocument = (${createDocumentState.toString()})(${inBrowserMatches.toString()});
function ensureIsolatedWorldReady() { return typeof sameviewDocument.identity === "function"; }`;
