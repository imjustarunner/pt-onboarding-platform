/** Builds a self-contained file:// review from the application Vue components. */
import { build } from 'vite';
import vue from '@vitejs/plugin-vue';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputFile = process.env.PLOTLINE_REVIEW_OUTPUT || path.join(frontend, 'review-output', 'PlotLine-Training-Review.html');
const stub = path.join(frontend, 'scripts/plotline-review/httpStub.js');
const result = await build({
  configFile: false, root: frontend, publicDir: path.join(frontend, 'public'), logLevel: 'warn',
  plugins: [{ name: 'review-no-live-transport', enforce: 'pre', resolveId(id) { if (/services\/api(?:\.js)?$/.test(id)) return stub; } }, vue()],
  build: { write: false, copyPublicDir: false, minify: 'esbuild', cssCodeSplit: false, assetsInlineLimit: 3000000,
    rollupOptions: { input: path.join(frontend, 'scripts/plotline-review/entry.js'), output: { format: 'iife', name: 'PlotLineTrainingReview', inlineDynamicImports: true, entryFileNames: 'review.js', assetFileNames: '[name][extname]' } } }
});
const bundle = Array.isArray(result) ? result[0] : result;
let js = bundle.output.filter(o => o.type === 'chunk').map(o => o.code).join('\n');
let css = bundle.output.filter(o => o.type === 'asset' && o.fileName.endsWith('.css')).map(o => o.source).join('\n');
const mime = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2'};
const embeddedAssets = [];
const scriptAssets = [];
const assetBindings = [];
const matches = new Set((js + '\n' + css).match(/\/assets\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|svg|ttf|woff2)/g) || []);
for (const url of matches) {
  const filename = path.join(frontend, 'public', url);
  const bytes = await fs.readFile(filename);
  const data = `data:${mime[path.extname(filename)]};base64,${bytes.toString('base64')}`;
  // A course cover may also appear inside its package. Store each JS asset once.
  const literal = JSON.stringify(url);
  let scriptIndex;
  if (js.includes(literal)) {
    scriptIndex = scriptAssets.push(data) - 1;
    js = js.split(literal).join(`__plotlineReviewAssets[${scriptIndex}]`);
  }
  if (/\.(?:png|jpe?g|webp|svg)$/.test(url)) {
    if (scriptIndex === undefined) scriptIndex = scriptAssets.push(data) - 1;
    assetBindings.push(`[${JSON.stringify(url)},__plotlineReviewAssets[${scriptIndex}]]`);
  }
  // Preserve URLs inside HTML strings and CSS, where an expression is not valid.
  js = js.split(url).join(data); css = css.split(url).join(data);
  embeddedAssets.push({url,bytes:bytes.length});
}
if (scriptAssets.length) js = `const __plotlineReviewAssets=${JSON.stringify(scriptAssets)};\nglobalThis.__plotlineReviewAssetMap=Object.fromEntries([${assetBindings.join(',')}]);\n${js}`;
js = js.replace(/<\/script/gi, '<\\/script');
css = css.replace(/<\/style/gi, '<\\/style');
const html = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer"><title>PlotLine · Employee Learning Review</title><style>${css}</style></head><body><div id="app"></div><noscript>This interactive review needs JavaScript enabled.</noscript><script>${js}</script></body></html>`;
await fs.mkdir(path.dirname(outputFile), {recursive:true});
await fs.writeFile(outputFile, html);
await fs.writeFile(path.join(path.dirname(outputFile), 'review-build.json'), JSON.stringify({output:path.basename(outputFile),byteSize:Buffer.byteLength(html),selfContained:true,framework:'Vue 3',embeddedAssets,connectedToLiveAPI:false},null,2));
console.log(`Built ${path.basename(outputFile)} (${Buffer.byteLength(html)} bytes). Embedded ${embeddedAssets.length} brand/media/font assets.`);
