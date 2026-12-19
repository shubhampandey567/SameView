import { basename } from "node:path";
import {
  compilePolicyRegex, exportSpec, incompleteReport, matchesDenyPatterns, parseShareableContract,
  renderMarkdownReport, renderSvgReport,
  type CliFailureCode, type FidelityReportV1, type ShareableContract,
} from "sameview";
import { lockOutput, OutputFault } from "./outputFile.js";
import { aliases, errno, generatedLock, inspectPath, openConfig, refreshPath, TargetRejected, verifyConfigHandle, type TrustedPath } from "./pathTrust.js";

type Format = "json" | "markdown" | "svg";
type Flag = "export" | "report";
type Failure = { code: CliFailureCode; target: string };
type ConfigOutcome =
  | { kind: "valid"; configProofMode: "opened_handle"; preRunReasonCode: "invalid_contract"; contract: ShareableContract }
  | { kind: "contract_invalid"; configProofMode: "opened_handle"; preRunReasonCode: "invalid_contract" }
  | { kind: "load_failed"; configProofMode: "opened_handle" | "metadata_unopened"; preRunReasonCode: "config_load_failed" }
  | { kind: "missing_leaf"; configProofMode: "missing_leaf"; preRunReasonCode: "config_load_failed" };

function parseArgs(args: string[]) {
  let format: Format | undefined;
  const paths: Partial<Record<Flag, string>> = {};
  const [config] = args;
  if (!config || config.startsWith("--")) return null;
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json" || arg === "--markdown" || arg === "--svg") {
      if (format) return null;
      format = arg === "--json" ? "json" : arg === "--svg" ? "svg" : "markdown";
      continue;
    }
    const flag = arg === "--out" ? "report" : arg === "--export-spec" ? "export" : null;
    const value = args[++i];
    if (!flag || paths[flag] !== undefined || !value || value.startsWith("--")) return null;
    paths[flag] = value;
  }
  return { config, paths, format: format ?? "json" };
}

async function loadConfig(path: TrustedPath): Promise<ConfigOutcome> {
  const missing = { kind: "missing_leaf", configProofMode: "missing_leaf", preRunReasonCode: "config_load_failed" } as const;
  if (!path.leaf) return missing;
  let fd;
  try { fd = await openConfig(path.path); }
  catch (error) {
    if (errno(error) === "ENOENT") return missing;
    if (["EACCES", "EIO", "EMFILE", "ENFILE"].includes(errno(error) ?? "")) {
      return { kind: "load_failed", configProofMode: "metadata_unopened", preRunReasonCode: "config_load_failed" };
    }
    throw new TargetRejected();
  }

  try {
    await verifyConfigHandle(fd, path);
    await refreshPath(path);
    let input: unknown;
    try { input = JSON.parse(await fd.readFile("utf8")); }
    catch { return { kind: "load_failed", configProofMode: "opened_handle", preRunReasonCode: "config_load_failed" }; }
    try {
      return { kind: "valid", configProofMode: "opened_handle", preRunReasonCode: "invalid_contract", contract: parseShareableContract(input) };
    } catch { return { kind: "contract_invalid", configProofMode: "opened_handle", preRunReasonCode: "invalid_contract" }; }
  } finally { await fd.close(); }
}

async function proveConfig(baseline: TrustedPath, outcome: ConfigOutcome) {
  // A proven disappearance during Stage 2 supersedes the Stage 1 leaf baseline.
  await refreshPath(outcome.configProofMode === "missing_leaf" ? { ...baseline, leaf: null } : baseline);
  if (outcome.configProofMode !== "opened_handle") return;
  const fd = await openConfig(baseline.path);
  try { await verifyConfigHandle(fd, baseline); }
  finally { await fd.close(); }
}

const flags = ["export", "report"] as const;
const details: Record<CliFailureCode, string> = {
  EXPORT_LOCK_CONFLICT: "output lock is already held",
  EXPORT_TARGET_REJECTED: "output path could not be verified",
  EXPORT_WRITE_FAILED: "output write failed",
  EXPORT_UNLINK_FAILED: "failed unlink path may remain on disk",
};

