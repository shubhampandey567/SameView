import koffi from "koffi";

const kernel = koffi.load("kernel32.dll");
const security = koffi.load("advapi32.dll");
const win = (signature: string) => kernel.func(signature);
const acl = (signature: string) => security.func(signature);
const create = win("void * __stdcall CreateFileW(str16, uint32_t, uint32_t, void *, uint32_t, uint32_t, void *)");
const close = win("int __stdcall CloseHandle(void *)");
const lastError = win("uint32_t __stdcall GetLastError()");
const free = win("void * __stdcall LocalFree(void *)");
const fileInfo = win("int __stdcall GetFileInformationByHandle(void *, void *)");
const fileInfoEx = win("int __stdcall GetFileInformationByHandleEx(void *, int, void *, uint32_t)");
const finalName = win("uint32_t __stdcall GetFinalPathNameByHandleW(void *, void *, uint32_t, uint32_t)");
const volumeInfo = win("int __stdcall GetVolumeInformationByHandleW(void *, void *, uint32_t, void *, void *, void *, void *, uint32_t)");
const ordinal = win("int __stdcall CompareStringOrdinal(str16, int, str16, int, int)");
const getSecurity = acl("uint32_t __stdcall GetSecurityInfo(void *, int, uint32_t, _Out_ void **, void *, void *, void *, _Out_ void **)");
const getDacl = acl("int __stdcall GetSecurityDescriptorDacl(void *, _Out_ int *, _Out_ void **, _Out_ int *)");
const getAce = acl("int __stdcall GetAce(void *, uint32_t, _Out_ void **)");
const sidToString = acl("int __stdcall ConvertSidToStringSidW(void *, _Out_ void **)");
const isValidSid = acl("int __stdcall IsValidSid(void *)");
const getCurrentProcess = win("void * __stdcall GetCurrentProcess()");
const openToken = acl("int __stdcall OpenProcessToken(void *, uint32_t, _Out_ void **)");
const tokenInfo = acl("int __stdcall GetTokenInformation(void *, int, void *, uint32_t, _Out_ uint32_t *)");
const makeDescriptor = acl("int __stdcall ConvertStringSecurityDescriptorToSecurityDescriptorW(str16, uint32_t, _Out_ void **, void *)");
const writeFile = win("int __stdcall WriteFile(void *, void *, uint32_t, _Out_ uint32_t *, void *)");
const readFile = win("int __stdcall ReadFile(void *, void *, uint32_t, _Out_ uint32_t *, void *)");
const seek = win("int __stdcall SetFilePointerEx(void *, int64_t, void *, uint32_t)");
const flush = win("int __stdcall FlushFileBuffers(void *)");
const getModule = win("void * __stdcall GetModuleHandleW(str16)");
const getProc = win("void * __stdcall GetProcAddress(void *, str)");
const uvHandle = getProc(getModule(null), "uv_get_osfhandle");
const uvHandleSignature = koffi.proto("void * sameview_os_handle(int)");
const attributes = koffi.struct({ length: "uint32_t", descriptor: "void *", inherit: "int" });
const shareAll = 7;
const reparsePoint = 0x400;
const backupSemantics = 0x02000000;
const openReparsePoint = 0x00200000;
const readControl = 0x00020000;
const writeMask = 0x520d0156; // Generic write/all, maximum allowed, delete and file/ACL mutation rights.
type Pointer = bigint;

function requireSuccess(success: unknown): asserts success {
  if (!success) throw new Error("Unverified Win32 metadata");
}

function ioError(code: number) {
  const names: Record<number, string> = { 2: "ENOENT", 3: "ENOENT", 4: "EMFILE", 5: "EACCES", 19: "EROFS",
    32: "EACCES", 39: "ENOSPC", 80: "EEXIST", 112: "ENOSPC", 183: "EEXIST", 1295: "EDQUOT", 1816: "EDQUOT" };
  return Object.assign(new Error("Win32 file operation failed"), { code: names[code] ?? "EIO" });
}

function isInvalidHandle(handle: Pointer | null) {
  return handle === null || handle === (process.arch === "ia32" ? 0xffffffffn : 0xffffffffffffffffn);
}

function sidString(sid: Pointer) {
  const output: (Pointer | null)[] = [null];
  requireSuccess(sid && isValidSid(sid) && sidToString(sid, output));
  try { return koffi.decode(output[0]!, "char16_t", -1) as string; }
  finally { free(output[0]); }
}

let currentSid: string | undefined;
function userSid() {
  if (currentSid) return currentSid;
  const token: (Pointer | null)[] = [null];
  requireSuccess(openToken(getCurrentProcess(), 8, token));
  try {
    const length = [0];
    tokenInfo(token[0], 1, null, 0, length);
    const user = Buffer.alloc(length[0]!);
    requireSuccess(tokenInfo(token[0], 1, user, user.length, length));
    return currentSid = sidString(koffi.decode(user, "void *"));
  } finally { close(token[0]); }
}

