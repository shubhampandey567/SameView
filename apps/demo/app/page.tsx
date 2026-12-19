"use client";
import { useEffect, useState } from "react";
import type { DemoVariantKey } from "sameview/contract";
import { allIds, senderIds, recipientView, variants, verifyEvidence } from "./evidence";

const titles: Record<string,string> = {"#102":"Update account settings", "#104":"Fix issue filter persistence", "#108":"Restore shared queue state", "#111":"Improve search results", "#114":"Review notification preferences", "#119":"Repair pagination", "#122":"Document permissions"};
export default function Page() {
  const [mode, setMode] = useState<DemoVariantKey>("fixed");
  const [clean, setClean] = useState(false);
  const [view, setView] = useState({value:"anyone", ids:allIds});
  const [ready, setReady] = useState(false);
  const [commit, setCommit] = useState(7);
  const [link, setLink] = useState("");
  const [evidence, setEvidence] = useState<Awaited<ReturnType<typeof verifyEvidence>>>();
  const [error, setError] = useState("");
  const [screenshots, setScreenshots] = useState<Record<string,string>>({});
  useEffect(() => {
    const url = new URL(location.href);
    const key = variants.find(v => v === url.searchParams.get("mode")) ?? "fixed";
    const recipient = url.searchParams.get("recipient") === "clean";
    setMode(key); setClean(recipient);
    if (key === "storage-illusion") {
      if (!recipient && localStorage.getItem("sameview:storage-illusion") === "priya") setView({value:"priya",ids:senderIds});
    } else if (url.searchParams.get("assignee") === "priya") setView(recipientView(key));
    setReady(true);
  }, []);
  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    verifyEvidence().then(data => {
      if (!active) return;
      const images = Object.fromEntries(data.map(({variant,blob}) => {
        const url = URL.createObjectURL(blob); urls.push(url); return [variant,url];
      }));
      setScreenshots(images); setEvidence(data);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Verification failed"); });
    return () => { active = false; urls.forEach(url => URL.revokeObjectURL(url)); };
  }, []);
  function select(value: string) {
    if (clean) return;
    const url = new URL(location.href);
    if (mode === "storage-illusion") localStorage.setItem("sameview:storage-illusion", value);
    else if (value === "priya") url.searchParams.set("assignee", value);
    else url.searchParams.delete("assignee");
    history.replaceState(null, "", url);
    setView({value,ids:value === "priya" ? senderIds : allIds});
    setCommit(previous => previous + 1);
    setLink("");
  }
  function share() {
    const url = new URL(location.href);
    url.searchParams.set("recipient", "clean");
    setLink(url.href);
  }
  return <main>
    <header><a href={(process.env.NEXT_PUBLIC_BASE_PATH || "") + "/"}>SameView</a><span>Shareable URL · View fidelity</span><a href="https://github.com/shubhampandey567/SameView">GitHub</a></header>
    <section className="intro"><p className="eyebrow">Public Demo Workspace · Seed v1</p><h1>Same link. Same view?</h1><p>Filter the queue to Priya, then open a clean recipient link to compare the result.</p></section>
    <nav aria-label="Demo variants">{variants.map(variant => <a key={variant} href={"?mode="+variant} aria-current={mode===variant?"page":undefined}>{variant}</a>)}</nav>
    <section className="panel" data-testid="queue-root" data-ready={ready}>
      <div className="section-head"><h2>{clean ? "Recipient queue" : "Sender queue"}</h2><span>{view.ids.length} issues</span></div>
      <div className="controls"><label>Assignee <select data-testid="assignee-select" disabled={!ready || clean} value={view.value} onChange={event=>select(event.target.value)}><option value="anyone">Anyone</option><option value="priya">Priya</option></select></label>
      <span className="chip" data-testid="assignee-chip" data-chip-label={view.value==="priya"?"Priya":"Anyone"}>{view.value==="priya"?"Priya":"Anyone"}</span>
      {!clean && <><button data-testid="status-chip" disabled={!ready} onClick={()=>select("priya")}>Filter to Priya</button><button disabled={!ready} onClick={share}>Share link</button></>}</div>
      {link && <div className="share"><input aria-label="Recipient link" readOnly value={link}/><a href={link} target="_blank" rel="noreferrer">Open clean recipient</a></div>}
      <span className="sr-only" data-testid="commit-token">{commit}</span><span className="sr-only" data-testid="dataset-rev">v1</span>
      <ul data-testid="issue-list">{view.ids.map(id=><li data-testid="issue-row" data-id={id} key={id}><strong>{id}</strong><span>{titles[id]}</span><small>Open</small></li>)}</ul>
    </section>
    <section className="panel"><div className="section-head"><h2>CI Evidence</h2><strong data-testid="evidence-status" role="status">{error ? "Evidence error: "+error : evidence ? "Verified" : "Verifying…"}</strong></div>
      {evidence && <div className="reports">{evidence.map(({variant,report})=><article key={variant}><h3>{variant}</h3><strong className={report.verdict==="PASS"?"pass":"mismatch"}>{report.verdict}</strong><p>{report.idDiff?.senderCount} → {report.idDiff?.recipientCount} issues</p>
        {report.controlDiffs?.map(diff=><p key={diff.controlKey}>{diff.label} {String(diff.senderValue)} → {String(diff.recipientValue)}</p>)}
        <p>Missing {report.idDiff?.missingIds?.join(", ") || "none"} · Extra {report.idDiff?.extraIds?.join(", ") || "none"}</p>
        {report.verdict==="MISMATCH" && report.reloadDiagnostic && <p>Sender reload {report.reloadDiagnostic.reloadVerdict}</p>}
        <img data-testid={mode===variant?"evidence-screenshot":"variant-screenshot"} src={screenshots[variant]} alt={variant+" recipient screenshot"}/></article>)}</div>}
    </section>
  </main>;
}
