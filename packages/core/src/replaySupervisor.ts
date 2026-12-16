import { execFile, spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import koffi from "koffi";

const linux = process.platform === "linux";
const windows = process.platform === "win32";
const runId = process.env.SAMEVIEW_CHILD_RUN_ID?.split(":").at(-1);
const markerPrefix = "SAMEVIEW_CHILD_RUN_ID=";
const ownsProcess = (entry: string) => Boolean(runId && entry.startsWith(markerPrefix) &&
  entry.slice(markerPrefix.length).split(":").includes(runId));
const readChildren = async () => (await readFile(`/proc/self/task/${process.pid}/children`, "utf8"))
  .trim().split(/\s+/).filter(Boolean).map(Number);

async function markedPids(): Promise<number[]> {
  if (linux) {
    const entries = (await readdir("/proc")).filter(name => /^\d+$/.test(name));
    const matches = await Promise.all(entries.map(async entry => {
      if (Number(entry) === process.pid) return 0;
      const env = await readFile(`/proc/${entry}/environ`, "utf8").catch(() => "");
      return env.split("\0").some(ownsProcess) ? Number(entry) : 0;
    }));
    return matches.filter(Boolean);
  }
  const { stdout } = await promisify(execFile)("/bin/ps", ["axeww", "-o", "pid=,command="], {
    timeout: 1_000, maxBuffer: 16 * 1024 * 1024,
  });
  return stdout.split("\n").flatMap(line => {
    const pid = Number(line.trim().split(/\s+/, 1)[0]);
    return pid && pid !== process.pid && line.split(/\s+/).some(ownsProcess) ? [pid] : [];
  });
}

function kill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

async function runWorker(): Promise<number> {
  if (!runId) throw new Error("Missing replay run ID");
  const libc = linux ? koffi.load(null) : null;
  const waitpid = libc?.func("int waitpid(int pid, void *status, int options)");
  if (libc) {
    const prctl = libc.func("int prctl(int option, ulong arg2, ulong arg3, ulong arg4, ulong arg5)");
    const setChildSubreaper = 36;
    if (prctl(setChildSubreaper, 1, 0, 0, 0) !== 0) throw new Error("Cannot contain replay descendants");
  }

  const child = spawn(process.execPath, process.argv.slice(2), {
    detached: !windows, windowsHide: true, stdio: ["inherit", "inherit", "inherit"],
  });
  const abort = () => {
    if (!windows && child.pid && child.exitCode === null && child.signalCode === null) kill(-child.pid);
  };
  process.once("disconnect", abort);
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", code => resolve(code ?? 1));
    });
  } finally {
    process.removeListener("disconnect", abort);
    if (!windows) {
      if (child.pid) kill(-child.pid);
      const noHang = 1;
      while (true) {
        const adopted = linux ? await readChildren() : [];
        const remaining = new Set([...adopted, ...await markedPids()]);
        if (!remaining.size) break;
        for (const pid of remaining) kill(pid);
        for (const pid of adopted) waitpid!(pid, null, noHang);
        await sleep(10);
      }
    }
  }
}

process.once("message", async message => {
  try {
    process.exitCode = message === "start" ? await runWorker() : 1;
  } catch {
    process.exitCode = 1;
  } finally {
    if (process.connected) process.disconnect();
  }
});
