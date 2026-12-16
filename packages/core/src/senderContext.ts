
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";
import { invalidContract, toSanitizedOutcomeError } from "./errors.js";
import { rejectExplicitUndefinedOwnKeysDeep } from "./validation.js";

const guardedSenderContexts = new WeakSet<BrowserContext>();
const routeTaintedContexts = new WeakSet<BrowserContext>();
const routeTaintedPages = new WeakSet<Page>();

function trackRouting<T extends BrowserContext | Page>(target: T, tainted: WeakSet<T>): void {
  for (const method of ["route", "routeFromHAR"] as const) {
    const original = target[method];
    Object.defineProperty(target, method, {
      value(this: T, ...args: unknown[]) {
        tainted.add(target);
        return Reflect.apply(original, this, args);
      },
    });
  }
}

export async function createGuardedSenderContext(browser: Browser, options?: BrowserContextOptions): Promise<BrowserContext> {
  rejectExplicitUndefinedOwnKeysDeep(options);
  try {
    const context = await browser.newContext({ ...options, serviceWorkers: "block" });
    trackRouting(context, routeTaintedContexts);
    context.on("page", page => trackRouting(page, routeTaintedPages));
    guardedSenderContexts.add(context);
    return context;
  } catch (error) {
    throw toSanitizedOutcomeError(error);
  }
}

export function assertGuardedPage(page: Page): void {
  const context = page.context();
  if (!isGuardedSenderContext(context) || routeTaintedContexts.has(context) ||
      routeTaintedPages.has(page) || context.serviceWorkers().length !== 0) throw invalidContract();
}

export function isGuardedSenderContext(context: BrowserContext): boolean {
  return guardedSenderContexts.has(context);
}
