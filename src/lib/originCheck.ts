// Guard state-changing requests, including GitHub review submissions, against
// cross-origin browser requests. Requests without Origin support local producers.

export type OriginDecision = { ok: true } | { ok: false; reason: string };

// Gate by method so newly added mutation routes are covered.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type RequestFacts = {
  method: string;
  origin?: string; // Origin header
  host?: string; // Host header — what the browser actually connected to
  secFetchSite?: string; // Sec-Fetch-Site, sent by every current browser
};

const deny = (reason: string): OriginDecision => ({ ok: false, reason });

export function checkOrigin({ method, origin, host, secFetchSite }: RequestFacts): OriginDecision {
  if (SAFE_METHODS.has(method.toUpperCase())) return { ok: true };

  // Browsers label the request's provenance themselves, and a page cannot forge it.
  // "none" is a user typing the URL; "same-origin" is our own page. "same-site" is
  // NOT good enough: localhost:3000 is same-site with localhost:5173 but is a
  // different origin, and any local dev server could then drive this one.
  if (secFetchSite !== undefined && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return deny(`cross-origin request (Sec-Fetch-Site: ${secFetchSite})`);
  }

  if (origin !== undefined && origin !== "null") {
    if (!host) return deny("request carried an Origin but no Host to compare it against");
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return deny(`unparseable Origin ${JSON.stringify(origin)}`);
    }
    // Compare host (name plus port), so a different port on localhost is correctly a
    // different origin. The Host header is the address the browser connected to and
    // is not settable by the attacking page, so this comparison holds.
    if (originHost !== host) return deny(`cross-origin request from ${originHost}`);
  }

  // No Origin at all: not a browser. curl sends none, and the producer skill posts
  // findings with curl (`/api/validate`, `/api/run`), so requiring one
  // would break the producer. A browser always attaches Origin to a non-GET request,
  // including the CORS simple request this gate exists to stop, so allowing the
  // header's absence does not reopen that hole. Anything that can set arbitrary
  // headers on localhost already has code execution on this machine.
  return { ok: true };
}

// Pull the facts out of a Node request. Header values can arrive as string[]; take
// the first, since a duplicated Origin is not something to try to merge.
export function requestFacts(req: {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}): RequestFacts {
  const h = req.headers ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return {
    method: req.method ?? "GET",
    origin: one(h.origin),
    host: one(h.host),
    secFetchSite: one(h["sec-fetch-site"]),
  };
}
