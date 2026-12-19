import { execFile } from "node:child_process";
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { fixtureConfig } from "../fixtures/configs/oracle-cases.mjs";
import { startFixtureServer } from "../fixtures/oracle-builds/server.mjs";
import { parseCliCheckOutputV1 } from "sameview";

const run = promisify(execFile);
async function runCheck(args: string[], preload?: string) {
  const result = await run(process.execPath, [...(preload ? ["--import", preload] : []), "packages/cli/dist/index.js", "check", ...args], { timeout: 20_000 })
    .then(value => ({ ...value, code: 0 }), error => error as { stdout: string; stderr: string; code: number });
  return { ...result, output: parseCliCheckOutputV1(JSON.parse(result.stdout)) };
}
const check = (...args: string[]) => runCheck(args);

test("rejects conflicting output formats before touching either output", async () => {
  const result = await check("config.json", "--svg", "--markdown", "--export-spec", "out.ts", "--out", "out.md");
  expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliExportStatus: "none", cliReportStatus: "none" });
  expect(result.stderr).toBe("");
  expect(result.code).toBe(2);
});

describe.skipIf(process.platform === "win32" && !process.env.SAMEVIEW_TRUSTED_TEST_ROOT)("CLI on a trusted filesystem", () => {
  let dir: string;
  const file = (name: string) => join(dir, name);
  beforeEach(async () => { dir = await mkdtemp(join(process.env.SAMEVIEW_TRUSTED_TEST_ROOT ?? process.cwd(), "cli-output-")); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  async function inject(code: string, ...args: string[]) {
    const script = `import fs from 'node:fs/promises';
      import { syncBuiltinESMExports } from 'node:module';
      import { basename } from 'node:path';
      const open = fs.open, unlink = fs.unlink, rename = fs.rename;
      const fail = code => { throw Object.assign(new Error('private-fs-fault'), { code }); };
      ${code}
      syncBuiltinESMExports();`;
    return runCheck(args, "data:text/javascript;base64," + Buffer.from(script).toString("base64"));
  }

  test("withholds a stale export after a missing config and never acquires the report lock", async () => {
    await writeFile(file("stale.ts"), "stale");
    await writeFile(file("report.md"), "untouched");
    const result = await check(file("missing.json"), "--export-spec", file("stale.ts"), "--out", file("report.md"));
    expect(result.output).toMatchObject({ reasonCode: "config_load_failed", cliExportStatus: "withheld", cliReportStatus: "none" });
    expect(result.stderr).toBe("");
    expect(await readdir(dir)).toEqual(["report.md"]);
    expect(await readFile(file("report.md"), "utf8")).toBe("untouched");
  });

  test("redacts a conflicting export lock while preserving a malformed config's load reason", async () => {
    await writeFile(file("config.json"), "{");
    await writeFile(file("private.ts.sameview.lock"), "other writer");
    await writeFile(file("private.ts"), "old export");
    const result = await check(file("config.json"), "--export-spec", file("private.ts"), "--out", file("report.json"));
    expect(result.output).toMatchObject({ reasonCode: "config_load_failed", cliReportStatus: "none", cliExportStatus: "failed",
      cliExportError: { code: "EXPORT_LOCK_CONFLICT", target: "<redacted-export-target>" } });
    expect(result.stderr.trim().split(/\r?\n/u)).toEqual([expect.stringMatching(/^EXPORT_FAILED code=EXPORT_LOCK_CONFLICT target="<redacted-export-target>" /u)]);
    expect(await readFile(file("private.ts"), "utf8")).toBe("old export");
    expect(await readFile(file("private.ts.sameview.lock"), "utf8")).toBe("other writer");
  });

  test("rejects both outputs when they alias and emits ordered redacted lines", async () => {
    const result = await check(file("config.json"), "--export-spec", file("private.ts"), "--out", file("private.ts"));
    expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliReportStatus: "failed", cliExportStatus: "failed" });
    expect(result.stderr.trim().split(/\r?\n/u)).toEqual([
      expect.stringMatching(/^EXPORT_FAILED code=EXPORT_TARGET_REJECTED target="<redacted-export-target>" /u),
      expect.stringMatching(/^REPORT_FAILED code=EXPORT_TARGET_REJECTED target="<redacted-report-target>" /u),
    ]);
    expect(await readdir(dir)).toEqual([]);
  });

  test("an isolated report collision with config leaves export status none", async () => {
    const result = await check(file("config.json"), "--export-spec", file("spec.ts"), "--out", file("config.json"));
    expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliReportStatus: "failed", cliExportStatus: "none" });
    expect(result.stderr).toMatch(/^REPORT_FAILED code=EXPORT_TARGET_REJECTED/u);
  });

  test("report-only Markdown writes Markdown and leaves JSON on stdout", async () => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      await writeFile(file("config.json"), JSON.stringify(fixtureConfig("demo-fixed", server.origin)));
      const result = await check(file("config.json"), "--markdown", "--out", file("report.md"));
      expect(result.output).toMatchObject({ verdict: "PASS", cliReportStatus: "written", cliExportStatus: "none" });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
      expect(await readFile(file("report.md"), "utf8")).toMatch(/^# /u);
    } finally { await server.close(); }
  }, 25_000);

  test.skipIf(process.platform === "win32")("rejects raw dot-dot, a sticky ancestor, symlinks, and hard-linked leaves", async () => {
    await mkdir(file("sticky"));
    await chmod(file("sticky"), 0o1777);
    await mkdir(file("sticky/private"), { mode: 0o700 });
    await symlink(dir, file("alias"), "dir");
    await writeFile(file("hard.ts"), "sentinel");
    await link(file("hard.ts"), file("linked.ts"));
    for (const output of [dir + "/alias/../out.ts", file("sticky/private/out.ts"), file("alias/out.ts"), file("linked.ts")]) {
      const result = await check(file("config.json"), "--export-spec", output);
      expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliExportError: { code: "EXPORT_TARGET_REJECTED" } });
    }
    expect(await readFile(file("hard.ts"), "utf8")).toBe("sentinel");
  });

  test.skipIf(process.platform !== "linux").each([0o1777, 0o41777])("rejects sticky mode %i above an owner-only child", async mode => {
    await mkdir(file("sticky"));
    await chmod(file("sticky"), mode);
    await mkdir(file("sticky/private"), { mode: 0o700 });
    const result = await check(file("sticky/private/config.json"), "--out", file("clean.md"));
    expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliReportStatus: "none", cliExportStatus: "none" });
    expect(result.stderr).toBe("");
  });

  test.skipIf(process.platform !== "linux").each(["chmod", "fifo"])("rejects a config %s shift before reading", async mutation => {
    await writeFile(file("config.json"), "{}");
    await writeFile(file("stale.ts"), "untouched");
    const result = await inject(`
      const { execFileSync } = await import('node:child_process');
      fs.open = async (path, ...flags) => {
        if (basename(path) === 'config.json') {
          ${mutation === "chmod" ? "await fs.chmod(path, 0o664);" : "await unlink(path); execFileSync('mkfifo', [path]);"}
        }
        return open(path, ...flags);
      };`, file("config.json"), "--export-spec", file("stale.ts"), "--out", file("report.md"));
    expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliReportStatus: "none", cliExportStatus: "none" });
    expect(await readFile(file("stale.ts"), "utf8")).toBe("untouched");
  });

  test.skipIf(process.platform !== "linux" || process.geteuid?.() === 0)("distinguishes static group-write trust rejection and a native config open denial", async () => {
    await writeFile(file("config.json"), "{}");
    await writeFile(file("stale.ts"), "stale");
    const args = [file("config.json"), "--export-spec", file("stale.ts"), "--out", file("report.md")];
    await chmod(file("config.json"), 0o664);
    const trust = await check(...args);
    expect(trust.output).toMatchObject({ reasonCode: "invalid_contract", cliExportStatus: "none", cliReportStatus: "none" });
    await chmod(file("config.json"), 0);
    const load = await check(...args);
    expect(load.output).toMatchObject({ reasonCode: "config_load_failed", cliExportStatus: "withheld", cliReportStatus: "none" });
    expect(await readdir(dir)).toEqual(["config.json"]);
  });

  test.skipIf(process.platform !== "linux").each(["EACCES", "EIO", "EMFILE", "ENFILE"])("preserves config_load_failed for %s on config open and read", async code => {
    await writeFile(file("config.json"), "{}");
    await writeFile(file("stale.ts.sameview.lock"), "other writer");
    const args = [file("config.json"), "--export-spec", file("stale.ts"), "--out", file("report.md")];
    const openFailure = await inject(`fs.open = async (path, ...args) => {
      if (basename(path) === 'config.json') fail('${code}');
      return open(path, ...args);
    };`, ...args);
    const readFailure = await inject(`fs.open = async (path, ...args) => {
      if (basename(path) === 'stale.ts.sameview.lock') fail('EDQUOT');
      const fd = await open(path, ...args);
      if (basename(path) === 'config.json') fd.readFile = () => fail('${code}');
      return fd;
    };`, ...args);
    expect(openFailure.output).toMatchObject({ reasonCode: "config_load_failed", cliReportStatus: "none",
      cliExportError: { code: "EXPORT_LOCK_CONFLICT", target: "<redacted-export-target>" } });
    expect(readFailure.output).toMatchObject({ reasonCode: "config_load_failed", cliReportStatus: "none",
      cliExportError: { code: "EXPORT_WRITE_FAILED", target: "<redacted-export-target>" } });
    expect(openFailure.stderr + readFailure.stderr).not.toContain("private-fs-fault");
  });

  test.skipIf(process.platform !== "linux")("rechecks unopened config identity before stale export disposition", async () => {
    await writeFile(file("config.json"), "{}");
    await writeFile(file("stale.ts"), "untouched");
    const result = await inject(`fs.open = async (path, ...args) => {
      if (basename(path) === 'config.json') fail('EACCES');
      if (basename(path) === 'stale.ts.sameview.lock') {
        await rename(${JSON.stringify(file("config.json"))}, ${JSON.stringify(file("previous.json"))});
        await fs.writeFile(${JSON.stringify(file("config.json"))}, '{}');
      }
      return open(path, ...args);
    };`, file("config.json"), "--export-spec", file("stale.ts"));
    expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliExportError: { code: "EXPORT_TARGET_REJECTED" } });
    expect(await readFile(file("stale.ts"), "utf8")).toBe("untouched");
    expect(await readdir(dir)).not.toContain("stale.ts.sameview.lock");
  });

  test.skipIf(process.platform !== "linux")("reports one unlink fault when both disposition and unlock fail", async () => {
    await writeFile(file("stale.ts"), "untouched");
    const result = await inject(`fs.unlink = async path => {
      if (basename(path).startsWith('stale.ts')) fail('EACCES');
      return unlink(path);
    };`, file("missing.json"), "--export-spec", file("stale.ts"));
    expect(result.output).toMatchObject({ reasonCode: "config_load_failed", cliExportStatus: "failed",
      cliExportError: { code: "EXPORT_UNLINK_FAILED", target: "<redacted-export-target>" } });
    expect(result.stderr.trim()).toBe('EXPORT_FAILED code=EXPORT_UNLINK_FAILED target="<redacted-export-target>" detail="failed unlink path may remain on disk"');
    expect(await readdir(dir)).toEqual(["stale.ts", "stale.ts.sameview.lock"]);
  });

  test.skipIf(process.platform !== "linux")("will not unlink a replacement lock or one whose nonce was changed", async () => {
    for (const replace of [false, true]) {
      const target = file(`stale-${replace}.ts`);
      await writeFile(target, "stale");
      const result = await inject(`fs.unlink = async path => {
        if (path === ${JSON.stringify(target)}) {
          if (${replace}) await rename(path + '.sameview.lock', path + '.moved');
          await fs.writeFile(path + '.sameview.lock', 'foreign lock');
        }
        return unlink(path);
      };`, file("missing.json"), "--export-spec", target);
      expect(result.output).toMatchObject({ reasonCode: "config_load_failed", cliExportError: { code: "EXPORT_UNLINK_FAILED" } });
      expect(await readFile(target + ".sameview.lock", "utf8")).toBe("foreign lock");
    }
  });

  test.skipIf(process.platform === "win32")("uses native parent name semantics for absent output and generated lock aliases", async () => {
    const { posixNameMode } = await import("../packages/cli/src/posixFiles.js");
    const mode = await posixNameMode(dir);
    if (process.env.SAMEVIEW_TEST_NAME_MODE) expect(mode).toBe(process.env.SAMEVIEW_TEST_NAME_MODE);
    const result = await check(file("missing.json"), "--export-spec", file("Export.ts"), "--out", file("export.ts"));
    if (mode === "folded") {
      expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliExportStatus: "failed", cliReportStatus: "failed" });
      const unicode = await check(file("missing.json"), "--export-spec", file("réport.ts"), "--out", file("report.md"));
      expect(unicode.output).toMatchObject({ cliExportStatus: "failed", cliReportStatus: "failed" });
    } else {
      expect(result.output).toMatchObject({ reasonCode: "config_load_failed", cliExportStatus: "withheld", cliReportStatus: "none" });
    }
    const lock = await check(file("result.ts.sameview.lock"), "--export-spec", file("result.ts"));
    expect(lock.output).toMatchObject({ cliExportError: { code: "EXPORT_TARGET_REJECTED" } });
  });

  test.skipIf(process.platform !== "darwin")("rejects APFS normalization aliases and a Darwin add_file grant", async () => {
    const aliases = await check(file("missing.json"), "--export-spec", file("café.ts"), "--out", file("cafe\u0301.ts"));
    expect(aliases.output).toMatchObject({ cliExportStatus: "failed", cliReportStatus: "failed" });
    await mkdir(file("extended"));
    await run("chmod", ["+a", "everyone allow add_file", file("extended")]);
    const acl = await check(file("missing.json"), "--export-spec", file("extended/stale.ts"));
    expect(acl.output).toMatchObject({ cliExportError: { code: "EXPORT_TARGET_REJECTED" } });
  });

  test.skipIf(process.platform !== "linux")("preserves completed verdict and strictly redacts a Stage 5 target shift", async () => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      const config = fixtureConfig("demo-fixed", server.origin);
      config.publicSafePolicy.publishableExportBasenames = ["export.ts"];
      await writeFile(file("config.json"), JSON.stringify(config));
      const result = await inject(`fs.open = async (path, ...args) => {
        if (basename(path).startsWith('export.ts.') && path.endsWith('.tmp')) await fs.writeFile(${JSON.stringify(file("export.ts"))}, 'foreign');
        return open(path, ...args);
      };`, file("config.json"), "--export-spec", file("export.ts"), "--out", file("report.md"));
      expect(result.output).toMatchObject({ verdict: "PASS", cliExportStatus: "failed", cliReportStatus: "written",
        cliExportError: { code: "EXPORT_TARGET_REJECTED", target: "<redacted-export-target>" } });
      expect(result.code).toBe(2);
      expect(result.stderr).not.toContain("export.ts");
      expect(await readFile(file("export.ts"), "utf8")).toBe("foreign");
      expect(await readdir(dir)).toEqual(["config.json", "export.ts", "report.md"]);
    } finally { await server.close(); }
  }, 25_000);

  test.skipIf(process.platform !== "linux").each(["EMFILE", "ENFILE", "ENOSPC", "EDQUOT"])("Stage 6 %s preserves a completed PASS and its published export", async code => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      const config = fixtureConfig("demo-fixed", server.origin);
      config.publicSafePolicy.publishableExportBasenames = ["report.md"];
      await writeFile(file("config.json"), JSON.stringify(config));
      const result = await inject(`fs.open = async (path, ...args) => {
        if (basename(path) === 'report.md.sameview.lock') fail('${code}');
        return open(path, ...args);
      };`, file("config.json"), "--export-spec", file("export.ts"), "--out", file("report.md"));
      expect(result.output).toMatchObject({ verdict: "PASS", cliExportStatus: "published", cliReportStatus: "failed",
        cliReportError: { code: "EXPORT_WRITE_FAILED", target: "report.md" } });
      expect(result.stderr).toMatch(/^REPORT_FAILED code=EXPORT_WRITE_FAILED target="report\.md"/u);
      expect(result.code).toBe(2);
      expect(await readdir(dir)).toEqual(["config.json", "export.ts"]);
    } finally { await server.close(); }
  }, 25_000);

  test("a report lock conflict preserves a clean withheld export and redacts an approved basename", async () => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      const config = fixtureConfig("demo-fixed", server.origin);
      config.publicSafePolicy.allowPaths = [];
      config.publicSafePolicy.publishableExportBasenames = ["report.md"];
      await writeFile(file("config.json"), JSON.stringify(config));
      await writeFile(file("export.ts"), "stale");
      await writeFile(file("report.md.sameview.lock"), "foreign lock");
      const result = await check(file("config.json"), "--export-spec", file("export.ts"), "--out", file("report.md"));
      expect(result.output).toMatchObject({ verdict: "PASS", exportAvailable: false, cliExportStatus: "withheld", cliReportStatus: "failed",
        cliReportError: { code: "EXPORT_LOCK_CONFLICT", target: "<redacted-report-target>" } });
      expect(result.stderr).not.toContain("report.md");
      expect(result.code).toBe(2);
      expect(await readdir(dir)).toEqual(["config.json", "report.md.sameview.lock"]);
    } finally { await server.close(); }
  }, 25_000);

  test.skipIf(process.platform !== "linux")("aggregates simultaneous write and unlink faults in export and report order", async () => {
    const server = await startFixtureServer({ port: 0, build: "fixed" });
    try {
      const config = fixtureConfig("demo-fixed", server.origin);
      config.publicSafePolicy.publishableExportBasenames = ["export.ts", "report.md"];
      config.publicSafePolicy.denyPatterns = ["report\\.md"];
      await writeFile(file("config.json"), JSON.stringify(config));
      const result = await inject(`
        fs.rename = async (from, to) => {
          if (basename(to) === 'export.ts') fail('ENOSPC');
          return rename(from, to);
        };
        fs.unlink = async path => {
          if (path.endsWith('.sameview.lock') || (basename(path).startsWith('export.ts.') && path.endsWith('.tmp'))) fail('EACCES');
          return unlink(path);
        };`, file("config.json"), "--export-spec", file("export.ts"), "--out", file("report.md"));
      expect(result.output).toMatchObject({ verdict: "PASS", cliExportStatus: "failed", cliReportStatus: "failed",
        cliExportError: { code: "EXPORT_UNLINK_FAILED", target: "export.ts" },
        cliReportError: { code: "EXPORT_UNLINK_FAILED", target: "<redacted-report-target>" } });
      expect(result.stderr.trim().split(/\r?\n/u)).toEqual([
        'EXPORT_FAILED code=EXPORT_UNLINK_FAILED target="export.ts" detail="failed unlink path may remain on disk"',
        'REPORT_FAILED code=EXPORT_UNLINK_FAILED target="<redacted-report-target>" detail="failed unlink path may remain on disk"',
      ]);
      expect(result.code).toBe(2);
    } finally { await server.close(); }
  }, 25_000);
});

