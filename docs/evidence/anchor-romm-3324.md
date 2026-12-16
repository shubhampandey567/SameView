# Anchor regression: RomM #3324

**Pinned report:** RomM 4.8.1 (also reported on `master` as of 2026-05-01). The issue was opened 2026-05-01 and is now closed. The reproduction references frontend commit `2b0df19` and `FilterDrawer/Base.vue`.

**Source:** https://github.com/rommapp/romm/issues/3324

## Reproduction seed

1. Open RomM Web Search and apply the platform filter with `platforms=33`. Optionally add `search=mario`, `regions=USA`, and `regionsLogic=any`.
2. Confirm the live UI shows the selected platform and the URL resembles `http://localhost:3000/search?search=mario&regions=USA&regionsLogic=any&platforms=33`.
3. Refresh or open that URL directly in a fresh tab.

The issue report says the ordinary filters remain applied, but the platform filter is ignored and `platforms=33` is stripped from the URL. It also gives a collection example: `/collection/6?search=mario&platforms=27`.

## Expected and observed state

| State | Platform filter | URL |
|---|---|---|
| Before reload, UI-generated share URL | Selected platform 33 applies | Contains `platforms=33` |
| After reload/direct entry (reported) | Platform filter does not apply; other filters do | `platforms` is removed |
| Expected shareable behavior | Same filters/results as before reload | Query state remains represented and idempotent |

This is the SameView anchor: a URL can look like a faithful share of the current view while a fresh recipient or reload resolves to different state. The issue is external evidence and is not claimed as independently reproduced in this repository.

## Provenance

Pinned from the public issue body for RomM 4.8.1 and the issue's cited frontend location/commit. The report notes Firefox 151 and Chromium reproduction on Debian 13. Record any future local fixture or browser reproduction separately; do not silently rewrite this external seed.
