import { execFileSync } from "node:child_process";
import { generateEvidence } from "./generate-ci-evidence.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
if (!process.env.SAMEVIEW_STAGED_CONSUMER) execFileSync(process.env.npm_execpath ? process.execPath : "npm", process.env.npm_execpath ? [process.env.npm_execpath, "run", "build"] : ["run", "build"], {
  cwd: new URL("../../../", import.meta.url), stdio: "inherit"
});
const manifest = await generateEvidence();
execFileSync(process.execPath, [require.resolve("next/dist/bin/next"), "build", "--webpack"], {
  stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_EXPECTED_COMMIT_SHA: manifest.commitSha,
    NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION: manifest.fixtureVersion }
});