test.skipIf(process.platform !== "win32")("rejects Win32 reserved paths and writable system and secondary volume roots", async () => {
  await Promise.all(["out.spec.ts/", "CONIN$", "CONOUT$.txt", "out.sameview.lock. ", "out.spec.ts:stream", "COM¹.txt", "C:out.ts", "C:\\out.ts", "F:\\out.ts"].map(async target => {
    const result = await check("config.json", "--export-spec", target);
    expect(result.output).toMatchObject({ reasonCode: "invalid_contract", cliExportError: {
      code: "EXPORT_TARGET_REJECTED", target: "<redacted-export-target>",
    } });
  }));
}, 20_000);

test.skipIf(process.platform !== "win32")("native NTFS creation yields an owner-only DACL and matching live handle", async () => {
  const { windowsCreate, windowsFd, windowsPath } = await import("../packages/cli/src/windowsFiles.js");
  const { open } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "cli-native-"));
  const file = join(dir, "private.sameview.lock");
  try {
    const handle = windowsCreate(file);
    try {
      handle.write("nonce");
      handle.sync();
      expect(handle.readNonce(5)).toBe("nonce");
      expect(windowsPath(file, false, true)).toEqual(handle.stat());
      const fd = await open(file, "r");
      try {
        expect(windowsFd(fd.fd)).toEqual(handle.stat());
        expect(await fd.readFile("utf8")).toBe("nonce");
      } finally { await fd.close(); }
      const alias = join(dir, "hard-link");
      await link(file, alias);
      expect(() => handle.stat()).toThrow();
      expect(() => windowsPath(alias, false, true)).toThrow();
      await unlink(alias);
      const renamed = join(dir, "published");
      await rename(file, renamed);
      expect(windowsPath(renamed, false, true)).toEqual(handle.stat());
      await unlink(renamed);
    } finally { handle.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test.skipIf(process.platform !== "win32")("Win32 distinguishes inherited-only grants from effective write and ACL-control grants", async () => {
  const { windowsPath } = await import("../packages/cli/src/windowsFiles.js");
  const dir = await mkdtemp(join(tmpdir(), "cli-native-dacl-"));
  try {
    const { stdout } = await run("whoami", ["/user", "/fo", "csv", "/nh"]);
    const sid = stdout.match(/S-1-[\d-]+/u)?.[0];
    expect(sid).toBeDefined();
    await run("icacls", [dir, "/grant:r", `*${sid}:(OI)(CI)(F)`]);
    await run("icacls", [dir, "/inheritance:r"]);
    await run("icacls", [dir, "/grant:r", "*S-1-5-11:(OI)(CI)(IO)(M)"]);
    expect(windowsPath(dir, true).path.toLowerCase()).toBe(dir.toLowerCase());
    for (const permission of ["DC", "WDAC", "WO"]) {
      await run("icacls", [dir, "/grant:r", `*S-1-5-11:(${permission})`]);
      expect(() => windowsPath(dir, true)).toThrow();
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 15_000);
