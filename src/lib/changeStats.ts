export type ChangedFile = { filename: string; additions: number; deletions: number };
export type ChangeKind = "implementation" | "tests" | "other";
export type ChangeStats = Record<ChangeKind, { additions: number; deletions: number; files: number }>;
export type PrState = "draft" | "open" | "merged" | "closed";
export type PrChangeStats = { counts: ChangeStats; partial: boolean; state: PrState };

// Path heuristics, not coverage: test support and snapshots count as tests too.
export function changeKind(path: string): ChangeKind {
  const normalized = path.replaceAll("\\", "/").toLowerCase();
  const name = normalized.split("/").at(-1)!;
  // Case matters here: FooTest.java is a test class, Latest.java is not.
  const className = path.split(/[\\/]/).at(-1)!;
  if (
    /(^|\/)(__tests__|__mocks__|__snapshots__|tests?|specs?|e2e|cypress|fixtures|testdata)(\/|$)/.test(normalized) ||
    /[._-](test|spec|tests)\./.test(name) ||
    /^test_.*\./.test(name) ||
    /(?:Test|Tests|Spec)\.(?:java|kt|cs|scala|swift)$/.test(className)
  )
    return "tests";
  if (
    /(^|[._-])(config|configuration)([._-]|$)/.test(name) ||
    /^(vite|vitest|jest|webpack|rollup|babel|eslint|prettier|tailwind|postcss|playwright)\./.test(name) ||
    /\.d\.[cm]?ts$/.test(name)
  )
    return "other";
  return /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|pyi|rb|go|rs|java|kt|kts|scala|swift|m|mm|c|h|cc|hh|cpp|hpp|cs|fs|fsx|php|ex|exs|erl|hrl|clj|cljs|cljc|dart|lua|r|jl|pl|pm|sh|bash|zsh|fish|ps1|sql|sol|move|css|scss|sass|less|html|htm|graphql|gql|proto)$/.test(
    name,
  )
    ? "implementation"
    : "other";
}

export function summarizeChanges(files: ChangedFile[]): ChangeStats {
  const counts: ChangeStats = {
    implementation: { additions: 0, deletions: 0, files: 0 },
    tests: { additions: 0, deletions: 0, files: 0 },
    other: { additions: 0, deletions: 0, files: 0 },
  };
  for (const file of files) {
    const bucket = counts[changeKind(file.filename)];
    bucket.additions += file.additions;
    bucket.deletions += file.deletions;
    bucket.files++;
  }
  return counts;
}
