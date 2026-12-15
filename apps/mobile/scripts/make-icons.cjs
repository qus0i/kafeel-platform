/**
 * Draws the app icons in assets/ from the Kafeel mark (the same path as
 * src/components/logo.tsx). Run after changing the mark or the brand colour:
 *   node apps/mobile/scripts/make-icons.cjs
 * Needs Playwright with Chromium (a dev machine or CI image that has it).
 */
const path = require("node:path");
const { chromium } = require("playwright");

const PRIMARY = "#0F5B52";
const BACKGROUND = "#F7F5F0";
const out = path.join(__dirname, "..", "assets");

function mark(color) {
  return `
    <path d="M24 86V46a26 26 0 0 1 52 0v40" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"/>
    <circle cx="50" cy="51" r="8" fill="${color}"/>
    <path d="M36 86a14 14 0 0 1 28 0" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"/>`;
}

/** `scale`: share of the canvas the 100×100 mark takes, centred (optically nudged up a little). */
function svg(size, { bg, color, scale }) {
  const s = (size * scale) / 100;
  const off = (size - 100 * s) / 2;
  const rect = bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${rect}
    <g transform="translate(${off} ${off - size * 0.02}) scale(${s})">${mark(color)}</g></svg>`;
}

const FILES = [
  // iOS + store icon: no transparency.
  ["icon.png", 1024, { bg: PRIMARY, color: "#FFFFFF", scale: 0.62 }, false],
  // Android adaptive icon: the mark must stay inside the 66% safe circle.
  ["android-icon-foreground.png", 512, { color: "#FFFFFF", scale: 0.44 }, true],
  ["android-icon-background.png", 512, { bg: PRIMARY, color: "transparent", scale: 0 }, false],
  ["android-icon-monochrome.png", 432, { color: "#FFFFFF", scale: 0.44 }, true],
  ["splash-icon.png", 1024, { color: PRIMARY, scale: 0.9 }, true],
  ["favicon.png", 48, { bg: PRIMARY, color: "#FFFFFF", scale: 0.66 }, false],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, size, opts, transparent] of FILES) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg(size, opts)}</body></html>`,
    );
    await page
      .locator("svg")
      .screenshot({ path: path.join(out, name), omitBackground: transparent });
    console.log("wrote", name);
  }
  await browser.close();
  console.log(`splash background colour: ${BACKGROUND}`);
})();
