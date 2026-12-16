
import type { z } from "zod";
import { invalidContract } from "./errors.js";

function* ownData(value: object) {
  for (const key of Reflect.ownKeys(value)) {
    if (!Object.hasOwn(value, key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value") || descriptor.value === undefined) throw invalidContract();
    yield { key, enumerable: descriptor.enumerable, child: descriptor.value as unknown };
  }
}

export function rejectExplicitUndefinedOwnKeysDeep(value: unknown): void {
  const seen = new WeakSet<object>();
  const pending = [value];
  try {
    while (pending.length) {
      const current = pending.pop();
      if (current === null || typeof current !== "object" || seen.has(current)) continue;
      seen.add(current);
      for (const { child } of ownData(current)) pending.push(child);
    }
  } catch {
    throw invalidContract();
  }
}

function snapshotData(value: unknown, ancestors: WeakSet<object>): unknown {
  if (value === null || typeof value !== "object") return value;
  if (ancestors.has(value)) throw invalidContract();
  ancestors.add(value);

  // Give schemas stable own data, including for record keys and discriminants.
  const entries = [...ownData(value)];
  const prototype: unknown = Object.getPrototypeOf(value);
  let copy: unknown;
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype || entries.length !== value.length + 1) throw invalidContract();
    const array: unknown[] = [];
    for (const { key, enumerable, child } of entries) {
      if (key === "length") continue;
      if (typeof key !== "string" || !enumerable || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length) {
        throw invalidContract();
      }
      array[Number(key)] = snapshotData(child, ancestors);
    }
    copy = array;
  } else {
    if (prototype !== Object.prototype && prototype !== null) throw invalidContract();
    const record: Record<string, unknown> = Object.create(null);
    for (const { key, enumerable, child } of entries) {
      if (typeof key !== "string" || !enumerable) throw invalidContract();
      record[key] = snapshotData(child, ancestors);
    }
    copy = record;
  }
  ancestors.delete(value);
  return copy;
}

// Zod's optional output includes explicit undefined. The own-key check rules it out.
type ExactOptional<T> =
  T extends (...args: never[]) => unknown ? T :
  T extends object ? { [K in keyof T]: ExactOptional<Exclude<T[K], undefined>> } :
  T;

export type ContractOutput<S extends z.ZodType> = ExactOptional<z.output<S>>;

export function parseContract<S extends z.ZodType>(schema: S, value: unknown): ContractOutput<S> {
  try {
    const result = schema.safeParse(snapshotData(value, new WeakSet()));
    if (result.success) return result.data as ContractOutput<S>;
  } catch {
    // A validator or foreign object may throw an unsafe error.
  }
  throw invalidContract();
}
