import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { Readable } from "node:stream";
import { toSanitizedOutcomeError } from "./errors.js";
import { raceWithDeadline } from "./deadline.js";
import type { createReplayJob } from "./replayJob.js";

const maxFrameBytes = 1024 * 1024;
const frameHeaderBytes = 4;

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

export async function runFramedProcess(args: string[], request: Buffer, timeoutMs: number, signal?: AbortSignal, piped = false): Promise<unknown> {
  if (signal?.aborted) throw toSanitizedOutcomeError(undefined, "page_closed");
  const deadline = performance.now() + timeoutMs;
  // A demo worker can start its own replay worker. Preserve the containing supervisor's scope.
  const parentRun = process.env.SAMEVIEW_CHILD_RUN_ID;
  const env: NodeJS.ProcessEnv = { ...process.env, SAMEVIEW_CHILD_RUN_ID: parentRun ? parentRun + ":" + randomUUID() : randomUUID() };
  delete env.NODE_OPTIONS;
  let job: ReturnType<typeof createReplayJob> | undefined;
  const child = spawn(process.execPath, args, {
    env, stdio: piped ? ["pipe", "pipe", "pipe"] : ["pipe", "pipe", "pipe", "ipc"], windowsHide: true,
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
    if (!piped) {
      const started = new Promise<void>((resolve, reject) => {
        child.send("start", error => error ? reject(error) : resolve());
      });
      await raceWithDeadline(Promise.race([started, aborted]), deadline);
    }
    stdin.end(request);
    const confirmed = exited.then(async code => {
      if (job) await job.finish(deadline);
      if (code !== 0) throw toSanitizedOutcomeError(undefined);
    });
    const result = Promise.all([readReplayFrame(stdout), confirmed]);
    const [value] = await raceWithDeadline(Promise.race([result, aborted]), deadline);
    if (signal?.aborted) throw toSanitizedOutcomeError(undefined, "page_closed");
    return value;
  } catch {
    stdin.destroy();
    if (child.connected) child.disconnect();
    if (piped && process.platform !== "win32") child.kill("SIGTERM");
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
