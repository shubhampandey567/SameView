import { performance } from "node:perf_hooks";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { CDPSession, Frame, Page } from "playwright";
import { DeadlineExpired, isTargetClosedError, raceWithDeadline } from "./deadline.js";
import { invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import { boundedHttpUrl, compileRoutePolicy } from "./regexPolicy.js";
import { assertGuardedPage } from "./senderContext.js";
import type { ShareableContract } from "./contract.js";

import { isolatedWorldScript, worldName } from "./isolatedWorld.js";
import { takeTeardownFault } from "./testing.js";
import { ReloadNavigation } from "./reloadNavigation.js";

const teardownTimeoutMs = 1_000;
const idleAttributionTimeoutMs = 250;
type Phase = "setup" | "runtime";
type FetchMode = "active" | "drain_abort_guarded" | "idle_passthrough" | "quarantined_abort_guarded";
type Navigation = { seq: number; url?: string };
type DocumentRequest = { loaderId: string; seq: number; owner: RunOwner | null; superseded: boolean };
type DocumentIdentity = { docId: string | null; ownerEpoch: number };
type RunOwner = {
  epoch: number;
  deadlineMs: number;
  phase: Phase;
  baseOrigin: string;
  routePolicy: ReturnType<typeof compileRoutePolicy>;
  touchedUniqueContextIds: Set<string>;
  pendingFetchDecisions: Set<Promise<void>>;
  liveGuard: { active: boolean };
  actionWindowLatches: {
    blockedHopReason: IncompleteReason | null;
    fetchErrorReason: IncompleteReason | null;
    pendingSetupActionError: IncompleteReason | null;
    loginLatchTriggered: boolean;
  };
  bootstrapNavigationPending: boolean;
  sawDocumentTear: boolean;
  retired: boolean;
  closeOwnedTarget?: () => Promise<void>;
};
type BaselineLease = Pick<RunOwner, "touchedUniqueContextIds" | "liveGuard" | "actionWindowLatches"> & {
  owner: RunOwner;
  capturedToken: string;
  contractDigest: string;
  tokenSource: "locator" | "observer";
};
type Retirement = { ok: true; cleanupWarning?: Error } | { ok: false; reasonCode: IncompleteReason };
type FrameTree = Awaited<ReturnType<PageGuard["frameTree"]>>;
type FrameInfo = { id: string; url: string; urlFragment?: string; loaderId: string };
type RequestPause = { frameId?: string; resourceType?: string; requestId: string; networkId?: string;
  request: { url: string; urlFragment?: string } };
const pageLifetimeState = new WeakMap<Page, PageGuard>();
const pageMonitorState = new WeakMap<Page, BaselineLease>();
const tokenSource = (contract: ShareableContract) => contract.readiness.commitTokenLocator ? "locator" : "observer";

function contractDigest(contract: ShareableContract): string {
  return createHash("sha256").update(JSON.stringify(contract, (_, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  })).digest("hex");
}

export class PageGuard {
  private coreSession: CDPSession | null = null;
  private fetchSession: CDPSession | null = null;
  private cdpInitPhase: "uninitialized" | "core_attached" | "fetch_attached" | "ready" = "uninitialized";
  private guardLost = false;
  private disposingPartialSession = false;
  private isolatedInitInstalled = false;
  private stopFrameProbes: (() => void) | undefined;
  private mutexTail = Promise.resolve();
  private unlock: (() => void) | undefined;
  private nextEpoch = 1;
  private activeFetchOwner: RunOwner | null = null;
  private readonly activeDocByUniqueContext = new Map<string, DocumentIdentity>();
  private mainFrameId = "";
  private readonly preFrameTreeBuffer: Array<() => void> = [];
  private readonly knownSubframeIds = new Set<string>();
  private readonly oopifSessions = new Map<Frame, { session: CDPSession; epoch: number; frameId: string }>();
  private readonly oopifProbeSeq = new WeakMap<Frame, number>();
  private readonly liveContexts = new Map<string, { frameId?: string; isDefault: boolean; name: string }>();
  private frameRegistryGen = 0;
  private readonly pendingMainFrameLoaders = new Map<string, Navigation>();
  private readonly pendingSameDocNavIds = new Map<string, Navigation>();
  private readonly docRequestMeta = new Map<string, DocumentRequest>();
  private readonly retiredDocumentNetworkIds = new Set<string>();
  private readonly retiredLoaderIds = new Set<string>();
  private readonly postTeardownNetworkToLoaderId = new Map<string, string>();
  private readonly idleAttributionWaiters = new Map<string, { generation: number; resolves: Set<(loaderId?: string) => void> }>();
  private navEventSeq = 0;
  private committedSeq = 0;
  private pendingStartupNavSeq: number | null = null;
  private startupNavClearCandidate: { reqSeq: number; clearSeq: number } | null = null;
  private overlappingStartupNavRequested = false;
  private activeFetchMode: FetchMode = "idle_passthrough";
  private pageTaintedUnrecoverable = false;
  private teardownSawLatePause = false;
  private idleGeneration = 0;

  private invalidServiceWorker = false;
  private sawTargetClosedError = false;
  private sawMainFrameRedirect = false;
  private liveMainFrameUrl = "";
  private liveMainFrameLoaderId = "";
  private isolatedUniqueContextId = "";
  private generation = 0;
  private reloadNavigation: ReloadNavigation | null = null;

  get redirectedDuringNavigation(): boolean { return this.sawMainFrameRedirect; }

  private constructor(readonly page: Page) {
    page.once("close", () => {
      this.stopFrameProbes?.();
      this.clearAttribution();
      this.activeDocByUniqueContext.clear();
      this.liveContexts.clear();
      this.docRequestMeta.clear();
      this.retiredDocumentNetworkIds.clear();
      this.retiredLoaderIds.clear();
      this.pendingMainFrameLoaders.clear();
      this.pendingSameDocNavIds.clear();
      this.clearStartupNav();
      this.oopifSessions.clear();
      this.knownSubframeIds.clear();
      this.preFrameTreeBuffer.length = 0;
      pageMonitorState.delete(page);
    });
  }

  private get owner(): RunOwner { return this.activeFetchOwner!; }
  private get latches() { return this.owner.actionWindowLatches; }

  private async acquirePageMutex(deadline: number): Promise<() => void> {
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const ticket: { state: "pending" | "granted" | "cancelled" } = { state: "pending" };
    const wait = this.mutexTail.then(() => {
      if (ticket.state === "pending") ticket.state = "granted";
      else release();
    });
    this.mutexTail = wait.then(() => hold);
    try {
      await raceWithDeadline(wait, deadline);
      return release;
    } catch (error) {
      if (ticket.state === "granted") release();
      else ticket.state = "cancelled";
      throw toSanitizedOutcomeError(undefined, this.closed(error) ? "page_closed" : "readiness_timeout");
    }
  }

  private changeFetchMode(mode: FetchMode): void {
    this.activeFetchMode = mode;
    this.idleGeneration++;
    this.clearAttribution();
  }

  static async acquire(page: Page, contract: ShareableContract, phase: Phase, deadlineMs: number,
    { previousToken, closeOwnedTarget }: { previousToken?: string; closeOwnedTarget?: () => Promise<void> } = {}): Promise<PageGuard> {
    if (page.isClosed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    if (previousToken !== undefined && !pageMonitorState.has(page)) throw invalidContract();
    let entry = pageLifetimeState.get(page);
    if (!entry) {
      entry = new PageGuard(page);
      pageLifetimeState.set(page, entry);
    }
    const release = await entry.acquirePageMutex(deadlineMs);
    let armed = false;
    try {
      if (entry.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
      const lease = pageMonitorState.get(page);
      if (previousToken === undefined ? lease !== undefined :
          !lease || lease.capturedToken !== previousToken || lease.tokenSource !== tokenSource(contract) ||
          lease.contractDigest !== contractDigest(contract)) throw invalidContract();
      assertGuardedPage(page);
      if (entry.pageTaintedUnrecoverable || entry.invalidServiceWorker) throw invalidContract();
      const owner: RunOwner = lease?.owner ?? {
        epoch: entry.nextEpoch++, phase, deadlineMs, baseOrigin: contract.baseOrigin,
        routePolicy: entry.compileRoute(contract), touchedUniqueContextIds: new Set(),
        pendingFetchDecisions: new Set(), liveGuard: { active: true },
        actionWindowLatches: {
          blockedHopReason: null, fetchErrorReason: null, pendingSetupActionError: null, loginLatchTriggered: false,
        },
        bootstrapNavigationPending: false, sawDocumentTear: false, retired: false,
        ...(closeOwnedTarget && { closeOwnedTarget }),
      };
      if (lease) pageMonitorState.delete(page);
      owner.deadlineMs = deadlineMs;
      entry.activeFetchOwner = owner;
      entry.changeFetchMode("active");
      entry.unlock = release;
      armed = true;
      if (entry.cdpInitPhase !== "ready") await entry.initialize();
      if (phase === "runtime") entry.setLiveUrl(entry.liveMainFrameUrl);
      return entry;
    } catch (error) {
      if (!armed) throw error;
      const primary = entry.closed(error) ? toSanitizedOutcomeError(undefined, "page_closed") :
        entry.invalidServiceWorker ? invalidContract() :
        toSanitizedOutcomeError(error, error instanceof DeadlineExpired ? "readiness_timeout" : "navigation_failed");
      await entry.retireOwnerSafely();
      throw primary;
    } finally {
      if (!armed) release();
    }
  }

  retainBaseline(contract: ShareableContract, capturedToken: string): void {
    const owner = this.owner;
    const { touchedUniqueContextIds, liveGuard, actionWindowLatches } = owner;
    pageMonitorState.set(this.page, {
      owner, capturedToken, contractDigest: contractDigest(contract), tokenSource: tokenSource(contract),
      touchedUniqueContextIds, liveGuard, actionWindowLatches,
    });
    this.unlock!();
    this.unlock = undefined;
  }

  static async cleanup(page: Page): Promise<void> {
    const entry = pageLifetimeState.get(page);
    if (!entry) return;
    const release = await entry.acquirePageMutex(performance.now() + teardownTimeoutMs);
    const lease = pageMonitorState.get(page);
    if (!lease) {
      release();
      return;
    }
    pageMonitorState.delete(page);
    entry.activeFetchOwner = lease.owner;
    entry.unlock = release;
    await entry.release();
  }

  private compileRoute(contract: ShareableContract) {
    const { loginPathnamePattern, hashLoginPattern, hashRoutePattern } = contract.publicSafePolicy;
    return compileRoutePolicy(contract.baseOrigin, contract.routePattern, {
      ...(loginPathnamePattern !== undefined && { loginPathnamePattern }),
      ...(hashLoginPattern !== undefined && { hashLoginPattern }),
      ...(hashRoutePattern !== undefined && { hashRoutePattern }),
    });
  }

  closed(error?: unknown): boolean {
    this.sawTargetClosedError ||= isTargetClosedError(error);
    return this.sawTargetClosedError || this.page.isClosed();
  }

  private onFrameEvent(handler: () => void): void {
    if (this.mainFrameId) handler();
    else this.preFrameTreeBuffer.push(handler);
  }

  private async initialize(): Promise<void> {
    const deadline = this.owner.deadlineMs;
    const attach = async () => {
      const grant = this.page.context().newCDPSession(this.page);
      try {
        return await raceWithDeadline(grant, deadline);
      } catch (error) {
        void grant.then(session => session.detach()).catch(() => {});
        throw error;
      }
    };
    const core = this.coreSession = await attach();
    this.cdpInitPhase = "core_attached";
    core.once("close", () => this.sessionClosed());
    core.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      this.invalidServiceWorker ||= registrations.some(registration => !registration.isDeleted);
    });
    core.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      this.invalidServiceWorker ||= versions.some(version => version.status !== "redundant");
    });
    this.listenForFrames(core);
    core.on("Page.frameStartedNavigating", event => this.onFrameEvent(() => {
      if (event.frameId !== this.mainFrameId) return;
      this.reloadNavigation?.startedNavigation(event.navigationType, event.url, event.loaderId);
      const navigation = this.pendingMainFrameLoaders.get(event.loaderId) ??
        this.pendingSameDocNavIds.get(event.loaderId) ?? { seq: ++this.navEventSeq };
      navigation.url = event.url;
      if ((event.navigationType === "sameDocument" || event.navigationType === "historySameDocument") &&
          !this.pendingMainFrameLoaders.has(event.loaderId)) {
        this.pendingSameDocNavIds.set(event.loaderId, navigation);
      } else {
        this.pendingMainFrameLoaders.set(event.loaderId, navigation);
        this.resetStartupNavIfSuperseded(navigation.seq);
      }
    }));
    core.on("Page.frameNavigated", ({ frame }) => this.onFrameEvent(() => {
      if (frame.id !== this.mainFrameId) return;
      this.reloadNavigation?.committedNavigation(frame.loaderId);
      this.generation++;
      if (this.activeFetchMode === "active" && this.activeFetchOwner) {
        if (this.owner.bootstrapNavigationPending) this.owner.bootstrapNavigationPending = false;
        else this.owner.sawDocumentTear = true;
      }
      this.setLiveFrame(frame);
      const committed = this.pendingMainFrameLoaders.get(frame.loaderId) ?? this.pendingSameDocNavIds.get(frame.loaderId);
      if (committed) {
        this.committedSeq = Math.max(this.committedSeq, committed.seq);
        for (const pending of [this.pendingMainFrameLoaders, this.pendingSameDocNavIds]) {
          for (const [id, nav] of pending) if (nav.seq <= committed.seq) pending.delete(id);
        }
        for (const meta of this.docRequestMeta.values()) {
          if (meta.loaderId !== frame.loaderId && meta.seq < committed.seq) meta.superseded = true;
        }
        this.resetStartupNavIfSuperseded(committed.seq);
      }
      this.pruneRetiredLoaders();
    }));
    core.on("Page.navigatedWithinDocument", event => this.onFrameEvent(() => {
      if (event.frameId !== this.mainFrameId) return;
      this.reloadNavigation?.markDrift();
      this.setLiveUrl(event.url);
      const match = [...this.pendingSameDocNavIds.values()].find(nav => nav.url === event.url);
      if (match) {
        for (const [id, nav] of this.pendingSameDocNavIds) {
          if (nav.seq <= match.seq) this.pendingSameDocNavIds.delete(id);
        }
      }
    }));
    core.on("Page.frameRequestedNavigation", event => this.onFrameEvent(() => {
      if (event.frameId !== this.mainFrameId) return;
      this.reloadNavigation?.requestedNavigation(event.reason, event.url, event.disposition);
      if (event.disposition !== "currentTab") return;
      this.overlappingStartupNavRequested ||= this.pendingStartupNavSeq !== null;
      this.pendingStartupNavSeq = ++this.navEventSeq;
      this.startupNavClearCandidate = null;
    }));
    core.on("Page.frameClearedScheduledNavigation", event => this.onFrameEvent(() => {
      if (event.frameId === this.mainFrameId && this.pendingStartupNavSeq !== null && !this.overlappingStartupNavRequested) {
        this.startupNavClearCandidate = { reqSeq: this.pendingStartupNavSeq, clearSeq: ++this.navEventSeq };
      }
    }));
    let loadingLoaderId = "";
    core.on("Page.frameStartedLoading", event => this.onFrameEvent(() => {
      if (event.frameId === this.mainFrameId) loadingLoaderId = this.liveMainFrameLoaderId;
    }));
    core.on("Page.frameStoppedLoading", event => this.onFrameEvent(() => {
      if (event.frameId !== this.mainFrameId) return;
      const pending = this.pendingMainFrameLoaders.get(loadingLoaderId);
      if (loadingLoaderId === this.liveMainFrameLoaderId && pending && pending.seq <= this.committedSeq &&
          ![...this.docRequestMeta.values()].some(meta => meta.loaderId === loadingLoaderId)) {
        this.pendingMainFrameLoaders.delete(loadingLoaderId);
      }
      loadingLoaderId = "";
    }));
    core.on("Runtime.executionContextCreated", ({ context }) => {
      const aux: { isDefault?: unknown; frameId?: string } | undefined = context.auxData;
      this.liveContexts.set(context.uniqueId, {
        ...(aux?.frameId && { frameId: aux.frameId }), isDefault: aux?.isDefault !== false, name: context.name,
      });
      if (context.name === worldName && aux?.isDefault === false &&
          aux.frameId === this.mainFrameId) this.isolatedUniqueContextId = context.uniqueId;
    });
    core.on("Runtime.executionContextDestroyed", event => {
      this.liveContexts.delete(event.executionContextUniqueId);
      this.activeDocByUniqueContext.delete(event.executionContextUniqueId);
      if (this.isolatedUniqueContextId === event.executionContextUniqueId) this.isolatedUniqueContextId = "";
    });
    core.on("Runtime.executionContextsCleared", () => {
      this.liveContexts.clear();
      this.activeDocByUniqueContext.clear();
      this.isolatedUniqueContextId = "";
    });
    const probe = (frame: Frame) => { void this.ensureOopifTracked(frame); };
    this.page.on("frameattached", probe);
    this.page.on("framenavigated", probe);
    this.stopFrameProbes = () => {
      this.page.off("frameattached", probe);
      this.page.off("framenavigated", probe);
    };

    await raceWithDeadline(core.send("ServiceWorker.enable"), deadline);
    await raceWithDeadline(core.send("Page.enable"), deadline);
    if (!this.isolatedInitInstalled) {
      await raceWithDeadline(core.send("Page.addScriptToEvaluateOnNewDocument", {
        source: isolatedWorldScript, worldName, runImmediately: true,
      }), deadline);
      this.isolatedInitInstalled = true;
    }
    const tree = await raceWithDeadline(this.frameTree(), deadline);
    this.mainFrameId = tree.frame.id;
    this.liveMainFrameLoaderId = tree.frame.loaderId;
    this.liveMainFrameUrl = tree.frame.url + (tree.frame.urlFragment ?? "");
    this.seedChildren(tree);
    for (const event of this.preFrameTreeBuffer.splice(0)) event();
    await raceWithDeadline(Promise.all(this.page.frames().map(frame => this.ensureOopifTracked(frame))), deadline);
    await raceWithDeadline(core.send("Page.createIsolatedWorld", {
      frameId: this.mainFrameId, worldName, grantUniveralAccess: false,
    }), deadline);
    await raceWithDeadline(core.send("Runtime.enable"), deadline);
    if (!await this.evaluate<boolean>("ensureIsolatedWorldReady()", deadline)) throw invalidContract();
    if (this.invalidServiceWorker) throw invalidContract();

    const fetchSession = this.fetchSession = await attach();
    fetchSession.once("close", () => this.sessionClosed());
    fetchSession.on("Network.requestWillBeSent", event => {
      if (event.frameId !== this.mainFrameId || event.type !== "Document") return;
      if (event.redirectResponse) this.sawMainFrameRedirect = true;
      this.reloadNavigation?.documentRequested(event.loaderId, event.requestId);
      if (this.activeFetchMode === "idle_passthrough" && !this.retiredLoaderIds.has(event.loaderId) &&
          !this.retiredDocumentNetworkIds.has(event.requestId)) {
        this.postTeardownNetworkToLoaderId.set(event.requestId, event.loaderId);
      }
      if (this.activeFetchMode === "active") {
        const nav = this.pendingMainFrameLoaders.get(event.loaderId) ??
          this.pendingSameDocNavIds.get(event.loaderId) ?? { seq: ++this.navEventSeq };
        this.pendingSameDocNavIds.delete(event.loaderId);
        if (event.loaderId !== this.liveMainFrameLoaderId) this.pendingMainFrameLoaders.set(event.loaderId, nav);
        this.resetStartupNavIfSuperseded(nav.seq);
        this.docRequestMeta.set(event.requestId, {
          loaderId: event.loaderId, seq: nav.seq, owner: this.activeFetchOwner, superseded: false,
        });
      }
      const waiters = this.idleAttributionWaiters.get(event.requestId);
      if (waiters?.generation === this.idleGeneration) {
        for (const resolve of waiters.resolves) resolve(event.loaderId);
      }
    });
    fetchSession.on("Network.loadingFinished", ({ requestId }) => { this.finishRequest(requestId); });
    fetchSession.on("Network.loadingFailed", event => {
      if (event.type !== "Document") return;
      this.reloadNavigation?.documentLoadingFailed(event.requestId);
      const meta = this.finishRequest(event.requestId);
      if (!meta) return;
      const superseded = meta.superseded ||
        [...this.pendingMainFrameLoaders.values()].some(nav => nav.seq > meta.seq) ||
        (this.liveMainFrameLoaderId !== meta.loaderId && this.committedSeq > meta.seq);
      this.pendingMainFrameLoaders.delete(meta.loaderId);
      this.pruneRetiredLoaders();
      if (this.activeFetchMode === "active" && meta.owner === this.activeFetchOwner && !this.latches.blockedHopReason &&
          !(event.canceled === true && superseded)) this.latches.fetchErrorReason ??= "navigation_failed";
    });
    fetchSession.on("Fetch.requestPaused", event => {
      const owner = this.activeFetchOwner;
      const decision = this.decideFetch(event);
      owner?.pendingFetchDecisions.add(decision);
      void decision.then(() => owner?.pendingFetchDecisions.delete(decision));
    });
    await raceWithDeadline(fetchSession.send("Network.enable"), deadline);
    this.cdpInitPhase = "fetch_attached";
    await raceWithDeadline(fetchSession.send("Fetch.enable", {
      patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }],
    }), deadline);
    this.cdpInitPhase = "ready";
  }

  private sessionClosed(): void {
    if (this.disposingPartialSession || this.page.isClosed()) return;
    this.guardLost = true;
    this.quarantine();
  }

  private listenForFrames(session: CDPSession): void {
    session.on("Page.frameAttached", ({ frameId }) => this.onFrameEvent(() => {
      this.frameRegistryGen++;
      this.knownSubframeIds.add(frameId);
    }));
    session.on("Page.frameDetached", ({ frameId, reason }) => this.onFrameEvent(() => {
      if (reason !== "remove") return;
      this.frameRegistryGen++;
      this.knownSubframeIds.delete(frameId);
      for (const [frame, entry] of this.oopifSessions) {
        if (entry.frameId === frameId) {
          this.oopifProbeSeq.delete(frame);
          this.oopifSessions.delete(frame);
          void entry.session.detach().catch(() => {});
        }
      }
    }));
  }

  private seedChildren(tree: FrameTree): void {
    for (const child of tree.childFrames ?? []) {
      this.knownSubframeIds.add(child.frame.id);
      this.seedChildren(child);
    }
  }

  private async ensureOopifTracked(frame: Frame): Promise<void> {
    if (frame === this.page.mainFrame() || frame.isDetached() || this.oopifSessions.has(frame) || !this.mainFrameId) return;
    const epoch = (this.oopifProbeSeq.get(frame) ?? 0) + 1;
    const registry = this.frameRegistryGen;
    this.oopifProbeSeq.set(frame, epoch);
    const valid = () => !frame.isDetached() && this.oopifProbeSeq.get(frame) === epoch &&
      this.frameRegistryGen === registry && !this.page.isClosed();
    const deadline = performance.now() + 1_000;
    let session: CDPSession | undefined;
    let retained = false;
    const attach = this.page.context().newCDPSession(frame);
    try {
      session = await raceWithDeadline(attach, Math.min(deadline, this.activeFetchMode === "active" ? this.owner.deadlineMs : deadline));
      if (!valid()) return;
      this.listenForFrames(session);
      await raceWithDeadline(session.send("Page.enable"), deadline);
      if (!valid()) return;
      const { frameTree } = await raceWithDeadline(session.send("Page.getFrameTree"), deadline);
      if (!valid() || !this.knownSubframeIds.has(frameTree.frame.id)) return;
      const entry = { session, epoch, frameId: frameTree.frame.id };
      this.oopifSessions.set(frame, entry);
      session.once("close", () => {
        if (this.oopifSessions.get(frame) !== entry) return;
        this.oopifSessions.delete(frame);
        void this.ensureOopifTracked(frame);
      });
      this.seedChildren(frameTree);
      retained = true;
    } catch {
      // Same-process frames cannot be attached via Playwright's frame CDP entry point.
    } finally {
      if (!retained) void attach.then(candidate => candidate.detach()).catch(() => {});
    }
  }

  private resetStartupNavIfSuperseded(seq: number): void {
    if (this.pendingStartupNavSeq !== null && seq > this.pendingStartupNavSeq) this.clearStartupNav();
  }

  private clearStartupNav(): void {
    this.pendingStartupNavSeq = this.startupNavClearCandidate = null;
    this.overlappingStartupNavRequested = false;
  }

  private setLiveFrame(frame: FrameInfo): void {
    this.liveMainFrameLoaderId = frame.loaderId;
    this.setLiveUrl(frame.url + (frame.urlFragment ?? ""));
  }

  private setLiveUrl(url: string): void {
    this.liveMainFrameUrl = url;
    if (this.activeFetchMode === "active") {
      this.latches.loginLatchTriggered ||= this.owner.routePolicy(url) === "access_required";
    }
  }

  private finishRequest(requestId: string): DocumentRequest | undefined {
    const meta = this.docRequestMeta.get(requestId);
    this.docRequestMeta.delete(requestId);
    this.postTeardownNetworkToLoaderId.delete(requestId);
    this.retiredDocumentNetworkIds.delete(requestId);
    this.pruneRetiredLoaders();
    return meta;
  }

  private pruneRetiredLoaders(): void {
    for (const id of this.retiredLoaderIds) {
      if (!this.pendingMainFrameLoaders.has(id) && ![...this.docRequestMeta.values()].some(meta => meta.loaderId === id)) {
        this.retiredLoaderIds.delete(id);
      }
    }
  }

  private clearAttribution(): void {
    this.postTeardownNetworkToLoaderId.clear();
    for (const waiters of this.idleAttributionWaiters.values()) for (const resolve of waiters.resolves) resolve();
    this.idleAttributionWaiters.clear();
  }

  private quarantine(): void {
    this.pageTaintedUnrecoverable = true;
    this.changeFetchMode("quarantined_abort_guarded");
  }

  private async attributedLoader(requestId: string): Promise<string | undefined> {
    const waiters = this.idleAttributionWaiters.get(requestId) ?? { generation: this.idleGeneration, resolves: new Set<(loaderId?: string) => void>() };
    this.idleAttributionWaiters.set(requestId, waiters);
    let resolve!: (loaderId?: string) => void;
    const wait = new Promise<string | undefined>(done => { resolve = done; });
    waiters.resolves.add(resolve);
    try {
      const [loader] = await raceWithDeadline(Promise.all([wait, this.fetchSession!.send("Network.enable")]),
        performance.now() + idleAttributionTimeoutMs);
      return loader;
    } catch {
      return undefined;
    } finally {
      waiters.resolves.delete(resolve);
      if (!waiters.resolves.size && this.idleAttributionWaiters.get(requestId) === waiters) this.idleAttributionWaiters.delete(requestId);
    }
  }

  private async decideFetch(params: RequestPause): Promise<void> {
    const session = this.fetchSession!;
    const requestId = params.requestId;
    const fail = () => session.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    const resume = () => session.send("Fetch.continueRequest", { requestId });
    const validMain = Boolean(this.mainFrameId && params.frameId === this.mainFrameId);
    const knownSubframe = this.mainFrameId && params.frameId && params.frameId !== this.mainFrameId &&
      this.knownSubframeIds.has(params.frameId);
    const unguarded = knownSubframe || (params.resourceType !== undefined && params.resourceType !== "Document");
    const pauseGen = this.idleGeneration;
    const mode = this.activeFetchMode;
    const owner = this.activeFetchOwner;
    const currentPause = () => mode === "active"
      ? owner !== null && this.activeFetchOwner === owner
      : this.idleGeneration === pauseGen;
    try {
      if (unguarded) {
        await resume();
        return;
      }
      const networkId = params.networkId;
      if (networkId && this.retiredDocumentNetworkIds.has(networkId)) {
        this.quarantine();
        await fail();
        return;
      }
      if (mode === "quarantined_abort_guarded" || mode === "drain_abort_guarded") {
        if (mode === "drain_abort_guarded") this.teardownSawLatePause = true;
        await fail();
        return;
      }
      const url = params.request.url + (params.request.urlFragment ?? "");
      if (!validMain || (mode === "active" && boundedHttpUrl(url)?.origin !== owner?.baseOrigin)) {
        if (mode === "active") this.latches.blockedHopReason ??= owner?.phase === "setup" ? "invalid_contract" : "wrong_route";
        else this.quarantine();
        await fail();
        return;
      }
      if (mode === "idle_passthrough" || this.retiredLoaderIds.size) {
        const knownLoader = networkId ? this.postTeardownNetworkToLoaderId.get(networkId) ??
          this.docRequestMeta.get(networkId)?.loaderId : undefined;
        const loader = knownLoader ?? (networkId ? await this.attributedLoader(networkId) : undefined);
        if (!loader || this.retiredLoaderIds.has(loader) ||
            !currentPause() || this.activeFetchMode !== mode) {
          if (currentPause()) this.quarantine();
          await fail();
          return;
        }
      }
      await resume();
    } catch (error) {
      if (unguarded) return;
      this.closed(error);
      if (currentPause()) {
        if (mode === "idle_passthrough") this.quarantine();
        else if (this.reloadNavigation) this.latches.blockedHopReason ??= "wrong_route";
        else if (owner) owner.actionWindowLatches.fetchErrorReason ??= owner.actionWindowLatches.blockedHopReason ?? "navigation_failed";
      }
      await fail().catch(() => {});
    }
  }

  private async frameTree() {
    const { frameTree } = await this.coreSession!.send("Page.getFrameTree");
    return frameTree;
  }

  private async drain(deadline: number): Promise<void> {
    const decisions = this.activeFetchOwner?.pendingFetchDecisions;
    while (decisions?.size) await raceWithDeadline(Promise.all(decisions), deadline);
  }

  private async flush(deadline: number) {
    await this.drain(deadline);
    const tree = await raceWithDeadline(this.frameTree(), deadline);
    await raceWithDeadline(this.fetchSession!.send("Network.enable"), deadline);
    await this.drain(deadline);
    return tree;
  }

  private async tryClearCanceledStartupNav(deadline: number): Promise<void> {
    const pending = this.pendingStartupNavSeq;
    if (pending === null || this.startupNavClearCandidate?.reqSeq !== pending ||
        this.overlappingStartupNavRequested || this.pendingMainFrameLoaders.size) return;
    const seq = this.navEventSeq;
    const context = this.isolatedUniqueContextId;
    if (!context) return;
    const observation = await raceWithDeadline(this.coreSession!.send("Runtime.evaluate", {
      uniqueContextId: context, awaitPromise: true,
      expression: "new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))",
    }), deadline);
    if (observation.exceptionDetails) return;
    const { frame } = await this.flush(deadline);
    if (this.navEventSeq === seq && this.pendingStartupNavSeq === pending &&
        !this.overlappingStartupNavRequested && !this.pendingMainFrameLoaders.size &&
        this.isolatedUniqueContextId === context && frame.loaderId === this.liveMainFrameLoaderId &&
        !this.teardownSawLatePause) this.clearStartupNav();
  }

  private navigationPending(): boolean {
    return this.pendingMainFrameLoaders.size !== 0 || this.pendingSameDocNavIds.size !== 0 ||
      this.pendingStartupNavSeq !== null || (this.activeFetchOwner?.pendingFetchDecisions.size ?? 0) !== 0;
  }

  async release(): Promise<void> {
    const retirement = await this.retireOwnerSafely();
    if (!retirement.ok) throw toSanitizedOutcomeError(undefined, retirement.reasonCode);
    if (retirement.cleanupWarning) throw retirement.cleanupWarning;
  }

  private async retireOwnerSafely(): Promise<Retirement> {
    const owner = this.activeFetchOwner;
    if (!owner || owner.retired || !this.unlock) return { ok: false, reasonCode: "invalid_contract" };
    const unlock = this.unlock;
    try {
      return await this.teardownOwner(owner);
    } catch (error) {
      this.quarantine();
      return { ok: false, reasonCode: this.closed(error) ? "page_closed" : "invalid_contract" };
    } finally {
      this.activeFetchOwner = null;
      this.unlock = undefined;
      unlock();
    }
  }

  private async teardownOwner(owner: RunOwner): Promise<Retirement> {
    owner.retired = true;
    owner.liveGuard.active = false;
    this.teardownSawLatePause = false;
    const deadline = performance.now() + teardownTimeoutMs;
    const reject = (reasonCode: IncompleteReason = "invalid_contract"): Retirement => {
      this.quarantine();
      return { ok: false, reasonCode };
    };
    const clean = (): Retirement => ({
      ok: true,
      ...(takeTeardownFault("faultCleanupOnceInTeardown") && { cleanupWarning: invalidContract() }),
    });

    const retireFloor = owner.epoch + 1;
    const retirementFault = takeTeardownFault("faultRetirementOnceInTeardown");
    if (retirementFault || this.pageTaintedUnrecoverable || this.guardLost || this.cdpInitPhase === "fetch_attached") {
      this.quarantine();
    } else {
      this.changeFetchMode("drain_abort_guarded");
    }
    const drain = this.drain(deadline).catch(() => false);
    const contexts = retirementFault ? [] : [...owner.touchedUniqueContextIds].filter(id => this.liveContexts.has(id));
    const results = await Promise.all(contexts.map(async id => {
      try {
        const identity = await this.evaluate<DocumentIdentity>(`sameviewDocument.retire(${retireFloor})`, deadline, id);
        if (identity.ownerEpoch < retireFloor) return false;
        if (this.liveContexts.has(id)) this.activeDocByUniqueContext.set(id, identity);
        this.nextEpoch = Math.max(this.nextEpoch, identity.ownerEpoch + 1);
        return true;
      } catch {
        return !this.liveContexts.has(id);
      }
    }));
    const retirementSucceeded = !retirementFault && !results.includes(false) && await drain !== false;
    if (owner.closeOwnedTarget) {
      const guardIntact = !this.pageTaintedUnrecoverable && !this.teardownSawLatePause;
      await raceWithDeadline(owner.closeOwnedTarget(), deadline);
      if (!this.page.isClosed() || !retirementSucceeded || !guardIntact) return reject();
      return clean();
    }
    if (this.closed()) return reject("page_closed");
    if (this.guardLost || this.pageTaintedUnrecoverable || !retirementSucceeded) return reject();
    if (this.cdpInitPhase !== "ready") {
      await this.disposePartialSessions(deadline);
      this.changeFetchMode("idle_passthrough");
      return clean();
    }

    const { frame } = await this.flush(deadline);
    await this.tryClearCanceledStartupNav(deadline);
    if (this.closed()) return reject("page_closed");
    if (this.pageTaintedUnrecoverable || this.navigationPending() || this.teardownSawLatePause ||
        owner.actionWindowLatches.blockedHopReason || owner.actionWindowLatches.fetchErrorReason ||
        frame.loaderId !== this.liveMainFrameLoaderId) return reject();
    for (const [networkId, meta] of this.docRequestMeta) {
      this.retiredDocumentNetworkIds.add(networkId);
      this.retiredLoaderIds.add(meta.loaderId);
    }
    this.changeFetchMode("idle_passthrough");
    return clean();
  }

  private async disposePartialSessions(deadline: number): Promise<void> {
    this.disposingPartialSession = true;
    this.stopFrameProbes?.();
    const sessions = [this.coreSession, this.fetchSession, ...[...this.oopifSessions.values()].map(entry => entry.session)];
    this.oopifSessions.clear();
    this.frameRegistryGen++;
    this.mainFrameId = "";
    try {
      await raceWithDeadline(Promise.all(sessions.map(session => session?.detach())), deadline);
    } finally {
      this.coreSession = this.fetchSession = null;
      this.cdpInitPhase = "uninitialized";
      this.isolatedInitInstalled = false;
      this.isolatedUniqueContextId = "";
      this.liveContexts.clear();
      this.activeDocByUniqueContext.clear();
      this.knownSubframeIds.clear();
      this.preFrameTreeBuffer.length = 0;
      this.pendingMainFrameLoaders.clear();
      this.pendingSameDocNavIds.clear();
      this.clearStartupNav();
      this.disposingPartialSession = false;
    }
  }

  boundary(href = this.liveMainFrameUrl): IncompleteReason | null {
    const reloadReason = this.reloadFailure();
    if (reloadReason) return reloadReason;
    if (this.invalidServiceWorker || this.pageTaintedUnrecoverable) return "invalid_contract";
    try {
      assertGuardedPage(this.page);
    } catch {
      return "invalid_contract";
    }
    const { blockedHopReason, pendingSetupActionError, fetchErrorReason, loginLatchTriggered } = this.latches;
    if (blockedHopReason || pendingSetupActionError) return blockedHopReason ?? pendingSetupActionError;
    const { phase, baseOrigin, routePolicy } = this.owner;
    const wrongBoundary = phase === "setup" ? "invalid_contract" : "wrong_route";
    if (/^https?:/i.test(href) && boundedHttpUrl(href)?.origin !== baseOrigin) return wrongBoundary;
    if (fetchErrorReason && !this.reloadNavigation) return fetchErrorReason;
    if (!boundedHttpUrl(href)) return wrongBoundary;
    if (loginLatchTriggered || routePolicy(href) === "access_required") return "access_required";
    return routePolicy(href);
  }

  async goto(url: string, deadline: number): Promise<string> {
    let failed = false;
    this.owner.bootstrapNavigationPending = true;
    try {
      await raceWithDeadline(this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 0 }), deadline);
    } catch (error) {
      failed = true;
      if (!this.closed(error)) this.latches.fetchErrorReason ??= "navigation_failed";
    }
    try {
      await this.flush(deadline);
    } catch (error) {
      if (!this.closed(error)) this.latches.fetchErrorReason ??= "navigation_failed";
    } finally {
      this.owner.bootstrapNavigationPending = false;
    }
    const reason = this.boundary();
    if (reason || failed) throw toSanitizedOutcomeError(undefined, reason ?? "navigation_failed");
    return this.liveMainFrameUrl;
  }

  async setupActionFailed(error: unknown, deadline: number): Promise<never> {
    this.closed(error);
    this.latches.pendingSetupActionError = "action_failed";
    try {
      await this.flush(deadline);
    } catch (flushError) {
      this.closed(flushError);
    }
    throw toSanitizedOutcomeError(undefined, this.boundary() ?? "action_failed");
  }

  runtime(deadline: number): void {
    this.owner.phase = "runtime";
    this.owner.deadlineMs = deadline;
  }

  stamp() {
    return { generation: this.generation, loader: this.liveMainFrameLoaderId, context: this.isolatedUniqueContextId,
      epoch: this.owner.epoch };
  }

  private reloadFailure(loader = this.liveMainFrameLoaderId): IncompleteReason | null {
    if (this.closed()) return "page_closed";
    const reload = this.reloadNavigation;
    return reload?.reason(this.latches.blockedHopReason === "wrong_route", this.liveMainFrameLoaderId, loader) ?? null;
  }

  async withReload<T extends { href: string }>(accepted: ReturnType<PageGuard["stamp"]>, href: string, docId: string, deadline: number,
    readReplacement: () => Promise<T>): Promise<T> {
    let reloadTabClosed = this.page.isClosed();
    const onClose = () => { reloadTabClosed = true; };
    this.page.on("close", onClose);
    const navigation = new ReloadNavigation(href, accepted.loader);
    let committed = false;
    let frameLoader = accepted.loader;
    const failure = () => reloadTabClosed ? "page_closed" : this.reloadFailure(frameLoader);
    const requireClear = () => {
      const reason = failure();
      if (reason) throw toSanitizedOutcomeError(undefined, reason);
    };
    try {
      requireClear();
      const { frame: before } = await this.flush(deadline);
      requireClear();
      const live = this.stamp();
      if (this.navigationPending() || live.generation !== accepted.generation || live.context !== accepted.context ||
          live.loader !== accepted.loader || before.loaderId !== accepted.loader ||
          this.liveMainFrameUrl !== href || before.url + (before.urlFragment ?? "") !== href) {
        throw toSanitizedOutcomeError(undefined, "wrong_route");
      }
      const boundary = this.boundary();
      if (boundary) throw toSanitizedOutcomeError(undefined, boundary);
      this.runtime(deadline);
      this.reloadNavigation = navigation;
      const result = await this.evaluate<string>(`(() => {
        const state = sameviewDocument.identity();
        if (state.ownerEpoch !== ${accepted.epoch} || state.docId !== ${JSON.stringify(docId)} ||
            location.href !== ${JSON.stringify(href)}) return "pre_trigger_drift";
        window.location.reload();
        return "triggered";
      })()`, deadline, accepted.context);
      if (result !== "triggered") throw toSanitizedOutcomeError(undefined, "wrong_route");
      navigation.didTrigger();
      while (performance.now() < deadline) {
        const { frame } = await this.flush(deadline);
        frameLoader = frame.loaderId;
        requireClear();
        if (navigation.matchesCommit(frameLoader) && frameLoader === this.liveMainFrameLoaderId) {
          committed = true;
          this.confirmCurrentDocument();
          const snapshot = await readReplacement();
          const { frame: after } = await this.flush(deadline);
          frameLoader = after.loaderId;
          if (!navigation.matchesCommit(frameLoader) || this.liveMainFrameLoaderId !== frameLoader ||
              after.url + (after.urlFragment ?? "") !== snapshot.href || this.liveMainFrameUrl !== snapshot.href) {
            navigation.markDrift();
          }
          requireClear();
          return snapshot;
        }
        await sleep(Math.min(20, Math.max(0, deadline - performance.now())));
      }
      throw toSanitizedOutcomeError(undefined, "wrong_route");
    } catch (error) {
      if (!this.closed(error) && !reloadTabClosed && this.reloadNavigation && performance.now() < deadline) {
        try {
          const { frame } = await this.flush(deadline);
          frameLoader = frame.loaderId;
        } catch (flushError) {
          this.closed(flushError);
        }
      }
      const reason = failure();
      throw reason ? toSanitizedOutcomeError(undefined, reason)
        : toSanitizedOutcomeError(error, committed ? "readiness_timeout" : "wrong_route");
    } finally {
      this.reloadNavigation = null;
      this.page.off("close", onClose);
    }
  }

  async evaluate<T>(expression: string, deadline: number, context = this.isolatedUniqueContextId): Promise<T> {
    if (!context) throw new Error("Isolated world context is unavailable");
    const response = await raceWithDeadline(this.coreSession!.send("Runtime.evaluate", {
      uniqueContextId: context, expression, awaitPromise: false, returnByValue: true,
    }), deadline);
    if (response.exceptionDetails) throw new Error("Isolated world evaluation failed");
    return response.result.value as T;
  }

  get sawDocumentTear(): boolean { return this.owner.sawDocumentTear; }

  confirmCurrentDocument(): void { this.owner.sawDocumentTear = false; }

  async ensureDocumentIdentity(deadline: number, context: string, contract: ShareableContract): Promise<string> {
    const live = this.liveContexts.get(context);
    if (context !== this.isolatedUniqueContextId || !live || live.isDefault || live.name !== worldName ||
        live.frameId !== this.mainFrameId || !this.owner.liveGuard.active) throw new Error("Isolated world context is unavailable");
    this.owner.touchedUniqueContextIds.add(context);
    const { epoch } = this.owner;
    const known = this.activeDocByUniqueContext.get(context);
    let docId = known?.docId;
    if (!docId || known?.ownerEpoch !== epoch) {
      const identity = await this.evaluate<DocumentIdentity | null>(
        `sameviewDocument.ensureDocumentIdentity(${JSON.stringify(docId ?? null)}, ${JSON.stringify(randomUUID())}, ${epoch})`,
        deadline, context);
      if (!identity?.docId || !this.liveContexts.has(context)) throw new Error("Isolated document identity changed");
      this.activeDocByUniqueContext.set(context, identity);
      docId = identity.docId;
    }
    const armed = await this.evaluate<boolean>(
      `sameviewDocument.ensureMonitorArmed(${JSON.stringify(docId)}, ${epoch}, ${JSON.stringify(contract.readiness)})`,
      deadline, context);
    if (!armed) throw new Error("Isolated document owner changed");
    return docId;
  }

  async promotable(href: string, stamp: ReturnType<PageGuard["stamp"]>, deadline: number): Promise<boolean> {
    if (this.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    await this.drain(deadline);
    await this.tryClearCanceledStartupNav(deadline);
    const { frame } = await this.flush(deadline);
    if (this.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    const committedHref = frame.url + (frame.urlFragment ?? "");
    const reason = this.reloadFailure(frame.loaderId) ?? this.boundary(committedHref) ?? this.boundary();
    if (reason) throw toSanitizedOutcomeError(undefined, reason);
    return performance.now() < deadline && !this.navigationPending() &&
      this.generation === stamp.generation && this.isolatedUniqueContextId === stamp.context &&
      this.liveMainFrameLoaderId === stamp.loader && frame.loaderId === stamp.loader &&
      this.liveMainFrameUrl === href && committedHref === href;
  }
}
