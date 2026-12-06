import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
// Execute current module source; only declared boundaries are stubbed. Unknown
// calls fail the test, and neither a DB connector nor a network client loads.
export async function loadSource(path, overrides={}) {
  const source=await readFile(new URL(`../../src/${path}`,import.meta.url),'utf8');
  const context=vm.createContext({console:{warn(){},log(){},error(){}},URL,Buffer,setTimeout,clearTimeout,AbortSignal,process:{env:{}},fetch:()=>{throw Error('Network forbidden')}});
  const names=new Map();
  for(const match of source.matchAll(/\bimport\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const [,clause,spec]=match,exports=new Set(names.get(spec)||[]);const named=clause.match(/\{([^}]+)\}/);
    if(named)for(const field of named[1].split(',')){const n=field.trim().split(/\s+as\s+/)[0];if(n)exports.add(n);}
    if(!clause.trim().startsWith('{')&&!clause.trim().startsWith('*'))exports.add('default');names.set(spec,exports);
  }
  const modules=new Map();
  function stub(spec){if(modules.has(spec))return modules.get(spec);const supplied=overrides[spec]||{};
    const exports=[...new Set([...(names.get(spec)||[]),...Object.keys(supplied)])];
    const m=new vm.SyntheticModule(exports,function(){for(const n of exports)this.setExport(n,Object.hasOwn(supplied,n)?supplied[n]:(()=>{throw new Error(`Unexpected boundary ${spec}:${n}`)}));},{context,identifier:spec});modules.set(spec,m);return m;}
  const root=new vm.SourceTextModule(source,{context,identifier:path,importModuleDynamically:async spec=>{const m=stub(spec);if(m.status==='unlinked')await m.link(()=>{throw Error('Unexpected nested import')});if(m.status==='linked')await m.evaluate();return m;}});
  await root.link(spec=>stub(spec));await root.evaluate();return root.namespace;
}
export const plain=value=>JSON.parse(JSON.stringify(value));
