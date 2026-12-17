import type { PublicSafePolicy } from "./contract.js";
import { boundedHttpUrl } from "./regexPolicy.js";

export function rawUrlTail(url: URL) {
  const suffix = url.href.slice((url.origin + url.pathname).length);
  const hashIndex = suffix.indexOf("#");
  return {
    rawQueryWithPrefix: hashIndex < 0 ? suffix : suffix.slice(0, hashIndex),
    rawFragmentWithPrefix: hashIndex < 0 ? "" : suffix.slice(hashIndex),
  };
}

const decodeForm = (value: string) => decodeURIComponent(value.replaceAll("+", " "));

export function formDecodedFullUrl(url: URL): string {
  const { rawQueryWithPrefix, rawFragmentWithPrefix } = rawUrlTail(url);
  return url.origin + decodeURIComponent(url.pathname) + decodeForm(rawQueryWithPrefix) +
    decodeURIComponent(rawFragmentWithPrefix);
}

export function projectReplayUrl(url: URL, ignored: readonly { name: string; value: string }[]): string {
  const { rawQueryWithPrefix, rawFragmentWithPrefix } = rawUrlTail(url);
  const remaining = rawQueryWithPrefix ? rawQueryWithPrefix.slice(1).split("&").filter(segment => {
    const separator = segment.indexOf("=");
    if (separator < 0) return true;
    const name = decodeForm(segment.slice(0, separator));
    const value = decodeForm(segment.slice(separator + 1));
    return !ignored.some(pair => pair.name === name && pair.value === value);
  }) : [];
  return url.origin + url.pathname + (remaining.length ? "?" + remaining.join("&") : "") + rawFragmentWithPrefix;
}

export function redactPublicUrl(raw: string, baseOrigin: string, policy: PublicSafePolicy,
  denied: (value: string) => boolean): string | null {
  const url = boundedHttpUrl(raw);
  if (!url || url.href !== raw || url.origin !== baseOrigin || !policy.allowPaths.includes(url.pathname)) return null;
  const base = url.origin + url.pathname;
  if (!raw.startsWith(base)) return null;
  const { rawQueryWithPrefix: query, rawFragmentWithPrefix: fragment } = rawUrlTail(url);
  if (fragment && (fragment === "#" || !policy.allowFragments?.includes(fragment.slice(1)))) return null;
  const segments = query ? query.slice(1).split("&") : [];
  if (segments.some(segment => !segment.includes("="))) return null;

  try {
    const pairs: string[] = [];
    const allowed = policy.allowQueryParams ?? {};
    for (const [key, value] of url.searchParams) {
      const pair = key + "=" + value;
      if (!Object.hasOwn(allowed, key) || !allowed[key]?.includes(value) ||
          [key, value, pair].some(denied)) return null;
      pairs.push(pair);
    }
    const decodedPath = decodeURIComponent(url.pathname);
    const decodedFragment = decodeURIComponent(fragment.slice(1));
    const joined = pairs.join("&");
    const formQuery = query ? "?" + joined : "";
    const formUrl = formDecodedFullUrl(url);
    return [raw, decodeURIComponent(raw), formUrl, url.origin, url.pathname, decodedPath,
      joined, formQuery, fragment.slice(1), decodedFragment].some(denied) ? null : raw;
  } catch {
    return null;
  }
}
