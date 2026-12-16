import type { PublicSafePolicy } from "./contract.js";
import { boundedHttpUrl } from "./regexPolicy.js";

export function redactPublicUrl(raw: string, baseOrigin: string, policy: PublicSafePolicy,
  denied: (value: string) => boolean): string | null {
  const url = boundedHttpUrl(raw);
  if (!url || url.href !== raw || url.origin !== baseOrigin || !policy.allowPaths.includes(url.pathname)) return null;
  const base = url.origin + url.pathname;
  if (!raw.startsWith(base)) return null;
  const suffix = raw.slice(base.length);
  const hashIndex = suffix.indexOf("#");
  const query = hashIndex < 0 ? suffix : suffix.slice(0, hashIndex);
  const fragment = hashIndex < 0 ? "" : suffix.slice(hashIndex);
  if (fragment && (fragment === "#" || !policy.allowFragments?.includes(fragment.slice(1)))) return null;
  const segments = query ? query.slice(1).split("&") : [];
  if (segments.some(segment => !segment.includes("="))) return null;

  try {
    const decodeForm = (value: string) => decodeURIComponent(value.replaceAll("+", " "));
    const pairs: string[] = [];
    const allowed = policy.allowQueryParams ?? {};
    for (const segment of segments) {
      const separator = segment.indexOf("=");
      const key = decodeForm(segment.slice(0, separator));
      const value = decodeForm(segment.slice(separator + 1));
      const pair = key + "=" + value;
      if (!Object.hasOwn(allowed, key) || !allowed[key]?.includes(value) ||
          [key, value, pair].some(denied)) return null;
      pairs.push(pair);
    }
    const decodedPath = decodeURIComponent(url.pathname);
    const decodedFragment = decodeURIComponent(fragment.slice(1));
    const joined = pairs.join("&");
    const formQuery = query ? "?" + joined : "";
    const formUrl = url.origin + decodedPath + formQuery + (fragment ? "#" + decodedFragment : "");
    return [raw, decodeURIComponent(raw), formUrl, url.origin, url.pathname, decodedPath,
      joined, formQuery, fragment.slice(1), decodedFragment].some(denied) ? null : raw;
  } catch {
    return null;
  }
}
