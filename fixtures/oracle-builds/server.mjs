import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { builds, queueHtml } from "./queue.mjs";
import { createEvidence } from "./evidence.mjs";

const version = readFileSync(new URL("./VERSION", import.meta.url), "utf8").trim();
const queueScript = readFileSync(new URL("./queue.mjs", import.meta.url));
const auth = "Basic " + Buffer.from("sender:sameview").toString("base64");
const redirect = (location) => ({ status: 302, headers: { location } });
const html = (body) => ({ type: "text/html; charset=utf-8", body });
const target = (title, contents = "") => html(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${contents}</html>`);
const missing = { status: 404 };

async function listen(server, port) {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function close(server) {
  return new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

function recordedServer(requests, handle) {
  return createServer(async (request, response) => {
    if (!request.url?.startsWith("/")) {
      response.writeHead(400).end();
      return;
    }
    const url = new URL(`http://127.0.0.1${request.url}`);
    const entry = { path: url.pathname, search: url.search, method: request.method,
      authorization: Boolean(request.headers.authorization), cookie: Boolean(request.headers.cookie),
      parentHeader: Boolean(request.headers["x-sameview-parent"]), status: 0 };
    requests.push(entry);
    const result = ["GET", "HEAD"].includes(request.method) ? await handle(url, request) : { status: 405, headers: { allow: "GET, HEAD" } };
    entry.status = result.status ?? 200;
    response.writeHead(entry.status, { "cache-control": "no-store", "content-type": result.type ?? "text/plain; charset=utf-8", ...result.headers });
    response.end(request.method === "HEAD" ? undefined : result.body);
  });
}

export async function startFixtureServer({ port = 4173, build = "fixed", holdHydration = false,
  evidence = "valid", commitSha = process.env.NEXT_PUBLIC_EXPECTED_COMMIT_SHA ?? "0".repeat(40) } = {}) {
  if (!Object.hasOwn(builds, build)) throw new RangeError(`Unknown fixture build: ${build}`);
  if (!/^[a-f0-9]{40}$/.test(commitSha)) throw new RangeError("Expected a lowercase 40-character commit SHA");
  const requests = [];
  const secondRequests = [];
  const second = recordedServer(secondRequests, (url) => ({
    "/steal": target("Second-origin target"),
    "/frame-hop": redirect(`${origin}/frame-finish`),
    "/frame-document": target("Cross-site child", `<a href="${origin}/frame-finish">Return to primary</a>`),
    "/issues": html(queueHtml("fixed", builds.fixed, url, false)),
    "/login": target("Sign in"),
  })[url.pathname] ?? missing);
  let origin;
  let resolveHydration = () => {};
  const hydration = new Promise((resolve) => { resolveHydration = resolve; });
  const secondOrigin = `http://localhost:${await listen(second, 0)}`;
  let serveEvidence;
  const server = recordedServer(requests, async (url, request) => {
    const path = url.pathname;
    if (path.startsWith("/ci-evidence/")) return serveEvidence(path, url.searchParams.get("evidence") ?? evidence);
    const routes = {
      "/VERSION": { body: `${version}\n` },
      "/queue.mjs": { type: "text/javascript; charset=utf-8", body: queueScript },
      "/login": target("Sign in"),
      "/settings": target("Settings"),
      "/start": redirect("/hop1"),
      "/hop1": redirect(`${secondOrigin}/steal`),
      "/frame-start": redirect(`${secondOrigin}/frame-document`),
      "/frame-finish": target("Same-origin child"),
      "/frame-hop": redirect(`${secondOrigin}/frame-hop`),
    };
    if (Object.hasOwn(routes, path)) return routes[path];
    if (path === "/hydrate") {
      if (holdHydration) await hydration;
      else await new Promise((resolve) => setTimeout(resolve, 75));
      return { status: 204 };
    }
    if (!["/", "/issues", "/authors", "/isolation-http-401", "/delayed-target"].includes(path)) return missing;
    if (path === "/isolation-http-401" && request.headers.authorization !== auth) {
      return { ...target("Authentication required", '<main data-testid="queue-root" data-ready="true"><span data-testid="commit-token">7</span></main>'),
        status: 401, headers: { "www-authenticate": 'Basic realm="SameView fixture"' } };
    }
    const variant = url.searchParams.get("mode") ?? (path === "/isolation-http-401" ? "fixed" : build);
    if (!Object.hasOwn(builds, variant)) return missing;
    const scenario = builds[variant];
    const filtered = url.searchParams.get("assignee") === "priya";
    if (filtered && scenario.redirect) {
      return redirect(scenario.redirect);
    }
    if (filtered && scenario.stripPage && url.searchParams.get("page") === "1") {
      url.searchParams.delete("page");
      return redirect(path + url.search);
    }
    if (path === "/delayed-target") await new Promise((resolve) => setTimeout(resolve, 100));
    return html(queueHtml(variant, scenario, url, url.searchParams.has("mode")));
  });
  try {
    origin = `http://127.0.0.1:${await listen(server, port)}`;
    serveEvidence = createEvidence(origin, commitSha, version);
  } catch (error) {
    await Promise.all([close(server), close(second)]);
    throw error;
  }
  return { origin, secondOrigin, version, requests, secondRequests, releaseHydration() { resolveHydration(); },
    close() {
      resolveHydration();
      return Promise.all([close(server), close(second)]);
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    port: { type: "string", default: "4173" }, build: { type: "string", default: "fixed" },
    evidence: { type: "string", default: "valid" },
  } });
  const { origin, secondOrigin, version, close: stop } = await startFixtureServer({ ...values, port: Number(values.port) });
  console.log(JSON.stringify({ origin, secondOrigin, version }));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
