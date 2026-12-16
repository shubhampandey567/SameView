import { performance } from "node:perf_hooks";

export class DeadlineExpired extends Error {}

export async function raceWithDeadline<T>(operation: Promise<T>, deadlineMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DeadlineExpired()), Math.max(0, deadlineMs - performance.now()));
      }),
    ]);
    if (!(performance.now() < deadlineMs)) throw new DeadlineExpired();
    return result;
  } catch (error) {
    if (!(performance.now() < deadlineMs) && !isTargetClosedError(error)) throw new DeadlineExpired();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function isTargetClosedError(error: unknown): boolean {
  return error instanceof Error && (error.name === "TargetClosedError" ||
    /Target page, context or browser has been closed|Target closed/i.test(error.message));
}
