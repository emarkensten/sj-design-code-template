#!/usr/bin/env node
// Delningen: det som syns när prototypens länk delas i Teams, Slack, LinkedIn, iMessage,
// WhatsApp eller ett mejl, och ikonerna på hemskärmen.
//
//   npm run delning                      gör delningsbilden ur delning.json (public/og.png) och
//                                        kontrollerar den mot dev-servern om den kör
//   npm run delning -- --ikoner          gör också om ikonerna (favicon.ico, icon.svg, iPhone, Android)
//   npm run delning -- --url <adress>    kontrollerar den publicerade länken
//
// Förhandsvisningarna (hel, kvadrat som i WhatsApp och iMessage, liten som en rad i Slack)
// sparas i screenshots/delning/. Lägg dem i chatten när du visar resultatet.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { findOwnDevServer, launchBrowser } from "./lib/browser.mjs";
import { checkShare, printShare } from "./lib/share-check.mjs";

const argv = process.argv.slice(2);
const urlIndex = argv.indexOf("--url");
const url = urlIndex >= 0 ? argv[urlIndex + 1] : null;

// SJ:s logga (samma som @sj-ab/component-library.ui.logo, viewBox 0 0 96 64).
const LOGO =
  "M63.083 22.232c-1.019 6.914-7.292 7.221-11.49 6.994-.296-.015-.607-.067-.857-.096-.393-.046-.424-.482-.084-.626.852-.363 5.057-2.582 5.515-7.279.094-.968.09-2.318.09-2.58V.501h6.941v18.39c0 2.145-.06 2.947-.115 3.34zM55.4 41.565c.287-7.09 6.249-11.973 15.473-11.973h24.791c.342 0 .428.211.234.566-.902 1.674-3.808 6.496-7.407 6.496h-14.43c-7.972 0-13.312 4.235-14.839 8.588-.277.795-1.062 2.685-2.197 2.685-1.551 0-1.8-2.044-1.625-6.362zm-14.798 0c.173 4.318-.072 6.362-1.627 6.362-1.135 0-1.917-1.89-2.195-2.685-1.53-4.353-6.868-8.588-14.838-8.588H7.509c-3.597 0-6.507-4.822-7.409-6.496-.191-.355-.106-.566.236-.566h24.792c9.223 0 15.187 4.883 15.474 11.973zM48 56.25c5.191 0 10.403-2.671 12.584-5.584 2.703-3.613 3.192-10.175 15.294-10.175h10.685c.342 0 .43.216.236.568-.902 1.675-4.225 7.019-7.825 7.019h-4.972c-2.685 0-3.311 1.791-4.602 3.899C65.6 59.137 58.1 64 48 64c-10.099 0-17.6-4.864-21.4-12.023-1.29-2.108-1.918-3.9-4.602-3.9h-4.973c-3.599 0-6.923-5.343-7.825-7.018-.19-.352-.106-.568.235-.568h10.687c12.102 0 12.59 6.562 15.294 10.175C37.596 53.579 42.81 56.25 48 56.25zm2.474-54.857v4.425s-3.597-1.7-6.315-1.7c-2.71 0-4.76.94-4.76 2.885 0 2.416 4.615 3.554 6.311 4.129 1.696.574 6.713 2.726 6.713 7.103 0 4.643-2.618 8.902-11.696 8.902-4.78 0-7.512-1.444-7.512-1.444v-4.377c1.58.578 5.129 1.445 6.957 1.445 3.11 0 4.986-.655 4.986-2.613 0-2.484-4.875-3.8-6.756-4.554-1.883-.756-6.205-2.541-6.205-7.62C32.198 2.316 37.406 0 43.606 0c4.212 0 6.87 1.393 6.87 1.393z";