function verifySecurity(handle: Pointer, ownerOnly: boolean) {
  const owner: (Pointer | null)[] = [null], descriptor: (Pointer | null)[] = [null], dacl: (Pointer | null)[] = [null];
  requireSuccess(getSecurity(handle, 1, 5, owner, null, null, null, descriptor) === 0 && descriptor[0]);
  try {
    const present = [0];
    requireSuccess(getDacl(descriptor[0], present, dacl, [0]));
    if (!present[0]) throw new Error("Absent DACL");
    if (!dacl[0]) throw new Error("Null DACL");
    const user = userSid();
    const trusted = ownerOnly ? [user] : [user, "S-1-5-32-544", "S-1-5-18"];
    requireSuccess(trusted.includes(sidString(owner[0]!)));
    const count = koffi.decode(dacl[0], 4, "uint16_t") as number;
    for (let i = 0; i < count; i++) {
      const ace: (Pointer | null)[] = [null];
      requireSuccess(getAce(dacl[0], i, ace) && ace[0]);
      const [type, flags] = koffi.decode(ace[0], "uint8_t", 2) as number[];
      if (type === 1 || type === 2) continue; // Standard deny or audit.
      requireSuccess(type === 0);
      if (flags! & 8) continue; // INHERIT_ONLY_ACE
      const mask = koffi.decode(ace[0], 4, "uint32_t") as number;
      if (ownerOnly || (mask & writeMask)) requireSuccess(trusted.includes(sidString(ace[0]! + 8n)));
    }
  } finally { free(descriptor[0]); }
}

export function windowsEqual(a: string, b: string) {
  const comparison = ordinal(a, a.length, b, b.length, 1);
  requireSuccess(comparison);
  return comparison === 2;
}

function inspect(handle: Pointer, directory: boolean, ownerOnly = false) {
  const legacy = Buffer.alloc(52), id = Buffer.alloc(24), standard = Buffer.alloc(24);
  requireSuccess(fileInfo(handle, legacy));
  const flags = legacy.readUInt32LE();
  requireSuccess(!(flags & reparsePoint) && Boolean(flags & 0x10) === directory);
  let identity: string;
  if (fileInfoEx(handle, 18, id, id.length)) { // FileIdInfo
    requireSuccess(fileInfoEx(handle, 1, standard, standard.length)); // FileStandardInfo
    requireSuccess(standard[20] === 0 && (directory || standard.readUInt32LE(16) === 1));
    identity = id.toString("hex");
  } else {
    requireSuccess([1, 50, 87, 120, 124].includes(lastError()));
    requireSuccess(directory || legacy.readUInt32LE(40) === 1);
    identity = `${legacy.readUInt32LE(28)}:${legacy.readUInt32LE(44)}:${legacy.readUInt32LE(48)}`;
  }
  const path = Buffer.alloc(65536);
  const length = finalName(handle, path, path.length / 2, 0);
  requireSuccess(length && length < path.length / 2);
  const final = path.toString("utf16le", 0, length * 2);
  requireSuccess(/^\\\\\?\\[A-Za-z]:\\/u.test(final));
  const fs = Buffer.alloc(64);
  requireSuccess(volumeInfo(handle, null, 0, null, null, null, fs, fs.length / 2));
  requireSuccess(fs.toString("utf16le").split("\0")[0] === "NTFS");
  verifySecurity(handle, ownerOnly);
  return { id: identity, path: final.slice(4) };
}

export function windowsPath(path: string, directory: boolean, ownerOnly = false) {
  const handle = create(path, readControl | 0x80, shareAll, null, 3, backupSemantics | openReparsePoint, null) as Pointer | null;
  if (isInvalidHandle(handle)) throw ioError(lastError());
  try { return inspect(handle!, directory, ownerOnly); }
  finally { close(handle); }
}

export function windowsFd(fd: number) {
  requireSuccess(uvHandle);
  const handle = koffi.call(uvHandle, uvHandleSignature, fd) as Pointer | null;
  requireSuccess(!isInvalidHandle(handle));
  return inspect(handle!, false);
}

export function windowsCreate(path: string) {
  const descriptor: (Pointer | null)[] = [null];
  const user = userSid();
  requireSuccess(makeDescriptor(`O:${user}D:P(A;;FA;;;${user})`, 1, descriptor, null));
  let handle: Pointer | null;
  try {
    const sa = Buffer.alloc(koffi.sizeof(attributes));
    koffi.encode(sa, attributes, { length: sa.length, descriptor: descriptor[0], inherit: 0 });
    handle = create(path, 0xc0000000, shareAll, sa, 1, openReparsePoint | 0x80, null);
    if (isInvalidHandle(handle)) throw ioError(lastError());
  } finally { free(descriptor[0]); }
  return {
    stat: () => inspect(handle!, false, true),
    close: () => { if (!close(handle)) throw ioError(lastError()); },
    write: (contents: string) => {
      const bytes = Buffer.from(contents);
      const written = [0];
      if (!writeFile(handle, bytes, bytes.length, written, null)) throw ioError(lastError());
      if (written[0] !== bytes.length) throw ioError(29);
    },
    sync: () => { if (!flush(handle)) throw ioError(lastError()); },
    readNonce: (length: number) => {
      const bytes = Buffer.alloc(length + 1);
      const read = [0];
      if (!seek(handle, 0n, null, 0) || !readFile(handle, bytes, bytes.length, read, null)) throw ioError(lastError());
      return bytes.toString("utf8", 0, read[0]);
    },
  };
}
