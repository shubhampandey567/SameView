import { encodeReplayFrame, runFramedProcess } from "./framedProcess.js";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { incompleteReasons, toSanitizedOutcomeError } from "./errors.js";
import type { ShareableContract } from "./contract.js";
import type { Snapshot } from "./modeA.js";

const resultSchema = z.union([
  z.strictObject({
    href: z.string().max(4096), token: z.string(), docId: z.string(), datasetRevision: z.string().nullable(),
    ids: z.array(z.string()), controls: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string())])),
    redirectedDuringReplay: z.boolean(),
  }),
  z.strictObject({ reasonCode: z.enum(incompleteReasons), rawSettledUrl: z.string().max(4096).nullable() }),
]);

export { encodeReplayFrame, readReplayFrame } from "./framedProcess.js";

export function runReplayWorker(args: string[], request: Buffer, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  return runFramedProcess([fileURLToPath(new URL("./replaySupervisor.js", import.meta.url)), ...args], request, timeoutMs, signal);
}

export async function replay(contract: ShareableContract, url: string, signal: AbortSignal,
  captureSettledUrl: (url: string) => void): Promise<Snapshot & { redirectedDuringReplay: boolean }> {
  const value = await runReplayWorker(
    [fileURLToPath(new URL("./replayWorker.js", import.meta.url))],
    encodeReplayFrame({ contract, url }),
    (contract.readiness.timeoutMs ?? 5_000) + 10_000,
    signal,
  );
  const result = resultSchema.safeParse(value);
  if (!result.success) throw toSanitizedOutcomeError(undefined);
  if ("reasonCode" in result.data) {
    if (result.data.rawSettledUrl !== null) captureSettledUrl(result.data.rawSettledUrl);
    throw toSanitizedOutcomeError(undefined, result.data.reasonCode);
  }
  captureSettledUrl(result.data.href);
  return result.data;
}
