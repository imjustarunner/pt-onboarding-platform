import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
const out=new URL('../dist-auricwell-mobile/',import.meta.url);
const html=await readFile(new URL('mobile.html',out),'utf8');
await writeFile(new URL('index.html',out),html.replace(/<link rel="manifest"[^>]*>/,'').replace(/<link rel="apple-touch-icon"[^>]*>/,''));
await mkdir(new URL('auricwell/',out),{recursive:true});
for(const name of ['logo.png','mark.svg','mark.png'])await copyFile(new URL(`../public/auricwell/${name}`,import.meta.url),new URL(`auricwell/${name}`,out));

for (const path of [
  'assets/conversa/mark.svg',
  'assets/outlign/icon.svg',
  'email-signatures/staff-html/nlu-plus-one-mark.png',
]) {
  const destination = new URL(path, out);
  await mkdir(new URL('.', destination), { recursive: true });
  await copyFile(new URL(`../public/${path}`, import.meta.url), destination);
}
