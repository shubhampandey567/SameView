const everyone = ["#102", "#104", "#108", "#111", "#114", "#119", "#122"];
const priya = ["#104", "#108"];
const substitute = ["#104", "#119"];
const tagValues = ["urgent", "billing"];
export const sentinel = "SAMEVIEW_PRIVATE_SENTINEL_v1";
export const xss = "https://evil.test [click](https://evil.test)<img src=x> | _Priya_";

const storage = (area) => ({ storage: area });
const delayed = (hydrate) => ({ hydrate });
const closedReload = { rows: everyone, value: "anyone", reload: "hold" };
const unsettled = { action: "unsettled" };
const authGate = (redirect) => ({ redirect });
export const builds = Object.freeze({
  fixed: {},
  broken: { rows: everyone, value: "anyone" },
  "deceptive-substitute": { rows: substitute },
  "deceptive-unfiltered": { rows: everyone },
  "storage-illusion": storage("localStorage"),
  "storage-local": storage("localStorage"),
  "storage-session": storage("sessionStorage"),
  "order-swap": { rows: [...priya].reverse() },
  "reload-dataset-drift": { ...closedReload, reload: "v2" },
  "reload-page-closed": closedReload,
  "url-benign-page1": { stripPage: true },
  "url-fragment": { fragment: "lab?status=pending" },
  "url-query-return": { returnToLogin: true },
  "tags-fixed": { tags: true },
  "url-repeated-tags": { tags: true, dropTag: true },
  "multi-sibling": { tags: true, sibling: true },
  "ssr-hydration-wrong-row": delayed("wrong"),
  "ssr-hydration-to-login": delayed("login"),
  "delayed-correct": delayed("correct"),
  "delayed-wrong": delayed("wrong"),
  "barrier-never-settled": delayed("hold"),
  "baseline-failed-retry": { hydrate: "baseline" },
  "sender-uncommitted-noop": { action: "noop" },
  "static-spa-timeout": { action: "noop" },
  "noop-committed-wrong": { action: "wrong" },
  "pending-unset": { action: "pending" },
  "blank-revision": { fault: "blank-revision" },
  "unstable-revision": { revision: "churn" },
  "stable-unsettled": { hydrate: "unsettled" },
  "inc-readiness-timeout": unsettled,
  "deadline-late-eval-discard": unsettled,
  "light-vs-shadow": { shadow: true },
  "readiness-zero": { fault: "root-zero" },
  "readiness-two": { fault: "root-two" },
  "inc-access-required": authGate("/login"),
  "inc-wrong-route": authGate("/settings"),
  "hash-login": { fragment: "login" },
  "inc-missing-container": { fault: "container" },
  "inc-missing-control-locator": { fault: "control-zero" },
  "inc-ambiguous-locator": { fault: "control-two" },
  "inc-missing-dataset-locator": { fault: "dataset" },
  "inc-missing-commit-token": { fault: "commit" },
  "inc-invalid-ids-duplicate": { rows: ["#104", "#104"] },
  "inc-invalid-ids-missing-attr": { rows: ["#104", null] },
  "inc-invalid-ids-contradictory-empty": { fault: "empty-marker" },
  "inc-unexpected-empty": { rows: [] },
  "inc-dataset-drift": { dataset: "v2" },
  "inc-action-failed": { fault: "action" },
  "recipient-off-origin": authGate("https://evil.test/issues"),
  "redirect-multihop-blocked": { replayPath: "/start" },
  "extra-control": { extra: true },
  sentinel: { rows: everyone, value: "anyone", sentinel: true },
  xss: { rows: everyone, value: "anyone", extra: true, xss: true },
  "delayed-nav": { navigation: true },
  "subframe-hops": { frame: true },
});

