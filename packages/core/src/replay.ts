import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import type { Readable } from "node:stream";
import { z } from "zod";
import { incompleteReasons, toSanitizedOutcomeError } from "./errors.js";
import { raceWithDeadline } from "./deadline.js";
import type { ShareableContract } from "./contract.js";
import type { Snapshot } from "./modeA.js";
import type { createReplayJob } from "./replayJob.js";

const maxFrameBytes = 1024 * 1024;
const frameHeaderBytes = 4;
const resultSchema = z.union([
  z.strictObject({
    href: z.string().max(4096), token: z.string(), docId: z.string(), datasetRevision: z.string().nullable(),
    ids: z.array(z.string()), controls: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string())])),
  }),
  z.strictObject({ reasonCode: z.enum(incompleteReasons), rawSettledUrl: z.string().max(4096).nullable() }),
]);

export function encodeReplayFrame(payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  if (body.length > maxFrameBytes - frameHeaderBytes) throw toSanitizedOutcomeError(undefined);
  const header = Buffer.alloc(frameHeaderBytes);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}

export async function readReplayFrame(stream: Readable): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > maxFrameBytes) throw toSanitizedOutcomeError(undefined);
    chunks.push(bytes);
  }
  const frame = Buffer.concat(chunks, size);
  if (size < frameHeaderBytes || frame.readUInt32BE() !== size - frameHeaderBytes) {
    throw toSanitizedOutcomeError(undefined);
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(frame.subarray(frameHeaderBytes)));
}

export async function runReplayWorker(args: string[], request: Buffer, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  if (signal?.aborted) throw toSanitizedOutcomeError(undefined, "page_closed");
  const deadline = performance.now() + timeoutMs;
  // A demo worker can start its own replay worker. Preserve the containing supervisor's scope.
  const parentRun = process.env.SAMEVIEW_CHILD_RUN_ID;
  const env: NodeJS.ProcessEnv = { ...process.env, SAMEVIEW_CHILD_RUN_ID: parentRun ? parentRun + ":" + randomUUID() : randomUUID() };
  delete env.NODE_OPTIONS;
  let job: ReturnType<typeof createReplayJob> | undefined;
  const child = spawn(process.execPath, [fileURLToPath(new URL("./replaySupervisor.js", import.meta.url)), ...args], {
    env, stdio: ["pipe", "pipe", "pipe", "ipc"], windowsHide: true,
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("exit", resolve);
    child.once("error", reject);
  });
  const { stdin, stdout, stderr } = child;
  if (!stdin || !stdout || !stderr) throw toSanitizedOutcomeError(undefined);
  stderr.resume();
  stdin.on("error", () => {});
  void exited.catch(() => {});
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(toSanitizedOutcomeError(undefined, "page_closed"));
    signal?.addEventListener("abort", onAbort);
  });
  void aborted.catch(() => {});
  try {
    if (process.platform === "win32" && child.pid) {
      const { createReplayJob } = await import("./replayJob.js");
      job = createReplayJob();
      job.assign(child.pid);
    }
    const started = new Promise<void>((resolve, reject) => {
      child.send("start", error => error ? reject(error) : resolve());
    });
    await raceWithDeadline(Promise.race([started, aborted]), deadline);
    stdin.end(request);
    const result = Promise.all([readReplayFrame(stdout), exited]);
    const [value, code] = await raceWithDeadline(Promise.race([result, aborted]), deadline);
    if (code !== 0) throw toSanitizedOutcomeError(undefined);
    if (job) await job.finish(deadline);
    if (signal?.aborted) throw toSanitizedOutcomeError(undefined, "page_closed");
    return value;
  } catch {
    stdin.destroy();
    if (child.connected) child.disconnect();
    if (process.platform === "win32" && !job) child.kill();
    const cleanupDeadline = performance.now() + 3_000;
    try {
      if (job) await job.finish(cleanupDeadline);
      await raceWithDeadline(exited, cleanupDeadline);
    } catch {
      child.kill("SIGKILL");
      stdout.destroy();
      stderr.destroy();
      await raceWithDeadline(exited, performance.now() + 1_000).catch(() => {});
    }
    throw toSanitizedOutcomeError(undefined, signal?.aborted ? "page_closed" : "navigation_failed");
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    job?.close();
  }
}

export async function replay(contract: ShareableContract, url: string, signal: AbortSignal,
  captureSettledUrl: (url: string) => void): Promise<Snapshot> {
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
