import { cp } from "node:fs/promises";

const fixtureFiles = new URL("../../fixtures/oracle-builds/", import.meta.url);
const bundled = new URL("./dist/demo-fixtures/", import.meta.url);
await Promise.all([
  ...["VERSION", "server.mjs", "queue.mjs", "evidence.mjs"].map(file => cp(new URL(file, fixtureFiles), new URL(file, bundled))),
  cp(new URL("../../examples/basic/sameview.config.json", import.meta.url), new URL("sameview.config.json", bundled)),
]);
