// Oxlint JS plugin with revUI's own rules. Wired up in .oxlintrc.json.

const WHY =
  "Finding text comes from PR authors and LLMs, and the revUI server holds the reviewer's GitHub credentials, so raw HTML may only come " +
  "from a renderer that escapes it: highlight() from src/lib/highlight.ts (shiki), or the svg from mermaid.render() in a " +
  'file that initializes mermaid with securityLevel "strict". Render text through React instead.';

const HIGHLIGHT_MODULE = /(^|\/)lib\/highlight(\.ts)?$/;

/** @type {import("oxlint/plugins-dev").Rule} */
const noUntrustedHtml = {
  meta: {
    type: "problem",
    docs: { description: "Raw-HTML sinks only accept output from revUI's trusted renderers." },
    messages: { untrusted: `{{sink}} gets HTML that is not trusted renderer output. ${WHY}` },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    let program;
    let strictMermaid;

    function resolve(identifier) {
      for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
      }
      return null;
    }

    function importOf(identifier) {
      const def = resolve(identifier)?.defs[0];
      if (def?.type !== "ImportBinding") return null;
      return { specifier: def.node, source: def.parent.source.value };
    }

    function isStrictMermaidInit(statement, local) {
      const call = statement.type === "ExpressionStatement" ? statement.expression : null;
      if (call?.type !== "CallExpression" || !isMethodCall(call, local, "initialize")) return false;
      const options = call.arguments[0];
      return (
        options?.type === "ObjectExpression" &&
        options.properties.some(
          (p) => p.type === "Property" && keyName(p) === "securityLevel" && p.value.value === "strict",
        )
      );
    }

    // The renderer a call runs: "highlight", "mermaid", or null.
    function rendererOf(call) {
      if (call?.type !== "CallExpression") return null;
      const { callee } = call;
      if (callee.type === "Identifier") {
        const imported = importOf(callee);
        const name =
          imported?.specifier.type === "ImportSpecifier" ? keyName({ key: imported.specifier.imported }) : null;
        return name === "highlight" && HIGHLIGHT_MODULE.test(imported.source) ? "highlight" : null;
      }
      if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier" || propName(callee) !== "render") {
        return null;
      }
      const imported = importOf(callee.object);
      if (imported?.specifier.type !== "ImportDefaultSpecifier" || imported.source !== "mermaid") return null;
      strictMermaid ??= program.body.some((s) => isStrictMermaidInit(s, callee.object.name));
      return strictMermaid ? "mermaid" : null;
    }

    // `renderer(...).then((param) => ...)`: the renderer that resolves into the callback.
    function callbackRenderer(fn) {
      const call = fn.parent;
      if (call?.type !== "CallExpression" || call.arguments[0] !== fn) return null;
      if (call.callee.type !== "MemberExpression" || propName(call.callee) !== "then") return null;
      return rendererOf(call.callee.object);
    }

    function isSvgBinding(pattern, name) {
      return (
        pattern?.type === "ObjectPattern" &&
        pattern.properties.some((p) => p.type === "Property" && keyName(p) === "svg" && p.value.name === name)
      );
    }

    function trusted(node, seen) {
      switch (node?.type) {
        case "Literal":
          return typeof node.value === "string";
        case "TemplateLiteral":
          return node.expressions.length === 0;
        case "ConditionalExpression":
          return trusted(node.consequent, seen) && trusted(node.alternate, seen);
        case "LogicalExpression":
          return trusted(node.left, seen) && trusted(node.right, seen);
        case "AwaitExpression":
          return rendererOf(node.argument) === "highlight";
        case "MemberExpression":
          return (
            propName(node) === "svg" &&
            node.object.type === "AwaitExpression" &&
            rendererOf(node.object.argument) === "mermaid"
          );
        case "Identifier":
          return trustedVariable(resolve(node), seen);
        default:
          return false;
      }
    }

    // A cycle (setHtml(html)) adds nothing untrusted, so a variable already on the path counts as trusted.
    function trustedVariable(variable, seen = new Set()) {
      if (!variable || variable.defs.length !== 1) return false;
      if (seen.has(variable)) return true;
      seen.add(variable);
      const reassigned = variable.references.some((r) => r.isWrite() && !r.init);
      const def = variable.defs[0];
      if (def.type === "Parameter") {
        if (reassigned) return false;
        const fn = def.node;
        const renderer = callbackRenderer(fn);
        if (fn.params[0] === def.name) return renderer === "highlight";
        return renderer === "mermaid" && isSvgBinding(fn.params[0], variable.name);
      }
      if (def.type !== "Variable") return false;
      const { id, init } = def.node;
      if (id.type === "Identifier") {
        return variable.references.every((r) => !r.isWrite() || trusted(r.writeExpr, seen));
      }
      if (reassigned) return false;
      if (id.type === "ObjectPattern") {
        return (
          isSvgBinding(id, variable.name) && init?.type === "AwaitExpression" && rendererOf(init.argument) === "mermaid"
        );
      }
      if (id.type === "ArrayPattern" && id.elements[0] === def.name && isUseState(init)) {
        const initial = init.arguments[0];
        return (!initial || trusted(initial, seen)) && trustedSetter(def.node, id.elements[1], seen);
      }
      return false;
    }

    // Every call of a useState setter must pass trusted HTML; any other use of the setter fails.
    function trustedSetter(declarator, setter, seen) {
      if (!setter) return true;
      if (setter.type !== "Identifier") return false;
      const variable = sourceCode.getDeclaredVariables(declarator).find((v) => v.name === setter.name);
      return variable.references.every((r) => {
        if (r.init) return true;
        const call = r.identifier.parent;
        return (
          call.type === "CallExpression" &&
          call.callee === r.identifier &&
          call.arguments.length === 1 &&
          trusted(call.arguments[0], seen)
        );
      });
    }

    function check(sink, node, value) {
      if (!trusted(value, new Set())) context.report({ node, messageId: "untrusted", data: { sink } });
    }

    return {
      Program(node) {
        program = node;
      },
      JSXAttribute(node) {
        if (node.name.name !== "dangerouslySetInnerHTML") return;
        const object = node.value?.type === "JSXExpressionContainer" ? node.value.expression : null;
        const html =
          object?.type === "ObjectExpression"
            ? object.properties.find((p) => p.type === "Property" && keyName(p) === "__html")?.value
            : null;
        check("dangerouslySetInnerHTML", node, html);
      },
      AssignmentExpression(node) {
        const name = node.left.type === "MemberExpression" ? propName(node.left) : null;
        if (name !== "innerHTML" && name !== "outerHTML") return;
        check(name, node, node.operator === "=" ? node.right : null);
      },
      CallExpression(node) {
        if (node.callee.type !== "MemberExpression") return;
        const name = propName(node.callee);
        if (name === "insertAdjacentHTML") check(name, node, node.arguments[1]);
        if ((name === "write" || name === "writeln") && node.callee.object.name === "document") {
          for (const argument of node.arguments) check(`document.${name}`, node, argument);
        }
      },
    };
  },
};

function keyName(property) {
  return property.key.type === "Identifier" ? property.key.name : property.key.value;
}

function propName(member) {
  if (!member.computed) return member.property.name;
  return member.property.type === "Literal" ? member.property.value : null;
}

function isMethodCall(call, object, method) {
  const { callee } = call;
  return callee.type === "MemberExpression" && callee.object.name === object && propName(callee) === method;
}

function isUseState(init) {
  if (init?.type !== "CallExpression") return false;
  const { callee } = init;
  return callee.type === "Identifier" ? callee.name === "useState" : propName(callee) === "useState";
}

export default {
  meta: { name: "revui" },
  rules: { "no-untrusted-html": noUntrustedHtml },
};
