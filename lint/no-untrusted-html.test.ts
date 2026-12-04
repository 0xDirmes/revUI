import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { RuleTester } from "oxlint/plugins-dev";
import plugin from "./revui-plugin.mjs";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });
const rule = plugin.rules["no-untrusted-html"];
const untrusted = [{ messageId: "untrusted" }];

const realSink = (file: string) => ({
  name: `real sink: ${file}`,
  code: readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
  filename: file,
});

const highlightImport = 'import { useEffect, useState } from "react";\nimport { highlight } from "../lib/highlight";\n';
const mermaidImport = 'import mermaid from "mermaid";\nmermaid.initialize({ securityLevel: "strict" });\n';

const highlightState = (setterCall: string) => `${highlightImport}
function Code({ code, title }: { code: string; title: string }) {
  const [html, setHtml] = useState("");
  useEffect(() => {
    highlight(code, "ts").then((h) => ${setterCall});
  }, [code]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}`;

tester.run("no-untrusted-html", rule, {
  valid: [
    realSink("src/components/CodeBlock.tsx"),
    realSink("src/components/Blocks.tsx"),
    realSink("src/components/Diagram.tsx"),
    { name: "static string", code: 'el.innerHTML = "";' },
    { name: "static template", code: "el.innerHTML = `<br>`;" },
    {
      name: "awaited highlight",
      code: `${highlightImport}async function f(el, c) { el.innerHTML = await highlight(c, "ts"); }`,
    },
    {
      name: "awaited mermaid svg",
      code: `${mermaidImport}async function f(el, s) { const { svg } = await mermaid.render("id", s); el.innerHTML = svg; }`,
    },
    { name: "highlight output or a static fallback", code: highlightState('setHtml(h || "")') },
  ],
  invalid: [
    { name: "template literal built from data", code: "el.innerHTML = `<b>${finding.title}</b>`;", errors: untrusted },
    { name: "concatenation", code: 'el.innerHTML = "<b>" + title;', errors: untrusted },
    { name: "appending to innerHTML", code: 'el.innerHTML += "<br>";', errors: untrusted },
    { name: "outerHTML from a prop", code: "function f(el, p) { el.outerHTML = p.html; }", errors: untrusted },
    { name: "insertAdjacentHTML", code: 'el.insertAdjacentHTML("beforeend", comment.body);', errors: untrusted },
    { name: "document.write", code: "document.write(location.hash);", errors: untrusted },
    { name: "spread props", code: "const C = (p) => <div dangerouslySetInnerHTML={p} />;", errors: untrusted },
    {
      name: "data dressed as highlight output",
      code: highlightState("setHtml(`${h}${title}`)"),
      errors: untrusted,
    },
    { name: "setter fed a prop", code: highlightState("setHtml(title)"), errors: untrusted },
    {
      name: "setter called with untrusted data elsewhere",
      code: highlightState("setHtml(h)").replace("return <div", "if (title) setHtml(title);\n  return <div"),
      errors: untrusted,
    },
    {
      name: "highlight from another module",
      code: `import { highlight } from "./markdown";\nasync function f(el, c) { el.innerHTML = await highlight(c); }`,
      errors: untrusted,
    },
    {
      name: "mermaid without strict security",
      code: 'import mermaid from "mermaid";\nasync function f(el, s) { const { svg } = await mermaid.render("id", s); el.innerHTML = svg; }',
      errors: untrusted,
    },
    {
      name: "a mermaid field other than svg",
      code: `${mermaidImport}mermaid.render("id", s).then(({ diagramType }) => { el.innerHTML = diagramType; });`,
      errors: untrusted,
    },
    {
      name: "reassigned renderer output",
      code: `${highlightImport}async function f(el, c, t) { let h = await highlight(c, "ts"); h = t; el.innerHTML = h; }`,
      errors: untrusted,
    },
  ],
});
