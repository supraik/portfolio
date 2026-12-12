/**
 * Generates social/icon images into public/ from src/content/site.ts:
 *   og.png (1200×630), apple-touch-icon.png (180×180), favicon.ico (32×32, PNG-in-ICO)
 * Run after changing your name/role:  npm run images
 * Uses the installed Chrome via Playwright (dev dependency).
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { profile } from '../src/content/site.ts';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mono = "ui-monospace,'Cascadia Code',Menlo,Consolas,monospace";
const sans = "system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";

const og = `<!doctype html><html><body style="margin:0">
<div style="width:1200px;height:630px;box-sizing:border-box;padding:80px 96px;background:#0b0e13;color:#e6e9ee;font-family:${sans};display:flex;flex-direction:column;justify-content:space-between;border-top:10px solid #5fd4a4">
  <div style="font:700 34px ${mono};color:#5fd4a4">~/supratik</div>
  <div>
    <div style="font-size:88px;font-weight:800;letter-spacing:-1.5px;line-height:1.05">${esc(profile.name)}</div>
    <div style="font-size:40px;color:#9aa5b4;margin-top:22px">${esc(profile.role)}</div>
  </div>
  <div style="font:28px ${mono};color:#7d8898">github.com/${esc(profile.github.username)}</div>
</div></body></html>`;

const icon = (size) => `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.22)}px;background:#0b0e13;display:grid;place-items:center;font:700 ${Math.round(size * 0.53)}px ${mono};color:#5fd4a4">~/</div>
</body></html>`;

/** Wrap a PNG in a single-image ICO container (supported by all modern browsers). */
function pngToIco(png, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  header.writeUInt8(size, 6);
  header.writeUInt8(size, 7);
  header.writeUInt8(0, 8); // palette
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // planes
  header.writeUInt16LE(32, 12); // bpp
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18); // offset
  return Buffer.concat([header, png]);
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const shot = async (html, w, h, opts = {}) => {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.setContent(html);
    const buf = await page.screenshot({ type: 'png', omitBackground: !!opts.transparent });
    await page.close();
    return buf;
  };
  writeFileSync('public/og.png', await shot(og, 1200, 630));
  writeFileSync('public/apple-touch-icon.png', await shot(icon(180).replace('border-radius:40px', 'border-radius:0'), 180, 180));
  writeFileSync('public/favicon.ico', pngToIco(await shot(icon(32), 32, 32, { transparent: true }), 32));
  console.log('wrote public/og.png, public/apple-touch-icon.png, public/favicon.ico');
} finally {
  await browser.close();
}
