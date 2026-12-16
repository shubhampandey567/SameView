import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import type { CDPSession, Frame, Page } from "playwright";
import { DeadlineExpired, isTargetClosedError, raceWithDeadline } from "./deadline.js";
import { invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import { boundedHttpUrl, compileRoutePolicy } from "./regexPolicy.js";
import { assertGuardedPage } from "./senderContext.js";
import type { ShareableContract } from "./contract.js";

const worldName = "sameview_internal";
const isolatedWorldScript = `const sameviewDocument = (() => {
  let documentId = null;
  return {
    ensureDocumentIdentity: candidate => documentId ??= candidate,
    identity: () => documentId,
  };
})();
function ensureIsolatedWorldReady() { return typeof sameviewDocument.identity === "function"; }`;
const idleAttributionTimeoutMs = 250;
type Phase = "setup" | "runtime";
type FetchMode = "active" | "drain_abort_guarded" | "idle_passthrough" | "quarantined_abort_guarded";
type Navigation = { seq: number; url?: string };
type DocumentRequest = { loaderId: string; seq: number; owner: number; superseded: boolean };
type FrameTree = Awaited<ReturnType<PageGuard["frameTree"]>>;
type FrameInfo = { id: string; url: string; urlFragment?: string; loaderId: string };
type RequestPause = { frameId: string; requestId: string; networkId?: string; request: { url: string; urlFragment?: string } };
const pages = new WeakMap<Page, PageGuard>();

export class PageGuard {
  private coreSession?: CDPSession;
  private fetchSession?: CDPSession;
  private mainFrameId = "";
  private readonly preFrameTreeBuffer: Array<() => void> = [];
  private readonly knownSubframeIds = new Set<string>();
  private readonly oopifSessions = new Map<Frame, { session: CDPSession; epoch: number; frameId: string }>();
  private readonly oopifProbeSeq = new WeakMap<Frame, number>();
  private readonly liveContexts = new Map<string, number>();
  private frameRegistryGen = 0;
  private readonly pendingMainFrameLoaders = new Map<string, Navigation>();
  private readonly pendingSameDocNavIds = new Map<string, Navigation>();
  private readonly docRequestMeta = new Map<string, DocumentRequest>();
  private readonly retiredDocumentNetworkIds = new Set<string>();
  private readonly retiredLoaderIds = new Set<string>();
  private readonly postTeardownNetworkToLoaderId = new Map<string, string>();
  private readonly idleAttributionWaiters = new Map<string, Set<(loaderId?: string) => void>>();
  private readonly pendingFetchDecisions = new Set<Promise<void>>();
  private navEventSeq = 0;
  private committedSeq = 0;
  private pendingStartupNavSeq: number | null = null;
  private startupNavClearCandidate: number | null = null;
  private overlappingStartupNavRequested = false;
  private activeFetchMode: FetchMode = "active";
  private pageTaintedUnrecoverable = false;
  private teardownSawLatePause = false;
  private idleGeneration = 0;
  private phase: Phase;
  private deadlineMs: number;
  private baseOrigin: string;
  private routePolicy: ReturnType<typeof compileRoutePolicy>;
  private blockedHopReason: IncompleteReason | null = null;
  private fetchErrorReason: IncompleteReason | null = null;
  pendingSetupActionError: IncompleteReason | null = null;
  private loginLatchTriggered = false;
  private invalidServiceWorker = false;
  private sawTargetClosedError = false;
  private liveMainFrameUrl = "";
  private liveMainFrameLoaderId = "";
  private isolatedUniqueContextId = "";
  private generation = 0;

  private constructor(readonly page: Page, contract: ShareableContract, phase: Phase, deadlineMs: number) {
    this.phase = phase;
    this.deadlineMs = deadlineMs;
    this.baseOrigin = contract.baseOrigin;
    this.routePolicy = this.compileRoute(contract);
    page.once("close", () => this.clearAttribution());
  }

  static async acquire(page: Page, contract: ShareableContract, phase: Phase, deadlineMs: number): Promise<PageGuard> {
    if (page.isClosed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    assertGuardedPage(page);
    const existing = pages.get(page);
    if (existing) {
      if (existing.activeFetchMode !== "idle_passthrough" || existing.pageTaintedUnrecoverable) throw invalidContract();
      existing.clearAttribution();
      existing.idleGeneration++;
      existing.activeFetchMode = "active";
      existing.phase = phase;
      existing.deadlineMs = deadlineMs;
      existing.baseOrigin = contract.baseOrigin;
      existing.routePolicy = existing.compileRoute(contract);
      existing.blockedHopReason = existing.fetchErrorReason = existing.pendingSetupActionError = null;
      existing.loginLatchTriggered = false;
      return existing;
    }
    const entry = new PageGuard(page, contract, phase, deadlineMs);
    pages.set(page, entry);
    try {
      await entry.initialize();
      return entry;
    } catch (error) {
      entry.quarantine();
      if (entry.closed(error)) throw toSanitizedOutcomeError(undefined, "page_closed");
      if (entry.invalidServiceWorker) throw invalidContract();
      throw toSanitizedOutcomeError(error, error instanceof DeadlineExpired ? "readiness_timeout" : "navigation_failed");
    }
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
    const deadline = this.deadlineMs;
    const attach = (target: Page | Frame) => this.page.context().newCDPSession(target);
    const core = this.coreSession = await raceWithDeadline(attach(this.page), deadline);
    core.once("close", () => this.quarantine());
    core.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      this.invalidServiceWorker ||= registrations.some(registration => !registration.isDeleted);
    });
    core.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      this.invalidServiceWorker ||= versions.some(version => version.status !== "redundant");
    });
    this.listenForFrames(core);
    core.on("Page.frameStartedNavigating", event => this.onFrameEvent(() => {
      if (event.frameId !== this.mainFrameId) return;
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
      this.generation++;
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
      this.setLiveUrl(event.url);
      const match = [...this.pendingSameDocNavIds.values()].find(nav => nav.url === event.url);
      if (match) {
        for (const [id, nav] of this.pendingSameDocNavIds) {
          if (nav.seq <= match.seq) this.pendingSameDocNavIds.delete(id);
        }
      }
    }));
    core.on("Page.frameRequestedNavigation", event => this.onFrameEvent(() => {
      if (event.frameId !== this.mainFrameId || event.disposition !== "currentTab") return;
      this.overlappingStartupNavRequested ||= this.pendingStartupNavSeq !== null;
      this.pendingStartupNavSeq = ++this.navEventSeq;
      this.startupNavClearCandidate = null;
    }));
    core.on("Page.frameClearedScheduledNavigation", event => this.onFrameEvent(() => {
      if (event.frameId === this.mainFrameId && this.pendingStartupNavSeq !== null && !this.overlappingStartupNavRequested) {
        this.navEventSeq++;
        this.startupNavClearCandidate = this.pendingStartupNavSeq;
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
      this.liveContexts.set(context.uniqueId, context.id);
      const aux: { isDefault?: unknown; frameId?: string } | undefined = context.auxData;
      if (context.name === worldName && aux?.isDefault === false &&
          aux.frameId === this.mainFrameId) this.isolatedUniqueContextId = context.uniqueId;
    });
    core.on("Runtime.executionContextDestroyed", event => {
      this.liveContexts.delete(event.executionContextUniqueId);
      if (this.isolatedUniqueContextId === event.executionContextUniqueId) this.isolatedUniqueContextId = "";
    });
    core.on("Runtime.executionContextsCleared", () => {
      this.liveContexts.clear();
      this.isolatedUniqueContextId = "";
    });
    const probe = (frame: Frame) => { void this.ensureOopifTracked(frame); };
    this.page.on("frameattached", probe);
    this.page.on("framenavigated", probe);

    await raceWithDeadline(core.send("ServiceWorker.enable"), deadline);
    await raceWithDeadline(core.send("Page.enable"), deadline);
    await raceWithDeadline(core.send("Page.addScriptToEvaluateOnNewDocument", {
      source: isolatedWorldScript, worldName, runImmediately: true,
    }), deadline);
    const tree = await raceWithDeadline(this.frameTree(), deadline);
    this.mainFrameId = tree.frame.id;
    this.setLiveFrame(tree.frame);
    this.seedChildren(tree);
    for (const event of this.preFrameTreeBuffer.splice(0)) event();
    await raceWithDeadline(Promise.all(this.page.frames().map(frame => this.ensureOopifTracked(frame))), deadline);
    await raceWithDeadline(core.send("Page.createIsolatedWorld", {
      frameId: this.mainFrameId, worldName, grantUniveralAccess: false,
    }), deadline);
    await raceWithDeadline(core.send("Runtime.enable"), deadline);
    if (!await this.evaluate<boolean>("ensureIsolatedWorldReady()", deadline)) throw invalidContract();
    if (this.invalidServiceWorker) throw invalidContract();

    const fetchSession = this.fetchSession = await raceWithDeadline(attach(this.page), deadline);
    fetchSession.once("close", () => this.quarantine());
    fetchSession.on("Network.requestWillBeSent", event => {
      if (event.frameId !== this.mainFrameId || event.type !== "Document") return;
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
          loaderId: event.loaderId, seq: nav.seq, owner: this.idleGeneration, superseded: false,
        });
      }
      for (const resolve of this.idleAttributionWaiters.get(event.requestId) ?? []) resolve(event.loaderId);
    });
    fetchSession.on("Network.loadingFinished", ({ requestId }) => { this.finishRequest(requestId); });
    fetchSession.on("Network.loadingFailed", event => {
      const meta = this.finishRequest(event.requestId);
      if (!meta) return;
      const superseded = meta.superseded ||
        [...this.pendingMainFrameLoaders.values()].some(nav => nav.seq > meta.seq) ||
        (this.liveMainFrameLoaderId !== meta.loaderId && this.committedSeq > meta.seq);
      this.pendingMainFrameLoaders.delete(meta.loaderId);
      this.pruneRetiredLoaders();
      if (this.activeFetchMode === "active" && meta.owner === this.idleGeneration && !this.blockedHopReason &&
          !(event.canceled === true && superseded)) this.fetchErrorReason ??= "navigation_failed";
    });
    fetchSession.on("Fetch.requestPaused", event => {
      const decision = this.decideFetch(event);
      this.pendingFetchDecisions.add(decision);
      void decision.then(() => this.pendingFetchDecisions.delete(decision));
    });
    await raceWithDeadline(fetchSession.send("Network.enable"), deadline);
    await raceWithDeadline(fetchSession.send("Fetch.enable", {
      patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }],
    }), deadline);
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
      session = await raceWithDeadline(attach, Math.min(deadline, this.activeFetchMode === "active" ? this.deadlineMs : deadline));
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
    if (this.activeFetchMode === "active") this.loginLatchTriggered ||= this.routePolicy(url) === "access_required";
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
    for (const waiters of this.idleAttributionWaiters.values()) for (const resolve of waiters) resolve();
    this.idleAttributionWaiters.clear();
  }

  private quarantine(): void {
    this.activeFetchMode = "quarantined_abort_guarded";
    this.pageTaintedUnrecoverable = true;
    this.clearAttribution();
  }

  private async attributedLoader(requestId: string): Promise<string | undefined> {
    const existing = this.postTeardownNetworkToLoaderId.get(requestId) ?? this.docRequestMeta.get(requestId)?.loaderId;
    if (existing) return existing;
    const waiters = this.idleAttributionWaiters.get(requestId) ?? new Set();
    this.idleAttributionWaiters.set(requestId, waiters);
    let resolve!: (loaderId?: string) => void;
    const wait = new Promise<string | undefined>(done => { resolve = done; });
    waiters.add(resolve);
    try {
      const [loader] = await raceWithDeadline(Promise.all([wait, this.fetchSession!.send("Network.enable")]),
        performance.now() + idleAttributionTimeoutMs);
      return loader;
    } catch {
      return undefined;
    } finally {
      waiters.delete(resolve);
      if (!waiters.size && this.idleAttributionWaiters.get(requestId) === waiters) this.idleAttributionWaiters.delete(requestId);
    }
  }

  private async decideFetch(params: RequestPause): Promise<void> {
    const session = this.fetchSession!;
    const requestId = params.requestId;
    const fail = () => session.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    const resume = () => session.send("Fetch.continueRequest", { requestId });
    const validIds = Boolean(params.frameId && this.mainFrameId);
    const knownSubframe = validIds && params.frameId !== this.mainFrameId && this.knownSubframeIds.has(params.frameId);
    const pauseGen = this.idleGeneration;
    const mode = this.activeFetchMode;
    const phase = this.phase;
    try {
      if (knownSubframe) {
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
      if (mode === "idle_passthrough" || this.retiredLoaderIds.size) {
        const loader = networkId ? await this.attributedLoader(networkId) : undefined;
        if (!validIds || params.frameId !== this.mainFrameId || !loader || this.retiredLoaderIds.has(loader) ||
            this.idleGeneration !== pauseGen || this.activeFetchMode !== mode) {
          if (this.idleGeneration === pauseGen) this.quarantine();
          await fail();
          return;
        }
      }
      const url = params.request.url + (params.request.urlFragment ?? "");
      if (mode === "active" && (!validIds || params.frameId !== this.mainFrameId ||
          boundedHttpUrl(url)?.origin !== this.baseOrigin)) {
        this.blockedHopReason ??= phase === "setup" ? "invalid_contract" : "wrong_route";
        await fail();
        return;
      }
      await resume();
    } catch (error) {
      if (knownSubframe) return;
      this.closed(error);
      if (this.idleGeneration === pauseGen) {
        if (this.activeFetchMode === "idle_passthrough") this.quarantine();
        else this.fetchErrorReason ??= this.blockedHopReason ?? "navigation_failed";
      }
      await fail().catch(() => {});
    }
  }

  private async frameTree() {
    const { frameTree } = await this.coreSession!.send("Page.getFrameTree");
    return frameTree;
  }

  private async drain(deadline: number): Promise<void> {
    while (this.pendingFetchDecisions.size) {
      await raceWithDeadline(Promise.all(this.pendingFetchDecisions), deadline);
    }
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
    if (pending === null || this.startupNavClearCandidate !== pending ||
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
      this.pendingStartupNavSeq !== null || this.pendingFetchDecisions.size !== 0;
  }

  async release(): Promise<void> {
    if (this.page.isClosed()) return;
    if (this.pageTaintedUnrecoverable) {
      this.quarantine();
      return;
    }
    this.activeFetchMode = "drain_abort_guarded";
    const deadline = performance.now() + 1_000;
    try {
      await this.tryClearCanceledStartupNav(deadline);
      const { frame } = await this.flush(deadline);
      const retirementSucceeded = !this.navigationPending() && !this.teardownSawLatePause &&
        frame.loaderId === this.liveMainFrameLoaderId;
      if (this.pageTaintedUnrecoverable || !retirementSucceeded) {
        this.quarantine();
        return;
      }
      for (const [networkId, meta] of this.docRequestMeta) {
        this.retiredDocumentNetworkIds.add(networkId);
        this.retiredLoaderIds.add(meta.loaderId);
      }
      this.idleGeneration++;
      this.clearAttribution();
      this.activeFetchMode = "idle_passthrough";
    } catch {
      this.quarantine();
    }
  }

  boundary(href = this.liveMainFrameUrl): IncompleteReason | null {
    if (this.closed()) return "page_closed";
    if (this.invalidServiceWorker || this.pageTaintedUnrecoverable) return "invalid_contract";
    try {
      assertGuardedPage(this.page);
    } catch {
      return "invalid_contract";
    }
    if (this.blockedHopReason || this.pendingSetupActionError) return this.blockedHopReason ?? this.pendingSetupActionError;
    const wrongBoundary = this.phase === "setup" ? "invalid_contract" : "wrong_route";
    if (/^https?:/i.test(href) && boundedHttpUrl(href)?.origin !== this.baseOrigin) return wrongBoundary;
    if (this.fetchErrorReason) return this.fetchErrorReason;
    if (!boundedHttpUrl(href)) return wrongBoundary;
    if (this.loginLatchTriggered || this.routePolicy(href) === "access_required") return "access_required";
    return this.routePolicy(href);
  }

  async goto(url: string, deadline: number): Promise<void> {
    let failed = false;
    try {
      await raceWithDeadline(this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 0 }), deadline);
    } catch (error) {
      failed = true;
      if (!this.closed(error)) this.fetchErrorReason ??= "navigation_failed";
    }
    try {
      await this.flush(deadline);
    } catch (error) {
      if (!this.closed(error)) this.fetchErrorReason ??= "navigation_failed";
    }
    const reason = this.boundary();
    if (reason || failed) throw toSanitizedOutcomeError(undefined, reason ?? "navigation_failed");
  }

  async setupActionFailed(error: unknown, deadline: number): Promise<never> {
    this.closed(error);
    this.pendingSetupActionError = "action_failed";
    try {
      await this.flush(deadline);
    } catch (flushError) {
      this.closed(flushError);
    }
    throw toSanitizedOutcomeError(undefined, this.boundary() ?? "action_failed");
  }

  runtime(deadline: number): void {
    this.phase = "runtime";
    this.deadlineMs = deadline;
  }

  stamp() {
    return { generation: this.generation, loader: this.liveMainFrameLoaderId, context: this.isolatedUniqueContextId };
  }

  async evaluate<T>(expression: string, deadline: number, context = this.isolatedUniqueContextId): Promise<T> {
    if (!context) throw new Error("Isolated world context is unavailable");
    const response = await raceWithDeadline(this.coreSession!.send("Runtime.evaluate", {
      uniqueContextId: context, expression, awaitPromise: false, returnByValue: true,
    }), deadline);
    if (response.exceptionDetails) throw new Error("Isolated world evaluation failed");
    return response.result.value as T;
  }

  async ensureDocumentIdentity(deadline: number, context: string): Promise<string> {
    return this.evaluate<string>(`sameviewDocument.ensureDocumentIdentity(${JSON.stringify(randomUUID())})`, deadline, context);
  }

  async promotable(href: string, stamp: ReturnType<PageGuard["stamp"]>, deadline: number): Promise<boolean> {
    if (this.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    await this.drain(deadline);
    await this.tryClearCanceledStartupNav(deadline);
    const { frame } = await this.flush(deadline);
    if (this.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    const reason = this.boundary();
    if (reason) throw toSanitizedOutcomeError(undefined, reason);
    return performance.now() < deadline && !this.navigationPending() &&
      this.generation === stamp.generation && this.isolatedUniqueContextId === stamp.context &&
      this.liveMainFrameLoaderId === stamp.loader && frame.loaderId === stamp.loader &&
      this.liveMainFrameUrl === href && frame.url + (frame.urlFragment ?? "") === href;
  }
}
