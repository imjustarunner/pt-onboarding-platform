import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

// Evaluate the actual service/controller source with narrow dependency stubs.
// This does not pretend to be a MySQL or middleware integration environment.
export async function loadSource(url, dependencies) {
  const context = vm.createContext({ console, Buffer, URL, Date, JSON, Number, String, Boolean, Map, Set, Error, Object, Array, Math, RegExp, structuredClone, process, crypto: globalThis.crypto });
  const module = new vm.SourceTextModule(await readFile(url, 'utf8'), { identifier: url.href, context, initializeImportMeta(meta) { meta.url = url.href; } });
  await module.link(async name => {
    if (!(name in dependencies)) throw new Error(`Missing test dependency ${name}`);
    const exports = dependencies[name];
    return new vm.SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context });
  });
  await module.evaluate(); return module.namespace;
}
