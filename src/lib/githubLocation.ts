import type { Finding, FindingsDoc } from "../types";

export async function githubLocationUrl(doc: FindingsDoc, location: Finding["location"]): Promise<string> {
  const { owner, repo, number } = doc.pr;
  const { file, line, endLine, side = "RIGHT" } = location;
  const root = `https://github.com/${owner}/${repo}`;
  const sha = side === "LEFT" ? doc.baseSha : doc.headSha;
  const hasRange = endLine !== undefined && endLine > line;

  if (sha) {
    const path = file.split("/").map(encodeURIComponent).join("/");
    return `${root}/blob/${sha}/${path}?plain=1#L${line}${hasRange ? `-L${endLine}` : ""}`;
  }

  // Legacy reviews have no snapshot identity. Link to the live PR diff, whose
  // file anchors are SHA-256 hashes of the unescaped repository-relative path.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(file));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const prefix = side === "LEFT" ? "L" : "R";
  return `${root}/pull/${number}/files#diff-${hash}${prefix}${line}${hasRange ? `-${prefix}${endLine}` : ""}`;
}
