import { execFileSync } from "node:child_process";
import { readdirSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const manifest = JSON.parse(readFileSync("module.json", "utf8"));
const output = resolve("dist", manifest.id + "-" + manifest.version + ".zip");
mkdirSync("dist", { recursive: true });
rmSync(output, { force: true });
execFileSync("zip", ["-X", output, "module.json", ...manifest.esmodules, "scripts/character.mjs", "scripts/pages.mjs", "scripts/transfer.mjs", "scripts/native.mjs", ...manifest.styles,
  "templates/sheet.hbs", "README.md", ...readdirSync("assets").map(f=>"assets/"+f)]);
execFileSync("unzip", ["-t", output], { stdio: "inherit" });
console.log(output);
