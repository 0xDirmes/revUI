import { createHighlighter, type Highlighter } from "shiki";

let hp: Promise<Highlighter> | null = null;

function getHighlighter() {
  hp ??= createHighlighter({
    themes: ["github-dark", "github-light"],
    langs: ["ts", "tsx", "js", "json", "bash", "diff", "yaml", "go", "solidity", "prisma"],
  });
  return hp;
}

// Highlight `code`, marking the load-bearing lines. highlightLines are ABSOLUTE
// file line numbers; startLine is the file line the snippet begins on.
export async function highlight(
  code: string,
  lang: string,
  opts: { highlightLines?: number[]; startLine?: number; lineOperations?: (" " | "-" | "+")[] } = {},
): Promise<string> {
  const hl = await getHighlighter();
  const start = opts.startLine ?? 1;
  const hlRel = new Set((opts.highlightLines ?? []).map((l) => l - start + 1));
  const loaded = hl.getLoadedLanguages();
  const safeLang = loaded.includes(lang) ? lang : "text";
  const lines = code.split("\n");
  // The dark colors stay inline, as they always were; the light ones ride along
  // as --shiki-light custom properties, which index.css applies under html.light.
  return hl.codeToHtml(code, {
    lang: safeLang,
    themes: { dark: "github-dark", light: "github-light" },
    defaultColor: "dark",
    transformers: [
      {
        line(node, line) {
          const leading = lines[line - 1].match(/^[ \t]*/)?.[0] ?? "";
          const indent = [...leading].reduce((width, char) => width + (char === "\t" ? 4 : 1), 0);
          node.properties.style = `--indent: ${indent}ch`;
          node.children = [
            { type: "element", tagName: "span", properties: { className: ["code-text"] }, children: node.children },
          ];
          if (hlRel.has(line)) this.addClassToHast(node, "hl");
          const operation = opts.lineOperations?.[line - 1];
          if (operation !== undefined) {
            node.properties["data-operation"] = operation;
            if (operation === "+") this.addClassToHast(node, "diff-added");
            if (operation === "-") this.addClassToHast(node, "diff-removed");
          }
        },
      },
    ],
  });
}
