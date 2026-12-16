import { AsyncLocalStorage } from "node:async_hooks";

const hooks = new AsyncLocalStorage<unknown>();
export const withTestingHooks = <T>(value: unknown, run: () => T): T => hooks.run(value, run);
export const getTestingHooks = (): unknown => hooks.getStore();
export const resetTestingHooks = (): void => { /* Each invocation owns its AsyncLocalStorage context. */ };
