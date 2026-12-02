// Renders an announcement image (sv + en) from an HTML mock.
//
//   NODE_PATH=<dir with playwright>/node_modules node render.cjs <mock.cjs> <outdir>
//
// <mock.cjs> exports { slug, html(lang) } -- html(lang) returns a full HTML page whose
// outer element has class "bg". Output: <outdir>/<slug>-sv.png and <slug>-en.png, 480 px
// wide at 2x (960 px), transparent outside the rounded card -- the email's column width.
const path = require("path");
const { chromium } = require("playwright");
const [mockPath, out] = process.argv.slice(2);
if (!mockPath || !out) { console.error("usage: render.cjs <mock.cjs> <outdir>"); process.exit(1); }
const mock = require(path.resolve(mockPath));
(async () => {
  const b = await chromium.launch();
  for (const lang of ["sv", "en"]) {
    const p = await b.newPage({ viewport: { width: 480, height: 400 }, deviceScaleFactor: 2 });
    await p.setContent(mock.html(lang), { waitUntil: "load" });
    const el = await p.$(".bg");
    if (!el) throw new Error("mock has no .bg element");
    const file = path.join(out, `${mock.slug}-${lang}.png`);
    await el.screenshot({ path: file, omitBackground: true });
    console.log(file);
  }
  await b.close();
})();