const escape = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const label = (value) => value === "priya" ? "Priya" : "Anyone";
const select = (value) => `<label>Assignee <select data-testid="assignee-select">
  ${["anyone", "priya"].map((option) => `<option value="${option}"${option === value ? " selected" : ""}>${label(option)}</option>`).join("")}
</select></label>`;
const rowsMarkup = (rows) => rows.map((id) => `<li data-testid="issue-row"${id ? ` data-id="${id}"` : ""}>Issue ${id ?? "#108"}</li>`).join("");
const tagsMarkup = (tags) => tags.map((tag) => `<span data-testid="tag-item">${tag}</span>`).join("");
const view = (build, filtered, ssr = false) => {
  if (!filtered) return { value: "anyone", rows: everyone, tags: [] };
  const rows = ssr ? priya : build.rows ?? (build.hydrate === "wrong" ? substitute : priya);
  return { value: build.value ?? "priya", rows, tags: build.dropTag && !ssr ? ["urgent"] : tagValues };
};

export function queueHtml(buildName, build, url, variantQuery) {
  const filtered = url.searchParams.get("assignee") === "priya" || (build.returnToLogin && url.searchParams.get("return") === "/login");
  const clean = url.searchParams.get("recipient") === "clean";
  const hydrate = filtered || build.hydrate === "baseline" || build.hydrate === "unsettled" ? build.hydrate : null;
  const initial = view(build, filtered && !clean, Boolean(hydrate));
  if (build.tags && filtered && !clean) {
    initial.tags = url.searchParams.getAll("tag").filter((tag) => tagValues.includes(tag));
    if (build.dropTag) initial.tags = initial.tags.slice(0, 1);
  }
  const client = JSON.stringify({ buildName, build, filtered, clean, hydrate, variantQuery }).replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>SameView Queue</title>
<style>[data-testid="issue-list"] { min-height: 1px; }</style>
<h1>Public Demo Workspace · Seed v1</h1>
<main data-testid="queue-root" data-ready="${!hydrate && !(filtered && build.reload)}">
  ${build.fault === "action" ? "" : select(initial.value)}
  <button type="button" data-testid="status-chip" data-status="open">Filter to Priya</button>
  <span data-testid="assignee-chip" data-chip-label="${label(initial.value)}">${label(initial.value)}</span>
  <span data-testid="commit-token">7</span><span data-testid="render-rev">r1</span>
  <span data-testid="dataset-rev">${filtered ? build.dataset ?? "v1" : "v1"}</span>
  <ul data-testid="issue-list">${rowsMarkup(initial.rows)}</ul>
  ${build.tags ? `<div data-testid="tags">${tagsMarkup(initial.tags)}</div>` : ""}
  ${build.sibling ? `<div data-testid="other-tags">${tagsMarkup(["internal"])}</div>` : ""}
  ${build.extra ? `<span data-testid="extra-control">${build.xss ? escape(xss) : "Open"}</span>` : ""}
  <label>Archived <input type="checkbox" data-testid="archived"></label>
</main>
${build.shadow ? '<div id="shadow-host"></div>' : ""}
${build.frame ? '<iframe title="Fixture frame" src="/frame-start"></iframe>' : ""}
<script type="module">import { mountQueue } from "/queue.mjs"; mountQueue(${client});</script></html>`;
}

export async function mountQueue({ buildName, build, filtered, clean, hydrate, variantQuery }) {
  const find = (id) => document.querySelector(`[data-testid="${id}"]`);
  const root = document.querySelector("main");
  const control = find("assignee-select");
  const chip = find("assignee-chip");
  const list = find("issue-list");
  const commit = find("commit-token");
  const revision = find("render-rev");
  const dataset = find("dataset-rev");
  const storageKey = `sameview:${buildName}`;
  const store = !clean && build.storage ? window[build.storage] : null;
  const reload = performance.getEntriesByType("navigation")[0]?.type === "reload";
  let seq = 1;

  function render({ value, rows, tags }) {
    if (control) control.value = value;
    if (chip) chip.textContent = chip.dataset.chipLabel = label(value);
    if (list?.isConnected) list.innerHTML = rowsMarkup(rows);
    if (build.tags) find("tags").innerHTML = tagsMarkup(tags);
  }
  function begin() {
    revision.textContent = `pending:r${++seq}`;
    root.dataset.ready = "false";
  }
  function settled() {
    revision.textContent = build.fault === "blank-revision" ? " " : `r${seq}`;
    root.dataset.ready = "true";
  }
  function fault() {
    switch (build.fault) {
      case "container": list.remove(); break;
      case "control-zero": control.remove(); break;
      case "control-two": control.after(control.cloneNode(true)); break;
      case "dataset": dataset.remove(); break;
      case "commit": commit.remove(); break;
      case "root-zero": root.removeAttribute("data-testid"); break;
      case "root-two": root.insertAdjacentHTML("afterend", '<aside data-testid="queue-root" data-ready="true">Extra readiness root</aside>'); break;
      case "blank-revision": revision.textContent = " "; break;
      case "empty-marker": list.insertAdjacentHTML("beforeend", '<li data-testid="empty-marker">No issues</li>'); break;
    }
  }

  if (build.shadow) document.querySelector("#shadow-host").attachShadow({ mode: "open" }).innerHTML = select("priya");
  if (build.sentinel && !clean) localStorage.setItem("sameview-private", sentinel);
  if (store?.getItem(storageKey) === "priya") render(view({}, true));
  if (clean) return;
  if (build.fragment === "login" && location.hash === "#login") {
    root.replaceChildren();
    root.removeAttribute("data-testid");
    return;
  }

  const update = (value) => {
    if (build.action === "noop") { control.value = chip.dataset.chipLabel.toLowerCase(); return; }
    if (build.action === "unsettled") {
      root.dataset.ready = "false";
      return;
    }
    begin();
    if (build.action === "pending") return;
    const isPriya = value === "priya";
    const next = new URL(location.href);
    if (store) store.setItem(storageKey, value);
    else if (isPriya) next.searchParams.set("assignee", value);
    else next.searchParams.delete("assignee");
    if (build.tags) {
      next.searchParams.delete("tag");
      if (isPriya) for (const tag of tagValues) next.searchParams.append("tag", tag);
    }
    if (build.stripPage && isPriya) next.searchParams.set("page", "1");
    if (build.returnToLogin) next.search = isPriya ? "?return=/login" : "";
    if (build.sentinel) next.searchParams.set("private", sentinel);
    if (build.replayPath) { next.pathname = build.replayPath; next.search = ""; }
    if (build.fragment) next.hash = build.fragment;
    if (variantQuery) next.searchParams.set("mode", buildName);
    if (build.navigation) {
      next.pathname = "/delayed-target";
      location.assign(next);
      return;
    }
    if (next.href !== location.href) history.pushState(null, "", next);
    render(view({}, isPriya && build.action !== "wrong"));
    if (!build.fault?.startsWith("root-")) commit.textContent = String(Number(commit.textContent) + 1);
    fault();
    if (build.revision === "churn") {
      root.dataset.ready = "true";
      setInterval(() => { revision.textContent = `pending:r${++seq}`; }, 20);
    } else settled();
  };
  if (control) control.addEventListener("change", () => update(control.value));
  find("status-chip").addEventListener("click", () => update("priya"));

  if (filtered && build.reload) {
    if (reload && build.reload === "hold") {
      root.dataset.reloadPending = "true";
      return;
    }
    if (reload) {
      begin();
      render(view({}, true));
      dataset.textContent = build.reload;
    }
    settled();
  }
  if (hydrate === "hold" || hydrate === "unsettled") return;
  if (hydrate) {
    const response = await fetch("/hydrate");
    if (!response.ok) return;
    if (hydrate === "login") { location.replace("/login"); return; }
    begin();
    render(view(build, filtered));
    settled();
  }
  if (filtered) fault();
}
