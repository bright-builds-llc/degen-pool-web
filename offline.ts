import { mkdir, readFile, writeFile } from "node:fs/promises";
const base = "dist";
let html = await readFile(`${base}/index.html`, "utf8");
for (const match of html.matchAll(
  /<(script|link)[^>]*?(?:src|href)="(\/assets\/[^"]+)"[^>]*>(?:<\/script>)?/g,
)) {
  const body = await readFile(base + match[2], "utf8");
  html = html.replace(match[0], () =>
    match[1] === "script" ? `<script type="module">${body}</script>` : `<style>${body}</style>`,
  );
}
await mkdir("output", { recursive: true });
await writeFile("output/Degen-Pool.html", html);
