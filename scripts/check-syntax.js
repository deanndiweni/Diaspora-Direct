import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else if (path.endsWith(".js")) files.push(path);
  }
  return files;
}

const files = [...walk("api"), ...walk("tests"), "scripts/check-syntax.js"];
let failed = false;
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    failed = true;
    process.stderr.write(result.stderr || `${file} failed syntax check\n`);
  }
}
if (failed) process.exit(1);
console.log(`Checked ${files.length} JavaScript files`);