export async function checkCommand(args: string[], run: (contract: ShareableContract) => Promise<FidelityReportV1>) {
  const options = parseArgs(args);
  const targets: Partial<Record<Flag, TrustedPath>> = {};
  const failures: Partial<Record<Flag, Failure>> = {};
  let exportStatus: "none" | "withheld" | "published" = "none";
  let reportStatus: "none" | "written" = "none";
  let policy: ShareableContract["publicSafePolicy"] | undefined;

  function fail(flag: Flag, code: CliFailureCode) {
    const target = basename(targets[flag]?.path ?? "");
    const approved = (code === "EXPORT_WRITE_FAILED" || code === "EXPORT_UNLINK_FAILED") &&
      /^[A-Za-z0-9._-]+$/u.test(target) && policy?.publishableExportBasenames?.includes(target) &&
      !matchesDenyPatterns((policy.denyPatterns ?? []).map(compilePolicyRegex), target);
    failures[flag] = { code, target: approved ? target : `<redacted-${flag}-target>` };
  }

  function json(report: FidelityReportV1, status = reportStatus) {
    return JSON.stringify({ ...report, cliExportStatus: failures.export ? "failed" : exportStatus,
      ...(failures.export && { cliExportError: failures.export }),
      cliReportStatus: failures.report ? "failed" : status,
      ...(failures.report && { cliReportError: failures.report }) });
  }

  function formatted(report: FidelityReportV1, status?: "written") {
    if (options?.format === "markdown") return renderMarkdownReport(report);
    if (options?.format === "svg") return renderSvgReport(report);
    return json(report, status);
  }

  function finish(report: FidelityReportV1) {
    const stderr = flags.flatMap(flag => {
      const failure = failures[flag];
      return failure ? [`${flag.toUpperCase()}_FAILED code=${failure.code} target=${JSON.stringify(failure.target)} detail=${JSON.stringify(details[failure.code])}`] : [];
    });
    return { stdout: options?.paths.report !== undefined ? json(report) : formatted(report), stderr,
      exitCode: stderr.length || report.verdict === "INCOMPLETE" ? 2 : report.verdict === "MISMATCH" ? 1 : 0 };
  }

  // Stage 1: inspect each argument independently, then detect collisions across arguments and locks.
  if (!options) return finish(incompleteReport("invalid_contract"));
  const config = await inspectPath(options.config).catch(() => null);
  const entries: { flag: Flag | "config"; path: TrustedPath }[] = [];
  if (config) entries.push({ flag: "config", path: config });
  for (const flag of flags) {
    const raw = options.paths[flag];
    if (raw === undefined) continue;
    try {
      const path = await inspectPath(raw, true);
      targets[flag] = path;
      entries.push({ flag, path }, { flag, path: await generatedLock(path) });
    } catch { fail(flag, "EXPORT_TARGET_REJECTED"); }
  }
  for (const [index, left] of entries.entries()) {
    for (const right of entries.slice(index + 1)) {
      if (!await aliases(left.path, right.path, left.flag !== right.flag).catch(() => true)) continue;
      if (left.flag !== "config") fail(left.flag, "EXPORT_TARGET_REJECTED");
      if (right.flag !== "config") fail(right.flag, "EXPORT_TARGET_REJECTED");
    }
  }
  if (!config || failures.export || failures.report) return finish(incompleteReport("invalid_contract"));

  // Stage 2: establish which config identity can be proven under a lock.
  const outcome = await loadConfig(config).catch(() => null);
  if (!outcome) return finish(incompleteReport("invalid_contract"));
  if (outcome.kind === "valid") policy = outcome.contract.publicSafePolicy;

  // Stage 3: own the export lock before revalidating or disposing of a stale export.
  let exportLock: Awaited<ReturnType<typeof lockOutput>> | undefined;
  if (targets.export) {
    try {
      exportLock = await lockOutput(targets.export);
      let validationFault: unknown;
      try {
        try { await proveConfig(config, outcome); }
        catch (error) {
          if (["EIO", "EMFILE", "ENFILE", "ENOSPC", "EDQUOT", "EROFS"].includes(errno(error) ?? "")) throw error;
          throw new TargetRejected();
        }
        await refreshPath(targets.export);
        if (outcome.kind !== "valid") await exportLock.dispose(null);
      } catch (error) { validationFault = error; }
      if (validationFault || outcome.kind !== "valid") {
        await exportLock.unlock(validationFault);
        exportStatus = "withheld";
      }
    } catch (error) {
      const fault = error instanceof OutputFault ? error : new OutputFault("EXPORT_WRITE_FAILED");
      fail("export", fault.code);
      return finish(incompleteReport(fault.rejected ? "invalid_contract" : outcome.preRunReasonCode));
    }
  }
  if (outcome.kind !== "valid") return finish(incompleteReport(outcome.preRunReasonCode));

  // Stage 4: run the browser check once. Subsequent I/O faults preserve its verdict.
  const report = await run(outcome.contract).catch(() => incompleteReport("navigation_failed"));

  // Stage 5: publish or remove the stale export, then release the verified lock.
  if (exportLock) {
    let fault: unknown;
    try {
      const source = exportSpec(report);
      if (report.exportAvailable && source === null) throw new OutputFault("EXPORT_WRITE_FAILED");
      await exportLock.dispose(source);
    }
    catch (error) { fault = error; }
    try {
      await exportLock.unlock(fault);
      exportStatus = report.exportAvailable ? "published" : "withheld";
    } catch (error) { fail("export", error instanceof OutputFault ? error.code : "EXPORT_WRITE_FAILED"); }
  }

  // Stage 6: publish the requested report independently of Stage 5.
  if (targets.report) {
    try {
      const lock = await lockOutput(targets.report);
      let fault: unknown;
      try {
        await refreshPath(targets.report);
        await lock.dispose(formatted(report, "written"));
      } catch (error) { fault = error; }
      await lock.unlock(fault);
      reportStatus = "written";
    } catch (error) { fail("report", error instanceof OutputFault ? error.code : "EXPORT_WRITE_FAILED"); }
  }
  return finish(report);
}
