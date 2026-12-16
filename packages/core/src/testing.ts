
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

const hooks = new AsyncLocalStorage<SameViewTestingHooks>();
export const withTestingHooks = <T>(value: SameViewTestingHooks, run: () => T): T =>
  hooks.run(parseContract(testingHooks, value), run);
export const getTestingHooks = (): SameViewTestingHooks | undefined => hooks.getStore();
export const resetTestingHooks = (): void => { /* Each invocation owns its AsyncLocalStorage context. */ };
