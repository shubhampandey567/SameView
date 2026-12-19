import { constants, type BigIntStats } from "node:fs";
import { open, statfs } from "node:fs/promises";
import koffi from "koffi";

const darwin = process.platform === "darwin";
const libc = koffi.load(null);
const ioctl = process.platform === "linux" ? libc.func("int ioctl(int, unsigned long, void *)") : null;
const pathconf = darwin ? libc.func("long pathconf(str, int)") : null;
const aclFromPath = darwin ? libc.func("void * acl_get_link_np(str, int)") : null;
const aclFromFd = darwin ? libc.func("void * acl_get_fd_np(int, int)") : null;
const free = darwin ? libc.func("int acl_free(void *)") : null;
const entryAt = darwin ? libc.func("int acl_get_entry(void *, int, _Out_ void **)") : null;
const getTag = darwin ? libc.func("int acl_get_tag_type(void *, _Out_ int *)") : null;
const permissions = darwin ? libc.func("int acl_get_permset(void *, _Out_ void **)") : null;
const hasPermission = darwin ? libc.func("int acl_get_perm_np(void *, uint32_t)") : null;
const qualifier = darwin ? libc.func("void * acl_get_qualifier(void *)") : null;
const uidToUuid = darwin ? libc.func("int mbr_uid_to_uuid(uint32_t, void *)") : null;
const euid = process.geteuid!();
const owner = BigInt(euid);
const mutatingPermissions = [2, 4, 5, 6, 8, 10, 12, 13].map(bit => 1 << bit);

function verifyDarwinAcl(subject: string | number) {
  const acl = typeof subject === "string" ? aclFromPath!(subject, 0x100) : aclFromFd!(subject, 0x100);
  const reject = () => { throw new Error("Unverified Darwin ACL"); };
  if (!acl) {
    if (koffi.errno() !== 2) reject(); // ENOENT: no extended ACL on the verified object.
    return;
  }
  try {
    for (let index = 0; ; index++) {
      const entry: (bigint | null)[] = [null], tag = [0], perms: (bigint | null)[] = [null];
      if (entryAt!(acl, index, entry) !== 0) {
        if (koffi.errno() !== 22) reject(); // EINVAL: past the last entry.
        break;
      }
      if (getTag!(entry[0], tag) !== 0) reject();
      if (tag[0] === 2) continue; // ACL_EXTENDED_DENY
      if (tag[0] !== 1 || permissions!(entry[0], perms) !== 0) reject();
      const rights = mutatingPermissions.map(right => hasPermission!(perms[0], right));
      if (rights.some(right => right < 0)) reject();
      if (!rights.includes(1)) continue;
      const principal = qualifier!(entry[0]);
      if (!principal) reject();
      try {
        const uuid = Buffer.from(koffi.decode(principal, "uint8_t", 16) as number[]);
        if (![0, euid].some(uid => {
          const trusted = Buffer.alloc(16);
          return uidToUuid!(uid, trusted) === 0 && trusted.equals(uuid);
        })) reject();
      } finally { free!(principal); }
    }
  } finally { free!(acl); }
}

export function posixMetadata(stat: BigIntStats, path: string, subject: string | number, directory: boolean, privateFile = false) {
  if ((stat.uid !== 0n && stat.uid !== owner) || (stat.mode & 0o022n) !== 0n ||
      (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) ||
      (privateFile && (stat.uid !== owner || (stat.mode & 0o777n) !== 0o600n))) {
    throw new Error("Untrusted POSIX entry");
  }
  if (darwin) verifyDarwinAcl(subject);
  return { path, id: `${stat.dev}:${stat.ino}` };
}

export async function posixNameMode(parent: string): Promise<"exact" | "normalized" | "folded"> {
  if (pathconf) return pathconf(parent, 11) === 1 ? "normalized" : "folded"; // _PC_CASE_SENSITIVE
  if (!ioctl) return "folded";
  try {
    const fd = await open(parent, constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      const flags = Buffer.alloc(8);
      const request = process.arch === "ia32" || process.arch === "arm" ? 0x80046601 : 0x80086601;
      const { type } = await statfs(parent, { bigint: true });
      const known = [0xef53n, 0x58465342n, 0x9123683en, 0x01021994n]; // ext, XFS, Btrfs, tmpfs
      const result = ioctl(fd.fd, request, flags);
      const bits = new Uint32Array(flags.buffer, flags.byteOffset, 1)[0]!;
      if (result === 0 && known.includes(BigInt.asUintN(32, type)) && (bits & 0x40000000) === 0) return "exact";
    } finally { await fd.close(); }
  } catch { /* Unknown directory semantics require conservative alias checks. */ }
  return "folded";
}
