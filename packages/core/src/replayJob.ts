import { setTimeout as sleep } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import koffi from "koffi";

export function createReplayJob() {
  const kernel = koffi.load("kernel32.dll");
  const create = kernel.func("__stdcall", "CreateJobObjectW", "void *", ["void *", "void *"]);
  const openProcess = kernel.func("__stdcall", "OpenProcess", "void *", ["uint32_t", "int", "uint32_t"]);
  const close = kernel.func("__stdcall", "CloseHandle", "int", ["void *"]);
  const assign = kernel.func("__stdcall", "AssignProcessToJobObject", "int", ["void *", "void *"]);
  const terminate = kernel.func("__stdcall", "TerminateJobObject", "int", ["void *", "uint32_t"]);
  const set = kernel.func("__stdcall", "SetInformationJobObject", "int", ["void *", "int", "void *", "uint32_t"]);
  const query = kernel.func("__stdcall", "QueryInformationJobObject", "int", ["void *", "int", "void *", "uint32_t", "void *"]);
  const basicLimits = koffi.struct({
    perProcessTime: "int64_t", perJobTime: "int64_t", flags: "uint32_t",
    minWorkingSet: "size_t", maxWorkingSet: "size_t", activeProcessLimit: "uint32_t",
    affinity: "uintptr_t", priorityClass: "uint32_t", schedulingClass: "uint32_t",
  });
  const extendedLimits = koffi.struct({
    basicLimits,
    ioCounters: koffi.array("uint64_t", 6),
    processMemory: "size_t", jobMemory: "size_t", peakProcessMemory: "size_t", peakJobMemory: "size_t",
  });
  const extendedLimitInformation = 9;
  const basicAccountingInformation = 1;
  const killOnJobClose = 0x2000;
  const processSetQuotaAndTerminate = 0x0101;
  const handle = create(null, null);
  if (!handle) throw new Error("Cannot create replay job");
  const limits = Buffer.alloc(koffi.sizeof(extendedLimits));
  limits.writeUInt32LE(killOnJobClose, koffi.offsetof(basicLimits, "flags"));
  if (!set(handle, extendedLimitInformation, limits, limits.length)) {
    close(handle);
    throw new Error("Cannot configure replay job");
  }
  return {
    assign(pid: number) {
      const processHandle = openProcess(processSetQuotaAndTerminate, 0, pid);
      if (!processHandle) throw new Error("Cannot open replay process");
      try {
        if (!assign(handle, processHandle)) throw new Error("Cannot assign replay job");
      } finally {
        close(processHandle);
      }
    },
    async finish(deadline: number) {
      const accounting = Buffer.alloc(48);
      const activeProcessesOffset = 40;
      const activeProcesses = () => {
        if (!query(handle, basicAccountingInformation, accounting, accounting.length, null)) {
          throw new Error("Cannot query replay job");
        }
        return accounting.readUInt32LE(activeProcessesOffset);
      };
      if (activeProcesses() && !terminate(handle, 1)) throw new Error("Cannot terminate replay job");
      while (activeProcesses()) {
        if (performance.now() >= deadline) throw new Error("Replay job did not exit");
        await sleep(10);
      }
    },
    close() { close(handle); },
  };
}
