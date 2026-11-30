import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(process.cwd(), "src");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return walk(path);
    return entry.endsWith(".ts") || entry.endsWith(".tsx") ? [path] : [];
  });
}

function codeOnly(text: string) {
  return text.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join("\n");
}

describe("server-side fetch options the edge runtime accepts", () => {
  it("never asks for the redirect mode workerd refuses to run", () => {
    const offenders = walk(ROOT)
      .filter((f) => /redirect:\s*["']error["']/.test(codeOnly(readFileSync(f, "utf8"))))
      .map((f) => relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});
