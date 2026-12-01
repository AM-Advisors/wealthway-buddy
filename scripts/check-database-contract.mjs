import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

function parse(file) {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, false,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}
function member(type, name) {
  return type.members.find((m) => m.name?.text === name)?.type;
}
const schema = parse("src/integrations/supabase/types.ts").statements.find((s) => s.name?.text === "Database");
const pub = member(schema.type, "public");
const relations = new Map();
for (const group of ["Tables", "Views"]) {
  for (const item of member(pub, group).members) {
    relations.set(item.name.text, new Set(member(item.type, "Row").members.map((m) => m.name.text)));
  }
}
const functions = new Set(member(pub, "Functions").members.map((m) => m.name.text));
const filters = new Set(["eq","neq","gt","gte","lt","lte","in","is","like","ilike","order","not","filter","contains","overlaps"]);
let failures = 0;
function scan(file) {
  const src = parse(file);
  function error(node, text) {
    const line = src.getLineAndCharacterOfPosition(node.getStart(src)).line + 1;
    console.error(file + ":" + line + " " + text);
    failures++;
  }
  function walk(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) {
        if (name === "rpc" && !functions.has(arg.text)) error(node, "Unknown public function " + arg.text);
        if (name === "from" && !node.expression.expression.getText(src).endsWith(".storage") && !relations.has(arg.text))
          error(node, "Unknown public relation " + arg.text);
        if (name === "select" || filters.has(name)) {
          let receiver = node.expression.expression;
          while (ts.isCallExpression(receiver) && ts.isPropertyAccessExpression(receiver.expression)) {
            if (receiver.expression.name.text === "from") {
              const table = receiver.arguments[0];
              const cols = table && ts.isStringLiteralLike(table) && relations.get(table.text);
              if (!cols) break;
              // Nested joins, JSON paths and related-table order clauses need relation-aware parsing.
              if (!node.arguments.slice(1).some((a) => /(?:referencedTable|foreignTable)/.test(a.getText(src)))) {
                const fields = name === "select" ? (/^[\w,:*\s]+$/.test(arg.text) ? arg.text.split(",") : []) : [arg.text];
                for (const field of fields) {
                  const col = field.trim().split(":").pop();
                  if (/^\w+$/.test(col) && !cols.has(col)) error(arg, table.text + "." + col);
                }
              }
              break;
            }
            receiver = receiver.expression.expression;
          }
        }
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(src);
}
function visit(dir) {
  for (const item of readdirSync(dir, {withFileTypes:true})) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) visit(file);
    else if (/\.tsx?$/.test(file) && !/\.test\.|\.gen\.ts$/.test(file)) scan(file);
  }
}
visit("src");
if (failures) process.exitCode = 1;
else console.log("Literal application queries match the generated public database types.");
