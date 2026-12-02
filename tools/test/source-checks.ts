import { parseSync, Visitor, type Program, type Expression } from "oxc-parser";

import { messagesJa } from "../../apps/kumibase/src/i18n/messages-ja.ts";

const japanese = /[ぁ-んァ-ヶ一-龠]/u;
function parse(file: string, code: string): Program {
  const result = parseSync(file, code);
  if (result.errors.length) throw new Error(`${file}: ${result.errors.map((error) => error.message).join("; ")}`);
  return result.program;
}

function calleeName(expression: Expression): string {
  if (expression.type === "Identifier") return expression.name;
  if (expression.type === "ThisExpression") return "this";
  if (expression.type === "MemberExpression" && !expression.computed && expression.property.type === "Identifier")
    return `${calleeName(expression.object)}.${expression.property.name}`;
  return "";
}

export function auditActions(file: string, code: string): Set<string> {
  const actions = new Set<string>();
  let auditDepth = 0;
  const isAuditCall = (callee: Expression) => /(AuditAction\.of|\.event|\.changed|\.revised)$/.test(calleeName(callee));
  new Visitor({
    CallExpression(node) {
      if (isAuditCall(node.callee)) auditDepth++;
    },
    "CallExpression:exit"(node) {
      if (isAuditCall(node.callee)) auditDepth--;
    },
    Literal(node) {
      if (auditDepth && typeof node.value === "string" && /^[a-z_]+\.[a-z_]+$/.test(node.value))
        actions.add(node.value);
    },
  }).visit(parse(file, code));
  return actions;
}

export function translationViolations(file: string, code: string): string[] {
  const failures: string[] = [],
    keyStarts = new Set<number>();
  let functionDepth = 0;
  const enterFunction = () => {
    functionDepth++;
  };
  const exitFunction = () => {
    functionDepth--;
  };
  const checkLiteral = (text: string, start: number) => {
    if (!japanese.test(text) || keyStarts.has(start)) return;
    if (file.endsWith("/i18n.ts") && text === "kumibase — 勤怠と労務") return;
    failures.push(`${file}: untranslated ${text}`);
  };
  new Visitor({
    FunctionDeclaration: enterFunction,
    "FunctionDeclaration:exit": exitFunction,
    FunctionExpression: enterFunction,
    "FunctionExpression:exit": exitFunction,
    ArrowFunctionExpression: enterFunction,
    "ArrowFunctionExpression:exit": exitFunction,
    ImportDeclaration(node) {
      if (["i18next", "react-i18next"].includes(node.source.value) && !file.endsWith("/i18n.ts"))
        failures.push(`${file}: import translations through the application adapter`);
    },
    CallExpression(node) {
      if (node.callee.type !== "Identifier" || node.callee.name !== "t") return;
      const key = node.arguments[0];
      const text =
        key?.type === "Literal" && typeof key.value === "string"
          ? key.value
          : key?.type === "TemplateLiteral" && !key.expressions.length
            ? key.quasis[0]?.value.cooked
            : undefined;
      if (typeof text !== "string" || !japanese.test(text) || !key) return;
      keyStarts.add(key.start);
      if (!functionDepth) failures.push(`${file}: translation frozen at module load: ${text}`);
      if (!Object.hasOwn(messagesJa, text)) failures.push(`${file}: missing ${text}`);
    },
    Literal(node) {
      if (typeof node.value === "string") checkLiteral(node.value, node.start);
    },
    TemplateLiteral(node) {
      if (!node.expressions.length) checkLiteral(node.quasis[0]?.value.cooked ?? "", node.start);
    },
    JSXText(node) {
      checkLiteral(node.value, node.start);
    },
  }).visit(parse(file, code));
  return failures;
}
