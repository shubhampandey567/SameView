import { randomUUID } from "node:crypto";
import { rename, unlink } from "node:fs/promises";
import type { CliFailureCode } from "sameview";
import { createPrivateFile, errno, lockSuffix, refreshPath, TargetRejected, verifyPrivatePath, type TrustedPath } from "./pathTrust.js";

export class OutputFault extends Error {
  constructor(readonly code: CliFailureCode, readonly rejected = code === "EXPORT_TARGET_REJECTED") { super(code); }
}

const outputFault = (error: unknown) => error instanceof OutputFault ? error
  : new OutputFault(error instanceof TargetRejected ? "EXPORT_TARGET_REJECTED" : "EXPORT_WRITE_FAILED");

export async function lockOutput(target: TrustedPath) {
  const file = target.path + lockSuffix;
  const nonce = randomUUID();
  let handle: Awaited<ReturnType<typeof createPrivateFile>>;
  try { handle = await createPrivateFile(file); }
  catch (error) { throw new OutputFault(errno(error) === "EEXIST" ? "EXPORT_LOCK_CONFLICT" : "EXPORT_WRITE_FAILED"); }

  async function verify(checkNonce: boolean) {
    await verifyPrivatePath(file, handle);
    if (checkNonce && await handle.readNonce(nonce.length) !== nonce) throw new TargetRejected();
  }

  async function unlock(checkNonce: boolean, prior?: unknown) {
    let unlinkFailed = false;
    try {
      await verify(checkNonce);
      await unlink(file);
    } catch { unlinkFailed = true; }
    try { await handle.close(); }
    catch (error) { prior ??= error; }
    if (unlinkFailed) throw new OutputFault("EXPORT_UNLINK_FAILED", outputFault(prior).rejected);
    if (prior) throw outputFault(prior);
  }

  try {
    await verify(false);
    await handle.write(nonce);
    await handle.sync();
  } catch (error) {
    await unlock(false, error);
  }
  return {
    unlock: (prior?: unknown) => unlock(true, prior),
    async dispose(contents: string | null) {
      if (contents === null) {
        await verify(true);
        await refreshPath(target);
        if (target.leaf) {
          try { await unlink(target.path); }
          catch { throw new OutputFault("EXPORT_UNLINK_FAILED"); }
        }
        return;
      }

      const temporary = `${target.path}.${randomUUID()}.tmp`;
      const temp = await createPrivateFile(temporary);
      let renamed = false;
      let failure: unknown;
      try {
        await verifyPrivatePath(temporary, temp);
        await temp.write(contents);
        await temp.sync();
        await verifyPrivatePath(temporary, temp);
        await verify(true);
        await refreshPath(target);
        await rename(temporary, target.path);
        renamed = true;
      } catch (error) { failure = error; }
      if (!renamed) {
        try {
          await verifyPrivatePath(temporary, temp);
          await unlink(temporary);
        } catch { failure = new OutputFault("EXPORT_UNLINK_FAILED", outputFault(failure).rejected); }
      }
      try { await temp.close(); }
      catch (error) { failure ??= error; }
      if (failure) throw outputFault(failure);
    },
  };
}
