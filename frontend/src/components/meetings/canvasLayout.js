import { ids } from '../../config/teachingTools/catalog.js';

export function toolSize(id) {
  if (id === ids.coordinates) return {width:42,height:52};
  if (id === ids.algebra || id === ids.balance) return {width:54,height:42};
  if (id === ids.decodable || id === ids.sentence || id === ids.placeValue) return {width:70,height:43};
  if ([ids.wordChain,ids.heart,ids.syllables,ids.morphology,ids.blending,ids.dictation].includes(id)) return {width:64,height:42};
  if (id === ids.labels) return { width: 58, height: 48 };
  if (id === ids.line) return { width: 58, height: 18 };
  if (id === ids.frames || id === ids.arrays || id === ids.wordBuilder) return { width: 50, height: 37 };
  if (id === ids.clock) return { width: 32, height: 44 };
  if (id === ids.timer) return { width: 24, height: 28 };
  if (id === ids.pegs) return { width: 30, height: 43 };
  if (id === ids.sounds) return { width: 64, height: 42 };
  if (id === ids.fractions) return { width: 30, height: 12 };
  return { width: 42, height: 34 };
}

// Try actual vacant space before an offset fallback. Never hide a new object off-canvas.
export function placeObject(items, size, point) {
  const clamp = (n, max) => Math.max(0, Math.min(max, n));
  if (point) return { ...size, x: clamp(point.x, 100-size.width), y: clamp(point.y,100-size.height) };
  for (let y=3;y+size.height<=98;y+=5) for(let x=3;x+size.width<=98;x+=5) {
    if (items.every(({payload:p})=>x+size.width+2<=p.x || p.x+p.width+2<=x || y+size.height+2<=p.y || p.y+(p.height||30)+2<=y)) return {...size,x,y};
  }
  return {...size,x:clamp(3+items.length*3,100-size.width),y:clamp(3+items.length*3,100-size.height)};
}

export const geometryOf = p => ({x:p.x,y:p.y,width:p.width,...(p.height!==undefined?{height:p.height}:{}),...(p.layer!==undefined?{layer:p.layer}:{}),...(p.locked!==undefined?{locked:p.locked}:{}),...(p.groupId!==undefined?{groupId:p.groupId}:{})});
