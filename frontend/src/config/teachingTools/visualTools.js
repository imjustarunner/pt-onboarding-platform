import { ids } from './catalog.js';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const requireHost=host=>{if(!host)fail('Only the tutor can configure this activity.',403);};
const integer=(n,min,max)=>{if(!Number.isInteger(n)||n<min||n>max)fail('Choose a value within the activity range.');return n;};
const colors=['#287b85','#edb657'];
export function createVisualTool(base){
  switch(base.toolId){
    case ids.frames:return {...base,rows:2,cols:5,cells:Array(10).fill(null),colors:[...colors],showTotal:true};
    case ids.arrays:return {...base,rows:3,cols:4,cells:Array(12).fill(null),colors:[...colors],showTotal:true};
    case ids.clock:return {...base,minutes:190,showDigital:false,showMinuteLabels:true};
    case ids.wordBuilder:return {...base,tiles:['sh','i','p','ch','a','t'],slots:Array(6).fill(null),prompt:'Build a word',showPrompt:true};
  }
}
export function visualToolAction(s,a,c,host){
  if([ids.frames,ids.arrays].includes(s.toolId)){
    if(a==='gridSettings'){
      requireHost(host);
      const rows=integer(c.rows,1,s.toolId===ids.frames?2:10),cols=integer(c.cols,s.toolId===ids.frames?5:1,s.toolId===ids.frames?5:12);
      const old=s.cells; const oldRows=s.rows,oldCols=s.cols;
      s.rows=rows;s.cols=cols;s.cells=Array.from({length:rows*cols},(_,i)=>{const r=Math.floor(i/cols),col=i%cols;return r<oldRows&&col<oldCols?old[r*oldCols+col]:null;});
      s.showTotal=c.showTotal===true;
    }else if(a==='paintCells'){
      if(!Array.isArray(c.cells)||!c.cells.length||c.cells.length>120||new Set(c.cells).size!==c.cells.length)fail('Choose one or more grid cells.');
      if(![0,1,null].includes(c.color))fail('Choose a counter color.');
      c.cells.forEach(i=>{s.cells[integer(i,0,s.cells.length-1)]=c.color;});
    }else if(a==='moveGridCounter'){
      const from=integer(c.from,0,s.cells.length-1),to=integer(c.to,0,s.cells.length-1);
      if(s.cells[from]===null)fail('Choose a filled cell.');
      [s.cells[from],s.cells[to]]=[s.cells[to],s.cells[from]];
    }else if(a==='clearGrid') {requireHost(host);s.cells.fill(null);}
    else fail('Unknown grid action.');
  }else if(s.toolId===ids.clock){
    if(a==='clockTime')s.minutes=integer(c.minutes,0,719);
    else if(a==='clockSettings'){requireHost(host);s.showDigital=c.showDigital===true;s.showMinuteLabels=c.showMinuteLabels===true;}
    else fail('Unknown clock action.');
  }else if(s.toolId===ids.wordBuilder){
    if(a==='wordTiles'){
      requireHost(host);
      if(!Array.isArray(c.tiles)||c.tiles.length<1||c.tiles.length>20||c.tiles.some(t=>typeof t!=='string'||!t.trim()||t.length>12))fail('Enter 1–20 spelling tiles, up to 12 characters each.');
      if(typeof c.prompt!=='string'||c.prompt.length>120)fail('Use a short instruction.');
      s.tiles=c.tiles.map(t=>t.trim());s.slots=Array(integer(c.slotCount,1,12)).fill(null);s.prompt=c.prompt.trim();s.showPrompt=c.showPrompt===true;
    }else if(a==='placeWordTile'){
      const index=integer(c.slot,0,s.slots.length-1);
      const tile=c.tile===null?null:integer(c.tile,0,s.tiles.length-1);
      if(tile!==null){const from=s.slots.indexOf(tile);if(from===index)return;if(from>=0)s.slots[from]=s.slots[index];}
      s.slots[index]=tile;
    }else fail('Unknown word tile action.');
  }else fail('Unknown teaching activity.');
}
// 12-hour clock, with minute motion and natural hour hand movement.
export function clockAngles(minutes){return {hour:minutes/2,minute:(minutes%60)*6};}
export function clockText(minutes){return `${Math.floor(minutes/60)%12||12}:${String(minutes%60).padStart(2,'0')}`;}
export function clockDragMinutes(minutes,hand,degrees){
  const angle=((degrees%360)+360)%360;
  if(hand==='hour')return (Math.round(angle*2)%720);
  if(hand==='minute'){
    const target=Math.round(angle/6)%60,current=minutes%60;
    const delta=((target-current+90)%60)-30;
    return (minutes+delta+720)%720;
  }
  return minutes;
}
