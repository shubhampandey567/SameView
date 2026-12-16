
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { parseContract, type ContractOutput } from "./validation.js";

const testingHooks = z.strictObject({
  onBeforeRecipientReplay: z.custom<(context: { acceptedDocId: string; settledUrl: string }) => Promise<void>>(
    value => typeof value === "function",
  ).optional(),
  modeAEvalDelayOnce: z.strictObject({
    callIndex: z.int().positive(),
    delayMs: z.number().nonnegative(),
    settleBehavior: z.enum(["fulfill", "reject"]),
  }).optional(),
  faultCleanupOnceInTeardown: z.boolean().optional(),
  faultRetirementOnceInTeardown: z.boolean().optional(),
});

export type SameViewTestingHooks = ContractOutput<typeof testingHooks>;

type TestingScope = { active: boolean; hooks: SameViewTestingHooks | null; modeAEvals: number };
const scopes = new AsyncLocalStorage<TestingScope>();

export function withTestingHooks<T>(value: SameViewTestingHooks, run: () => Promise<T>): Promise<T>;
export function withTestingHooks<T>(value: SameViewTestingHooks, run: () => T): T;
export function withTestingHooks(value: SameViewTestingHooks, run: () => unknown): unknown {
  if (scopes.getStore()?.active) throw new Error("SameView testing hooks cannot be nested.");
  const scope = { active: true, hooks: parseContract(testingHooks, value), modeAEvals: 0 };
  return scopes.run(scope, () => {
    try {
      const result = run();
      if (result instanceof Promise) return result.finally(() => { scope.active = false; });
      scope.active = false;
      return result;
    } catch (error) {
      scope.active = false;
      throw error;
    }
  });
}

export const getTestingHooks = (): SameViewTestingHooks | undefined => {
  const scope = scopes.getStore();
  return scope?.active ? scope.hooks ?? undefined : undefined;
};

export function resetTestingHooks(): void {
  const scope = scopes.getStore();
  if (!scope?.active) return;
  scope.hooks = null;
  scope.modeAEvals = 0;
}

export function takeModeAEvalDelay() {
  const scope = scopes.getStore();
  const delay = getTestingHooks()?.modeAEvalDelayOnce;
  if (scope && delay && ++scope.modeAEvals === delay.callIndex) return delay;
}

export function takeTeardownFault(name: "faultCleanupOnceInTeardown" | "faultRetirementOnceInTeardown"): boolean {
  const hooks = getTestingHooks();
  if (!hooks?.[name]) return false;
  delete hooks[name];
  return true;
}
