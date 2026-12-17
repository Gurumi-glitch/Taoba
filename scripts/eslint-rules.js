// Project ESLint rules that no published plugin has.

const SETTLE_METHODS = new Set(["then", "catch", "finally"]);

/** @param {import("estree").Node & { parent?: import("estree").Node }} node */
function enclosingFunction(node) {
  let at = node.parent;
  while (
    at &&
    !at.type.endsWith("FunctionExpression") &&
    at.type !== "FunctionDeclaration"
  ) {
    at = at.parent;
  }
  return at;
}

/** @param {import("estree").Node & { parent?: import("estree").Node }} fn */
function isSettleCallback(fn) {
  const call = fn.parent;
  return (
    call?.type === "CallExpression" &&
    call.arguments.includes(fn) &&
    call.callee.type === "MemberExpression" &&
    call.callee.property.type === "Identifier" &&
    SETTLE_METHODS.has(call.callee.property.name)
  );
}

/** @param {import("estree").Pattern | import("estree").Expression} target */
function rootName(target) {
  let at = target;
  while (at.type === "MemberExpression") at = at.object;
  return at.type === "Identifier" ? at.name : null;
}

/** @param {import("estree").Node} node */
function isBindableDefault(node) {
  return (
    node.type === "AssignmentPattern" &&
    node.right.type === "CallExpression" &&
    node.right.callee.type === "Identifier" &&
    node.right.callee.name === "$bindable"
  );
}

/** @type {import("eslint").Rule.RuleModule} */
const noBindableWriteAfterAwait = {
  meta: {
    type: "problem",
    messages: {
      late: "The component can be gone when this await or callback returns, and the write still reaches the parent through bind:. Keep the async action and its state in an owner that outlives the component, as ReportForm does.",
    },
    schema: [],
  },
  create(context) {
    /** @type {Set<import("eslint").Scope.Variable>} */
    const bindables = new Set();
    /** @type {Map<import("estree").Node, number>} */
    const firstAwaitEnd = new Map();

    /** @param {import("estree").Node} node @param {string} name */
    function resolve(node, name) {
      let scope = context.sourceCode.getScope(node);
      while (scope) {
        const found = scope.set.get(name);
        if (found) return found;
        scope = scope.upper;
      }
      return null;
    }

    /** @param {import("estree").Node & { parent?: import("estree").Node }} node */
    function isLate(node) {
      const fn = enclosingFunction(node);
      if (!fn) return false;
      if (isSettleCallback(fn)) return true;
      const awaited = firstAwaitEnd.get(fn);
      return awaited !== undefined && awaited <= (node.range?.[1] ?? 0);
    }

    /** @param {import("estree").Node} node @param {import("estree").Pattern | import("estree").Expression} target */
    function check(node, target) {
      const name = rootName(target);
      if (name === null) return;
      const variable = resolve(node, name);
      if (variable && bindables.has(variable) && isLate(node)) {
        context.report({ node, messageId: "late" });
      }
    }

    return {
      VariableDeclarator(node) {
        const init = node.init;
        if (init?.type !== "CallExpression") return;
        if (init.callee.type !== "Identifier" || init.callee.name !== "$props")
          return;
        if (node.id.type !== "ObjectPattern") return;
        const names = new Set(
          node.id.properties.flatMap((p) =>
            p.type === "Property" &&
            isBindableDefault(p.value) &&
            p.value.type === "AssignmentPattern" &&
            p.value.left.type === "Identifier"
              ? [p.value.left.name]
              : [],
          ),
        );
        for (const variable of context.sourceCode.getDeclaredVariables(node)) {
          if (names.has(variable.name)) bindables.add(variable);
        }
      },
      AwaitExpression(node) {
        const fn = enclosingFunction(node);
        if (fn && !firstAwaitEnd.has(fn))
          firstAwaitEnd.set(fn, node.range?.[1] ?? 0);
      },
      "AssignmentExpression:exit"(node) {
        check(node, node.left);
      },
      "UpdateExpression:exit"(node) {
        check(node, node.argument);
      },
    };
  },
};

export default {
  rules: { "no-bindable-write-after-await": noBindableWriteAfterAwait },
};