const share = {
  name: "SJ prototyp",
  description: "En klickbar prototyp byggd med SJ:s designsystem.",
  color: "#00AB3B",
  ...(existsSync("delning.json") ? JSON.parse(readFileSync("delning.json", "utf8")) : {}),
};
if (!/^#[0-9a-f]{6}$/i.test(share.color)) share.color = "#00AB3B";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const logo = (fill) => `<svg viewBox="0 0 96 64" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" fill="${fill}" d="${LOGO}"/></svg>`;

if (!url) {
  if (share.name === "SJ prototyp") console.log("! delning.json har fortfarande mallens namn. Byt till prototypens namn och en mening om vad den gör.");
  const browser = await launchBrowser();
  try {
    await makeImage(browser);
    if (argv.includes("--ikoner") || !existsSync("public/favicon.ico") || !existsSync("public/icon.svg")) await makeIcons(browser);
  } finally {
    await browser.close();
  }
}

const base = (url ?? findOwnDevServer())?.replace(/\/$/, "");
const running = url || (base && (await fetch(base, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false)));
if (!running) {
  console.log("\nStarta npm run dev och kör npm run delning igen för att kontrollera taggarna.");
  process.exit(0);
}
const published = Boolean(url) && !/\/\/(localhost|127\.0\.0\.1)/.test(base);
let passed = true;
try {
  const result = await checkShare(base, { published });
  passed = printShare(result, `Delning på ${base}`);
  await previews(base, published);
} catch (error) {
  console.log(`\nKunde inte kontrollera ${base} (${error.message}). Kör npm run dev först.`);
  passed = false;
}
if (published) console.log("Prova också länken i LinkedIn Post Inspector: https://www.linkedin.com/post-inspector/");
process.exit(passed ? 0 : 1);

/** Delningsbilden 1200×630: SJ:s logga, prototypens namn och beskrivning, allt i mittkvadraten. */
async function makeImage(browser) {
  const len = share.name.length;
  const size = len <= 18 ? 76 : len <= 30 ? 64 : 54;
  const html = `<!doctype html><html><head><style>
@font-face{font-family:"SJ Sans";font-weight:400;src:url("https://www.sj.se/fonts/sj-sans-regular.woff2") format("woff2")}
@font-face{font-family:"SJ Sans";font-weight:700;src:url("https://www.sj.se/fonts/sj-sans-bold.woff2") format("woff2")}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;background:${share.color};color:#fff;font-family:"SJ Sans",system-ui,sans-serif;display:flex;align-items:center;justify-content:center;overflow:hidden}
main{width:620px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:28px}
svg{width:132px;height:88px}
h1{font-size:${size}px;line-height:1.08;font-weight:700;letter-spacing:-0.01em}
p{font-size:30px;line-height:1.3;opacity:.95}
</style></head><body><main>${logo("#fff")}<h1>${esc(share.name)}</h1><p>${esc(share.description)}</p></main></body></html>`;
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const fontOk = await page.evaluate(() => document.fonts.check('700 40px "SJ Sans"'));
  if (!fontOk) console.log("! SJ Sans gick inte att hämta från sj.se. Bilden fick ett reservtypsnitt.");
  const tooTall = await page.evaluate(() => document.querySelector("main").getBoundingClientRect().height > 600);
  if (tooTall) console.log("! Namnet och beskrivningen får inte plats. Korta beskrivningen i delning.json.");
  mkdirSync("public", { recursive: true });
  writeFileSync("public/og.png", await page.screenshot({ type: "png" }));
  await page.close();
  console.log(`Skrev public/og.png (${Math.round(readFileSync("public/og.png").length / 1024)} kB).`);
}

/** Ikonerna: favicon.ico (16, 32, 48), icon.svg, iPhone (180, utan rundade hörn) och Android. */
async function makeIcons(browser) {
  const svg = (radius, scale) =>
    `<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="512" rx="${radius}" fill="${share.color}"/><g transform="translate(${256 - 48 * scale} ${256 - 32 * scale}) scale(${scale})"><path fill-rule="evenodd" clip-rule="evenodd" fill="#fff" d="${LOGO}"/></g></svg>`;
  writeFileSync("public/icon.svg", svg(112, 3.4));
  const render = async (markup, px, transparent) => {
    const page = await browser.newPage({ viewport: { width: px, height: px } });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${px}px;height:${px}px}</style>${markup}`);
    const png = await page.screenshot({ type: "png", omitBackground: transparent });
    await page.close();
    return png;
  };
  writeFileSync("public/apple-touch-icon.png", await render(svg(0, 3.0), 180, false));
  writeFileSync("public/icon-192.png", await render(svg(0, 3.4), 192, false));
  writeFileSync("public/icon-512.png", await render(svg(0, 3.4), 512, false));
  // Android klipper maskable-ikoner till en cirkel: märket inom den mittersta 80 %.
  writeFileSync("public/icon-maskable-512.png", await render(svg(0, 2.5), 512, false));
  const small = [];
  for (const px of [16, 32, 48]) small.push([px, await render(svg(96, 4.0), px, true)]);
  writeFileSync("public/favicon.ico", ico(small));
  console.log("Skrev public/favicon.ico, icon.svg, apple-touch-icon.png, icon-192.png, icon-512.png och icon-maskable-512.png.");
}

/** En .ico med PNG-bilder i (stöds av alla webbläsare sedan Windows Vista). */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(([px, png], i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(px >= 256 ? 0 : px, at);
    header.writeUInt8(px >= 256 ? 0 : px, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(([, png]) => png)]);
}

/** Bilden som den ser ut i förhandsvisningarna. */
async function previews(base, published) {
  const html = await (await fetch(`${base}/`, { headers: { "user-agent": "Slackbot-LinkExpanding 1.0" } })).text();
  const image = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html)?.[1]?.replace(/&amp;/g, "&");
  if (!image) return;
  const src = published ? image : new URL(new URL(image, base).pathname, base).href;
  const browser = await launchBrowser();
  try {
    mkdirSync("screenshots/delning", { recursive: true });
    const shot = async (file, w, h, css) => {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.setContent(`<style>*{margin:0}body{overflow:hidden}img{display:block;${css}}</style><img src="${src}">`, { waitUntil: "networkidle" });
      await page.screenshot({ path: `screenshots/delning/${file}` });
      await page.close();
    };
    await shot("hel.png", 1200, 630, "width:1200px;height:630px");
    await shot("kvadrat.png", 300, 300, "height:300px;width:auto;margin-left:-135.7px");
    await shot("liten.png", 400, 210, "width:400px;height:210px");
    console.log("\nBilder: screenshots/delning/hel.png, kvadrat.png (WhatsApp, iMessage) och liten.png. Titta på dem.");
  } finally {
    await browser.close();
  }
}
