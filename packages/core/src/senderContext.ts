
import type { Browser, BrowserContext, BrowserContextOptions } from "playwright";
import { toSanitizedOutcomeError } from "./errors.js";
import { rejectExplicitUndefinedOwnKeysDeep } from "./validation.js";

const guardedSenderContexts = new WeakSet<BrowserContext>();

export async function createGuardedSenderContext(browser: Browser, options?: BrowserContextOptions): Promise<BrowserContext> {
  rejectExplicitUndefinedOwnKeysDeep(options);
  try {
    const context = await browser.newContext({ ...options, serviceWorkers: "block" });
    guardedSenderContexts.add(context);
    return context;
  } catch (error) {
    throw toSanitizedOutcomeError(error);
  }
}

export function isGuardedSenderContext(context: BrowserContext): boolean {
  return guardedSenderContexts.has(context);
}
