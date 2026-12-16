import type { IncompleteReason } from "./errors.js";

type NetworkEvent =
  | { loaderId: string; requestId: string }
  | { requestId: string };

export class ReloadNavigation {
  private requested = false;
  private startedLoaderId: string | null = null;
  private triggered = false;
  private reloadLoaderId: string | null = null;
  private reloadDocumentRequestId: string | null = null;
  private committedLoaderId: string | null = null;
  private drift = false;
  private documentFailed = false;
  private readonly reloadNetworkBuffer: NetworkEvent[] = [];

  constructor(private readonly url: string, private readonly senderLoaderId: string) {}

  requestedNavigation(reason: string, url: string, disposition: string): void {
    if (this.requested || reason !== "reload" || url !== this.url || disposition !== "currentTab") this.drift = true;
    else this.requested = true;
    this.bind();
  }

  startedNavigation(type: string, url: string, loaderId: string): void {
    if (this.startedLoaderId !== null || type !== "reload" || url !== this.url ||
        !loaderId || loaderId === this.senderLoaderId) this.drift = true;
    else this.startedLoaderId = loaderId;
    this.bind();
  }

  didTrigger(): void {
    this.triggered = true;
    this.bind();
  }

  private bind(): void {
    if (this.drift || this.reloadLoaderId !== null || !this.triggered || !this.requested || this.startedLoaderId === null) return;
    this.reloadLoaderId = this.startedLoaderId;
    // Page.pdl has no per-call token. Network events on the Fetch session can arrive before the Page events.
    for (const event of this.reloadNetworkBuffer.splice(0)) this.network(event);
  }

  private network(event: NetworkEvent): void {
    if (this.reloadLoaderId === null) {
      if (this.reloadNetworkBuffer.length === 64) this.drift = true;
      else this.reloadNetworkBuffer.push(event);
    } else if ("loaderId" in event) {
      if (event.loaderId !== this.reloadLoaderId) this.drift = true;
      else this.reloadDocumentRequestId ??= event.requestId;
    } else if (event.requestId === this.reloadDocumentRequestId) {
      this.documentFailed = true;
    }
  }

  documentRequested(loaderId: string, requestId: string): void {
    this.network({ loaderId, requestId });
  }

  documentLoadingFailed(requestId: string): void {
    if (this.reloadLoaderId !== null || this.reloadNetworkBuffer.some(event =>
      "loaderId" in event && event.requestId === requestId)) this.network({ requestId });
  }

  committedNavigation(loaderId: string): void {
    if (this.committedLoaderId !== null) this.drift = true;
    this.committedLoaderId = loaderId;
  }

  markDrift(): void {
    this.drift = true;
  }

  matchesCommit(loaderId: string): boolean {
    return this.reloadLoaderId !== null && loaderId === this.reloadLoaderId && loaderId === this.committedLoaderId;
  }

  reason(blocked: boolean, liveLoaderId: string, treeLoaderId: string): IncompleteReason | null {
    const foreignCommit = (loaderId: string) => loaderId !== (this.reloadLoaderId ?? this.startedLoaderId);
    if (blocked || this.drift || (this.committedLoaderId !== null && foreignCommit(this.committedLoaderId)) ||
        (liveLoaderId !== this.senderLoaderId && foreignCommit(liveLoaderId)) ||
        (treeLoaderId !== this.senderLoaderId && foreignCommit(treeLoaderId))) return "wrong_route";
    return this.documentFailed ? "navigation_failed" : null;
  }
}
