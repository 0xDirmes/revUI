// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkOrigin, requestFacts } from "./originCheck.ts";

const HOST = "localhost:5173";
const ownPage = { method: "POST", origin: "http://localhost:5173", host: HOST, secFetchSite: "same-origin" };

test("revUI's own page may POST", () => {
  assert.equal(checkOrigin(ownPage).ok, true);
});

test("a malicious page cannot POST, even as a CORS simple request", () => {
  // The attack this exists to stop: text/plain needs no preflight, so the browser
  // just sends it. Both signals independently refuse it.
  const attack = { method: "POST", origin: "https://evil.example", host: HOST, secFetchSite: "cross-site" };
  assert.equal(checkOrigin(attack).ok, false);
  assert.equal(checkOrigin({ ...attack, secFetchSite: undefined }).ok, false, "Origin alone is enough");
  assert.equal(checkOrigin({ ...attack, origin: undefined }).ok, false, "Sec-Fetch-Site alone is enough");
});

test("a different port on localhost is a different origin", () => {
  // same-site but not same-origin: any other local dev server could otherwise drive
  // this one into spawning a paid review.
  const v = checkOrigin({ method: "POST", origin: "http://localhost:3000", host: HOST, secFetchSite: "same-site" });
  assert.equal(v.ok, false);
  assert.match(v.ok ? "" : v.reason, /Sec-Fetch-Site: same-site/);
  assert.equal(checkOrigin({ method: "POST", origin: "http://localhost:3000", host: HOST }).ok, false);
});

test("a different scheme on the same host:port is allowed, since host carries no scheme", () => {
  // Documented limit, not an oversight: over plain http on localhost there is no
  // https origin to distinguish, and the Host header has no scheme to compare.
  assert.equal(checkOrigin({ method: "POST", origin: "https://localhost:5173", host: HOST }).ok, true);
});

test("GET and HEAD are never gated", () => {
  for (const method of ["GET", "HEAD", "get"]) {
    assert.equal(
      checkOrigin({ method, origin: "https://evil.example", host: HOST, secFetchSite: "cross-site" }).ok,
      true,
      method,
    );
  }
});

test("every mutating method is gated, not just POST", () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
    assert.equal(checkOrigin({ method, origin: "https://evil.example", host: HOST }).ok, false, method);
  }
});

test("curl still works: no Origin means not a browser", () => {
  // The producer skill POSTs findings with curl, which sends no Origin. A browser
  // always attaches one to a non-GET, so allowing its absence doesn't reopen the hole.
  assert.equal(checkOrigin({ method: "POST", host: HOST }).ok, true);
});

test("a user typing the URL (Sec-Fetch-Site: none) is allowed", () => {
  assert.equal(checkOrigin({ method: "POST", host: HOST, secFetchSite: "none" }).ok, true);
});

test('an opaque "null" Origin is not compared as a host', () => {
  // Sandboxed iframes and some redirects send Origin: null. It matches no host, and
  // a browser sending it also sends Sec-Fetch-Site, which is what refuses it.
  assert.equal(checkOrigin({ method: "POST", origin: "null", host: HOST, secFetchSite: "cross-site" }).ok, false);
});

test("an unparseable Origin denies rather than falling through", () => {
  const v = checkOrigin({ method: "POST", origin: "://nonsense", host: HOST });
  assert.equal(v.ok, false);
  assert.match(v.ok ? "" : v.reason, /unparseable Origin/);
});

test("an Origin with no Host to compare against denies", () => {
  assert.equal(checkOrigin({ method: "POST", origin: "http://localhost:5173" }).ok, false);
});

test("the deny reason never echoes anything but the offending host", () => {
  const v = checkOrigin({ method: "POST", origin: "https://evil.example/steal?token=secret", host: HOST });
  assert.equal(v.ok, false);
  assert.match(v.ok ? "" : v.reason, /evil\.example/);
  assert.doesNotMatch(v.ok ? "" : v.reason, /token|secret/);
});

test("requestFacts reads the headers the check needs", () => {
  const facts = requestFacts({
    method: "POST",
    headers: { origin: "http://localhost:5173", host: HOST, "sec-fetch-site": "same-origin" },
  });
  assert.deepEqual(facts, { method: "POST", origin: "http://localhost:5173", host: HOST, secFetchSite: "same-origin" });
  assert.equal(checkOrigin(facts).ok, true);
});

test("requestFacts takes the first of a duplicated header rather than joining it", () => {
  const facts = requestFacts({
    method: "POST",
    headers: { origin: ["https://evil.example", "http://localhost:5173"], host: HOST },
  });
  assert.equal(facts.origin, "https://evil.example");
  assert.equal(checkOrigin(facts).ok, false);
});

test("requestFacts on a bare request defaults to a safe method", () => {
  assert.equal(checkOrigin(requestFacts({})).ok, true);
});
