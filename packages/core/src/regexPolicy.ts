
import { RE2JS } from "re2js";
import { invalidContract } from "./errors.js";
import { rejectExplicitUndefinedOwnKeysDeep } from "./validation.js";

export const MAX_REGEX_INPUT_CHARS = 4096;
export const DEFAULT_LOGIN_PATHNAME_PATTERN = "(?:^|/)(?:login|signin|sign-in|auth)(?:/|$)";

const groupPrefix = /(?:\?(?:[imsU]*(?:-[imsU]+)?:|P?<\w+>))/y;
const flagDirective = /\?[imsU]*(?:-[imsU]+)?\)/y;
const countedRepeat = /\{(?:0|[1-9]\d*)(?:,(?:0|[1-9]\d*)?)?\}/y;
const escapeTail = /(?:x\{[\da-fA-F]+\}|x[\da-fA-F]{2}|[0-7]{2,3}|.)/suy;
const classEscape = /(?:[pP](?:\{[^}]*\}|[^{])|[dDsSwW])/suy;

function inspectRegex(source: string): void {
  let position = 0;

  function skipClassEscape(): boolean {
    classEscape.lastIndex = position;
    const escape = classEscape.exec(source)?.[0];
    if (!escape) return false;
    position += escape.length;
    return true;
  }

  function skipEscape(): void {
    escapeTail.lastIndex = position;
    const escape = escapeTail.exec(source)?.[0];
    if (!escape || /^[89]$|^[1-7]$|^[kg]$/.test(escape)) throw invalidContract();
    position += escape.length;
  }

  function skipClass(): void {
    if (source[position] === "^") position++;
    let first = true;
    while (position < source.length) {
      if (source[position] === "]" && !first) {
        position++;
        return;
      }
      first = false;
      if (source.startsWith("[:", position)) {
        const end = source.indexOf(":]", position + 2);
        if (end >= 0) {
          position = end + 2;
          continue;
        }
      }
      if (source[position] === "\\") {
        position++;
        if (skipClassEscape()) continue;
        skipEscape();
      } else {
        skipClassCharacter();
      }
      if (source[position] === "-" && source[position + 1] !== "]") {
        position++;
        skipClassCharacter();
      }
    }
    throw invalidContract();
  }

  function skipClassCharacter(): void {
    const char = source[position];
    const point = source.codePointAt(position);
    if (point === undefined) throw invalidContract();
    position += point > 0xffff ? 2 : 1;
    if (char === "\\") skipEscape();
  }

  // Each group reports whether any branch contains repetition before RE2 can simplify the tree.
  function expression(inGroup: boolean): boolean {
    let containsRepeat = false;
    let previousAtomHasRepeat = false;
    let hasAtom = false;
    while (position < source.length) {
      const char = source[position++]!;
      if (char === ")") {
        if (!inGroup) throw invalidContract();
        return containsRepeat;
      }
      if (char === "|") {
        hasAtom = false;
        continue;
      }

      countedRepeat.lastIndex = position - 1;
      const repeat = char === "{" ? countedRepeat.exec(source)?.[0] : undefined;
      if (char === "*" || char === "+" || char === "?" || repeat) {
        if (!hasAtom || previousAtomHasRepeat) throw invalidContract();
        if (repeat) position += repeat.length - 1;
        if (source[position] === "?") position++;
        previousAtomHasRepeat = containsRepeat = true;
        continue;
      }

      if (char === "(" && source[position] === "?") {
        flagDirective.lastIndex = position;
        const directive = flagDirective.exec(source)?.[0];
        if (directive) {
          position += directive.length;
          continue;
        }
        groupPrefix.lastIndex = position;
        const prefix = groupPrefix.exec(source)?.[0];
        if (!prefix) throw invalidContract();
        position += prefix.length;
      }

      if (char === "\\" && source[position] === "Q") {
        const start = ++position;
        const end = source.indexOf("\\E", start);
        position = end === -1 ? source.length : end + 2;
        if (end === start) continue;
      } else if (char === "\\") {
        if (!skipClassEscape()) skipEscape();
      } else if (char === "[") {
        skipClass();
      }

      hasAtom = true;
      previousAtomHasRepeat = char === "(" && expression(true);
      containsRepeat ||= previousAtomHasRepeat;
    }
    if (inGroup) throw invalidContract();
    return containsRepeat;
  }

  expression(false);
}

export function compilePolicyRegex(source: string): RE2JS {
  if (typeof source !== "string" || source.length > 256) throw invalidContract();
  inspectRegex(source);
  try {
    return RE2JS.compile(source);
  } catch {
    throw invalidContract();
  }
}

export function matchesPublishableId(pattern: RE2JS, id: string): boolean {
  return id.length <= MAX_REGEX_INPUT_CHARS && pattern.matches(id);
}

export function matchesDenyPatterns(patterns: readonly RE2JS[], candidate: string): boolean {
  return candidate.length > MAX_REGEX_INPUT_CHARS || patterns.some(pattern => pattern.matcher(candidate).find());
}

export function boundedHttpUrl(raw: string, base?: string): URL | null {
  if (typeof raw !== "string" || raw.length > MAX_REGEX_INPUT_CHARS) return null;
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.href.length > MAX_REGEX_INPUT_CHARS || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  return url.username || url.password ? null : url;
}

export function isCanonicalOrigin(origin: string): boolean {
  return boundedHttpUrl(origin)?.origin === origin;
}

export function compileRoutePolicy(baseOrigin: string, routePattern: string, policy: {
  loginPathnamePattern?: string;
  hashLoginPattern?: string;
  hashRoutePattern?: string;
}): (rawUrl: string) => "wrong_route" | "access_required" | null {
  rejectExplicitUndefinedOwnKeysDeep(policy);
  if (!isCanonicalOrigin(baseOrigin)) throw invalidContract();
  const route = compilePolicyRegex(routePattern);
  const loginPath = compilePolicyRegex(policy.loginPathnamePattern ?? DEFAULT_LOGIN_PATHNAME_PATTERN);
  const hashLogin = policy.hashLoginPattern === undefined ? null : compilePolicyRegex(policy.hashLoginPattern);
  const hashRoute = policy.hashRoutePattern === undefined ? null : compilePolicyRegex(policy.hashRoutePattern);

  return rawUrl => {
    const url = boundedHttpUrl(rawUrl);
    if (!url || url.origin !== baseOrigin) return "wrong_route";
    const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
    if (loginPath.matcher(url.pathname).find() || (hash && hashLogin?.matcher(hash).find())) return "access_required";
    if (!route.matches(url.pathname + url.search) || (hashRoute && (!hash || !hashRoute.matches(hash)))) return "wrong_route";
    return null;
  };
}
