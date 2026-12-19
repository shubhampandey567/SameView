import { constants } from "node:fs";
import { lstat, open, type FileHandle } from "node:fs/promises";
import path from "node:path";

const windows = process.platform === "win32" ? await import("./windowsFiles.js") : null;
const posix = windows ? null : await import("./posixFiles.js");
const unsafeCharacters = /[\x00-\x1f\x7f<>"|?*]/u;
const device = /^(?:CON|CONIN\$|CONOUT\$|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³])(?:\.|$)/iu;
const shortName = /~\d+(?:\.|$)/u;
export const lockSuffix = ".sameview.lock";
export const errno = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;
export const samePath = (a: string, b: string) => windows ? windows.windowsEqual(a, b) : a === b;

export interface Entry { path: string; id: string }
export interface TrustedPath {
  raw: string;
  path: string;
  ancestors: Entry[];
  leaf: Entry | null;
}
export class TargetRejected extends Error {}

function literalPath(raw: string, output: boolean) {
  if (!raw || unsafeCharacters.test(raw)) throw new TargetRejected();
  const input = windows ? raw.replaceAll("/", "\\") : raw;
  const root = path.parse(input).root;
  if (windows && ((root && !/^[A-Za-z]:\\$/u.test(root)) || /:/u.test(input.slice(root.length)))) throw new TargetRejected();
  const segments = input.slice(root.length).split(path.sep);
  if (!segments.at(-1) || segments.at(-1) === ".") throw new TargetRejected();
  const names = segments.map(segment => {
    if (segment === "..") throw new TargetRejected();
    if (!windows || segment === "." || segment === "") return segment;
    const normalized = segment.replace(/[. ]+$/u, "");
    if (!normalized || device.test(normalized.split(".")[0]!.replace(/ +$/u, ""))) throw new TargetRejected();
    return normalized;
  });
  const leaf = names.at(-1)!;
  if (output && /(?:\.sameview\.lock|\.tmp)$/iu.test(leaf)) throw new TargetRejected();
  if (root) return { root, names };
  const cwd = process.cwd();
  const cwdRoot = path.parse(cwd).root;
  if (windows && !/^[A-Za-z]:\\$/u.test(cwdRoot)) throw new TargetRejected();
  return { root: cwdRoot, names: [...cwd.slice(cwdRoot.length).split(path.sep), ...names] };
}

async function metadata(file: string, directory: boolean, privateFile = false): Promise<Entry> {
  return windows ? windows.windowsPath(file, directory, privateFile)
    : posix!.posixMetadata(await lstat(file, { bigint: true }), file, file, directory, privateFile);
}

async function optionalLeaf(file: string): Promise<Entry | null> {
  try { return await metadata(file, false); }
  catch (error) { if (errno(error) === "ENOENT") return null; throw error; }
}

export async function inspectPath(raw: string, output = false): Promise<TrustedPath> {
  const { root, names } = literalPath(raw, output);
  const anchor = await metadata(root, true);
  if (!samePath(root, anchor.path)) throw new TargetRejected();
  const ancestors = [anchor];
  for (const name of names.slice(0, -1)) {
    if (!name || name === ".") continue;
    const parent = ancestors.at(-1)!;
    const child = await metadata(path.join(parent.path, name), true);
    if (!samePath(path.dirname(child.path), parent.path)) throw new TargetRejected();
    ancestors.push(child);
  }
  const parent = ancestors.at(-1)!;
  const requested = path.join(parent.path, names.at(-1)!);
  const leaf = await optionalLeaf(requested);
  if (leaf && !samePath(path.dirname(leaf.path), parent.path)) throw new TargetRejected();
  if (windows && !leaf && shortName.test(path.basename(requested))) throw new TargetRejected();
  // Existing short names and case variants use the name returned by the open handle.
  const target = leaf?.path ?? requested;
  if (output && /(?:\.sameview\.lock|\.tmp)$/iu.test(target)) throw new TargetRejected();
  return { raw, path: target, ancestors, leaf };
}

export async function refreshPath(baseline: TrustedPath) {
  let current: TrustedPath;
  try { current = await inspectPath(baseline.raw); }
  catch (error) {
    if (["EIO", "EMFILE", "ENFILE", "ENOSPC", "EDQUOT", "EROFS"].includes(errno(error) ?? "")) throw error;
    throw new TargetRejected();
  }
  if (!samePath(baseline.path, current.path) || baseline.ancestors.length !== current.ancestors.length ||
      baseline.ancestors.some((entry, index) => entry.id !== current.ancestors[index]?.id) ||
      baseline.leaf?.id !== current.leaf?.id) throw new TargetRejected();
}

export async function generatedLock(target: TrustedPath): Promise<TrustedPath> {
  const file = target.path + lockSuffix;
  // A preexisting lock is left untouched. Only an identity we can verify participates here.
  const leaf = await optionalLeaf(file).catch(() => null);
  return { raw: file, path: leaf?.path ?? file, ancestors: target.ancestors, leaf };
}

export async function aliases(a: TrustedPath, b: TrustedPath, conservative = true) {
  if (a.leaf && a.leaf.id === b.leaf?.id) return true;
  if (a.ancestors.at(-1)!.id !== b.ancestors.at(-1)!.id) return false;
  const left = path.basename(a.path), right = path.basename(b.path);
  if (left === right) return true;
  const unprovable = conservative && (!a.leaf || !b.leaf) && /[^\x00-\x7f]/u.test(left + right);
  if (windows) return windows.windowsEqual(left, right) || unprovable;
  const mode = await posix!.posixNameMode(path.dirname(a.path));
  if (mode === "exact") return false;
  if (mode === "normalized") return left.normalize() === right.normalize();
  return unprovable || left.normalize().toUpperCase() === right.normalize().toUpperCase();
}

export const openConfig = (file: string) => open(file, windows ? "r" : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

export async function verifyConfigHandle(fd: FileHandle, baseline: TrustedPath) {
  const stat = await fd.stat({ bigint: true });
  if (!stat.isFile()) throw new TargetRejected();
  const current = windows ? windows.windowsFd(fd.fd) : posix!.posixMetadata(stat, baseline.path, fd.fd, false);
  if (current.id !== baseline.leaf?.id || !samePath(current.path, baseline.path)) throw new TargetRejected();
}

export async function createPrivateFile(file: string) {
  if (windows) return windows.windowsCreate(file);
  const fd = await open(file, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
  return {
    stat: async () => posix!.posixMetadata(await fd.stat({ bigint: true }), file, fd.fd, false, true),
    close: () => fd.close(),
    write: (contents: string) => fd.writeFile(contents),
    sync: () => fd.sync(),
    readNonce: async (length: number) => {
      const bytes = Buffer.alloc(length + 1);
      const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0);
      return bytes.toString("utf8", 0, bytesRead);
    },
  };
}

export async function verifyPrivatePath(file: string, handle: Awaited<ReturnType<typeof createPrivateFile>>) {
  const opened = await handle.stat();
  const named = await metadata(file, false, true);
  if (opened.id !== named.id || !samePath(opened.path, file) || !samePath(named.path, file)) throw new TargetRejected();
}
