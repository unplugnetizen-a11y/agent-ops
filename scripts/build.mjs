import { cp, mkdir, rm } from "node:fs/promises";

const PUBLIC_FILES = ["index.html", "styles.css", "app.js"];
const LIB_FILES = ["config.js", "stats.js"];

await rm("dist", { recursive: true, force: true });
await mkdir("dist/lib", { recursive: true });

for (const file of PUBLIC_FILES) {
  await cp(file, `dist/${file}`);
}
for (const file of LIB_FILES) {
  await cp(`lib/${file}`, `dist/lib/${file}`);
}

console.log(`dist gebaut: ${PUBLIC_FILES.length + LIB_FILES.length} Dateien`);
