import { superviseWorker } from "./processSupervisor.js";

process.once("message", async message => {
  try {
    process.exitCode = message === "start" ? await superviseWorker(process.argv.slice(2), false) : 1;
  } catch {
    process.exitCode = 1;
  } finally {
    if (process.connected) process.disconnect();
  }
});
