# Day 7 Demand & Readiness Gate

**Status:** Automated fixture truth passed. Both external maintainer trials and the Week 2 install commitment are awaiting human execution. Task 3.1 remains gated.

## Automated evidence

| Check | Result |
| --- | --- |
| External oracle commit | `c4936cd5d60f46d0a973e44452e5a2c218d574b3` |
| Pinned fixture | `1.0.0`, Git tree `d1222a7b1675591c7caf953dcea0ff3fae44c5ef` |
| `fixture-truth.spec.ts` | 16 passed out of 16, zero failures or skips, with zero retries |
| Browser runtime | Playwright and Playwright Test `1.66.0`, bundled Chromium headless shell `160.0.8195.19`, sandbox enabled |
| Benchmark evidence capture | Two stock trace archives and two `browser-truth` JSON attachments from passing fixture runs |

Both benchmark cases exercise fresh-recipient drift on the pinned public issues route, which models the share-link failure described in the [RomM #3324 anchor](../evidence/anchor-romm-3324.md).

## Paired benchmark protocol

1. From the pinned sibling checkout, run `npm ci`, then `npx playwright install chromium` (`--with-deps` on Linux CI). Run the command below to generate both evidence packets from the same browser runs.

   ```sh
   npm --silent test -- --grep 'benchmark [AB]' --trace on --reporter=json > benchmark.json
   ```

2. For the stock condition, provide only the case's Playwright trace and the prompt below. Open the attached `trace.zip` with `npx playwright show-trace <path>`. For the sample condition, provide the corresponding pre-code report excerpt and the same prompt. Use neutral packet labels. Keep this document, the answer key, the raw JSON attachments, and the other packet out of the participant's view during each timed diagnosis.
3. Give both maintainers the same prompt. “Compare the sender's issue queue after selecting Priya with what a fresh recipient sees. Record whether the assignee control and chip agree, whether the row count agrees, and which issue IDs are missing or extra.”
4. Reveal one packet at a time. Start a stopwatch when the packet is visible, stop when the maintainer submits their diagnosis, and record elapsed seconds and their written response. Score correctness against the answer key after both runs. A correct diagnosis identifies the unchanged assignee and chip, the exact row counts, and the full missing and extra ID sets. Record any incomplete diagnosis as such.

| Maintainer slot | First packet | Second packet | Diagnosis time and correctness |
| --- | --- | --- | --- |
| 1 | Stock Playwright, packet A | Sample report, packet B | Awaiting human execution for both packets |
| 2 | Sample report, packet A | Stock Playwright, packet B | Awaiting human execution for both packets |

The slots are assignments for two external maintainers. Record each confirmed maintainer, actual order, both elapsed times, and both correctness scores after execution.

## Coordinator answer key and sample reports

The two excerpts below were generated from the `browser-truth` attachments. Counts come from the observed ID arrays. Missing and extra IDs come from set differences, while `orderMismatch` compares the order of IDs common to both views. The excerpts use SameView's proposed report fields and include only the fields used for the diagnosis. The observed presentation chip is `Priya` in both views for both cases.

### Packet A (deceptive-substitute)

Assignee chip (sender → recipient) **Priya → Priya**

```json
{
  "schemaVersion": "1.0",
  "verdict": "MISMATCH",
  "reasonCode": null,
  "controlDiffs": [{
    "controlKey": "assignee", "label": "Assignee", "type": "select", "matched": true,
    "senderValue": "priya", "recipientValue": "priya"
  }],
  "idDiff": {
    "matched": false, "senderCount": 2, "recipientCount": 2,
    "senderIds": ["#104","#108"],
    "recipientIds": ["#104","#119"],
    "missingCount": 1, "extraCount": 1,
    "missingIds": ["#108"], "extraIds": ["#119"],
    "orderMismatch": false
  }
}
```

### Packet B (deceptive-unfiltered)

Assignee chip (sender → recipient) **Priya → Priya**

```json
{
  "schemaVersion": "1.0",
  "verdict": "MISMATCH",
  "reasonCode": null,
  "controlDiffs": [{
    "controlKey": "assignee", "label": "Assignee", "type": "select", "matched": true,
    "senderValue": "priya", "recipientValue": "priya"
  }],
  "idDiff": {
    "matched": false, "senderCount": 2, "recipientCount": 7,
    "senderIds": ["#104","#108"],
    "recipientIds": ["#102","#104","#108","#111","#114","#119","#122"],
    "missingCount": 0, "extraCount": 5,
    "missingIds": [], "extraIds": ["#102","#111","#114","#119","#122"],
    "orderMismatch": false
  }
}
```

## Week 2 trial commitment

| Required evidence | Status |
| --- | --- |
| Confirmed external trial owner | Awaiting commitment |
| Recurring use case and benefit | Awaiting owner confirmation |
| Target repository and PR | Awaiting owner confirmation |
| Scheduled Week 2 PR install date | Awaiting owner confirmation |

Pass the gate only when both counterbalanced trials and at least one complete Week 2 trial commitment are recorded. If a condition is missed, stop or pivot before Task 3.1.
