import {soundWords,soundAction,blockAction} from './manipulatives.js';
import { createVisualTool, visualToolAction } from './visualTools.js';
import { createLiteracyTool, literacyIds, literacyAction } from './literacyPractice.js';
import { createAdvancedMath, advancedMathIds, advancedMathAction } from './advancedMath.js';
import { diagramAction, templateDiagram } from './diagramModel.js';
import { tableAction, labelAction } from './universal.js';
import { fractionColors, ids, modes, tools } from './catalog.js';

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const requireHost = (host) => {
  if (!host) fail(403, 'Only the tutor can change this setting.');
};
function integer(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max)
    fail(400, 'Choose a value in the displayed range.');
  return value;
}
function coordinate(value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max ||
      Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-7)
    fail(400, 'Keep the piece inside the board, using up to three decimal places.');
  return value;
}
function color(value) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) fail(400, 'Choose a valid color.');
  return value;
}
function one(value, options) {
  if (!options.includes(value)) fail(400, 'Choose one of the available options.');
  return value;
}
function numberRange(min, max, step) {
  for (const n of [min, max, step])
    if (
      !Number.isFinite(n) ||
      Math.abs(n) > 10000 ||
      !Number.isSafeInteger(Math.round(n * 1000)) ||
      Math.abs(n * 1000 - Math.round(n * 1000)) > 1e-8
    )
      fail(400, 'Use up to three decimal places.');
  const steps = Math.round((max - min) / step);
  if (step <= 0 || steps < 1 || steps > 40 || Math.abs(steps * step - (max - min)) > 1e-8)
    fail(400, 'Choose a positive step that divides the range into at most 40 intervals.');
  return { min, max, step };
}
function tickValue(value, s) {
  if (
    !Number.isFinite(value) ||
    value < s.min ||
    value > s.max ||
    Math.abs((value - s.min) / s.step - Math.round((value - s.min) / s.step)) > 1e-7
  )
    fail(400, 'Choose a marked tick.');
  return value;
}
export const timerRemaining = (state, now) =>
  Math.max(0, state.remainingMs - (state.startedAt === null ? 0 : Math.max(0, now - state.startedAt)));
export function createInstance(toolId, mode = 'demonstrate', template) {
  if (!tools.some((t) => t.id === toolId)) fail(400, 'Unknown teaching tool.');
  const base = { toolId, version: 1, revision: 0, mode: one(mode, Object.keys(modes)), submitted: false };
  if(literacyIds.includes(toolId)) return createLiteracyTool(base);
  if(advancedMathIds.includes(toolId)) return createAdvancedMath(base);
  switch (toolId) {
    case ids.sounds: return {...base, word:'ship',segments:[...soundWords.ship],slots:[null,null,null],showWord:true};
    case ids.blocks: return {...base,blocks:[],nextId:1};
    case ids.table:
      return {
        ...base,
        headers: ['Observation', 'Value'],
        rows: [{ id: 1, label: 'A', value: null }],
        nextId: 2,
        unit: '',
        chart: true,
      };
    case ids.labels:
      if (template === 'universal-diagram') return templateDiagram(base,'plant');
      if (template === 'geometry') return {
        ...base, template, targets:[
          {id:1,text:'A',x:50,y:19},{id:3,text:'B',x:66,y:49},{id:5,text:'C',x:50,y:77}
        ],labels:[{id:2,text:'Vertex',targetId:null},{id:4,text:'Side',targetId:null},{id:6,text:'Base',targetId:null}],nextId:7
      };
      return {
        ...base,
        targets: [{ id: 1, text: 'Target 1', x: 45, y: 40 }],
        labels: [{ id: 2, text: 'Label 1', targetId: null }],
        nextId: 3,
      };
    case ids.line:
      return {
        ...base,
        min: 0,
        max: 10,
        step: 1,
        marker: 2,
        jumps: [],
        endpoint: 'closed',
        orientation: 'horizontal',
        labels: true,
        tint: '#176e78',
      };
    case ids.fractions:
      return { ...base, ...(template === 'free-board' ? {template} : {}), pieces: [], colors: [...fractionColors], nextId: 1 };
    case ids.pegs:
      return {
        ...base,
        size: 5,
        bands: [],
        nextId: 1,
        boardColor: '#edf8f5',
        pegColor: '#314958',
        measure: false,
      };
    case ids.counters:
      return { ...base, left: 5, right: 3, operator: '+', flipped: [], front: '#f3c641', back: '#c94448' };
    case ids.frames: case ids.arrays: case ids.clock: case ids.wordBuilder: return createVisualTool(base);
    case ids.timer:
      return { ...base, duration: 60, remainingMs: 60000, startedAt: null, tint: '#178475' };
  }
}
export function effectiveToolMode(state, collaborateTools) {
  if (collaborateTools && state.mode === 'demonstrate' && !state.modeExplicit && state.toolId !== ids.timer)
    return 'collaborate';
  return state.mode;
}
export function applyToolAction(current, command, { host, collaborateTools = false, now = Date.now() } = {}) {
  if (!command || typeof command !== 'object') fail(400, 'Choose a tool action.');
  if (command.revision !== current.revision)
    fail(409, 'This tool changed. Review the current board before trying again.');
  const s = structuredClone(current);
  const a = command.action;
  const mode = effectiveToolMode(s, collaborateTools);
  if (a === 'mode') {
    requireHost(host);
    s.mode = one(command.mode, Object.keys(modes));
    s.modeExplicit = true;
    s.submitted = false;
  } else if (a === 'submit') {
    if (host || !['practice', 'assess'].includes(mode) || s.submitted || s.toolId === ids.timer)
      fail(403, 'This activity is not accepting a submission.');
    s.submitted = true;
  } else {
    if (!host && (mode === 'demonstrate' || s.submitted))
      fail(403, 'Your tutor is demonstrating or has closed this attempt.');
    if (
      !host &&
      !['marker', 'jump', 'updateJump', 'movePiece', 'shadeSector', 'vertex', 'addVertex', 'flip', 'cell', 'attach', 'detachLabel', 'placeSound', 'placeBlock', 'tradeBlocks', 'moveBlock', 'splitBlock', 'paintCells', 'moveGridCounter', 'clockTime', 'placeWordTile','heartToggle','blendReveal','dictationWrite','passageMark','algebraAdd','algebraMove','algebraCancel','balanceBoth','balanceDivide','graphAdd','graphMove','placeDigit','moveDigit'].includes(a)
    )
      requireHost(false);
    if(literacyIds.includes(s.toolId)) literacyAction(s,a,command,host);
    else if(advancedMathIds.includes(s.toolId)) advancedMathAction(s,a,command,host);
    else switch (s.toolId) {
      case ids.frames: case ids.arrays: case ids.clock: case ids.wordBuilder: visualToolAction(s,a,command,host);break;
      case ids.sounds: soundAction(s,a,command);break;
      case ids.blocks: blockAction(s,a,command);break;
      case ids.table:
        tableAction(s, a, command);
        break;
      case ids.labels:
        if (!diagramAction(s,a,command,host)) labelAction(s, a, command);
        break;
      case ids.line:
        lineAction(s, a, command);
        break;
      case ids.fractions:
        fractionAction(s, a, command, host);
        break;
      case ids.pegs:
        pegAction(s, a, command, host, collaborateTools && mode === 'collaborate');
        break;
      case ids.counters:
        counterAction(s, a, command);
        break;
      case ids.timer:
        timerAction(s, a, command, now);
        break;
      default:
        fail(400, 'Unknown teaching tool.');
    }
  }
  // Replacing a task or advancing to a new item starts a new practice attempt.
  // The earlier submitted state remains in the event history.
  if(host&&['setWord','wordTiles','chainSettings','chainStep','heartSettings','blendSettings','dictationSettings','dictationStep','passageSettings','diagramTemplate','diagramImage','diagramReset','balanceSettings','placeSettings'].includes(a))s.submitted=false;
  s.revision++;
  return s;
}
function lineAction(s, a, c) {
  if (a === 'range') {
    Object.assign(s, numberRange(c.min, c.max, c.step));
    const onTick = (n) =>
      n >= s.min && n <= s.max && Math.abs((n - s.min) / s.step - Math.round((n - s.min) / s.step)) < 1e-7;
    if (!onTick(s.marker)) s.marker = s.min;
    s.jumps = s.jumps.filter((j) => j.every(onTick));
  } else if (a === 'axis') {
    s.orientation = one(c.orientation, ['horizontal', 'vertical']);
    s.labels = c.labels === true;
    s.tint = color(c.tint);
    s.endpoint = one(c.endpoint, ['open', 'closed']);
  } else if (a === 'lineDisplay') {
    s.notation = one(c.notation, ['decimal', 'fraction']);
    s.jumpLabels = c.jumpLabels === true;
  } else if (a === 'updateJump') {
    const index = integer(c.index, 0, s.jumps.length - 1);
    const from = tickValue(c.from, s), to = tickValue(c.value, s);
    if (from === to) fail(400, 'A jump needs two different ticks.');
    s.jumps[index] = [from, to];
  } else if (a === 'marker') s.marker = tickValue(c.value, s);
  else if (a === 'jump') {
    if (s.jumps.length >= 60) fail(400, 'Start another number line for more jumps.');
    const dest = tickValue(c.value, s);
    const from = c.from === undefined ? s.marker : tickValue(c.from, s);
    if (dest === from) fail(400, 'Choose a different tick for the jump.');
    s.jumps.push([from, dest]);
    s.marker = dest;
  } else fail(400, 'Unknown number line action.');
}
function fractionAction(s, a, c, host) {
  const wide = s.template === 'free-board';
  const maxX = wide ? 400 : 300, maxY = wide ? 258 : 180;
  if (a === 'tileSettings') {
    s.labelMode = one(c.labelMode, ['fraction','decimal','percent']);
    s.snap = c.snap === true;
    if (c.circleLabels !== undefined) s.circleLabels = c.circleLabels === true;
    return;
  }
  if (a === 'shadeSector') {
    const piece = s.pieces.find(item => item.id === c.piece && item.shape === 'partitioned-circle');
    if (!piece) fail(409, 'This circle is unavailable.');
    if (piece.locked && !host) fail(403, 'Your tutor has locked this piece.');
    const sector = integer(c.sector, 0, piece.d - 1);
    const shaded = piece.shaded || [];
    piece.shaded = shaded.includes(sector) ? shaded.filter(index => index !== sector) : [...shaded, sector];
    return;
  }
  if (a === 'lockPiece' || a === 'removePiece' || a === 'duplicatePiece') {
    const piece = s.pieces.find(item => item.id === c.piece);
    if (!piece) fail(409, 'This piece is unavailable.');
    if (a === 'lockPiece') piece.locked = c.locked === true;
    else if (a === 'removePiece') s.pieces = s.pieces.filter(item=>item !== piece);
    else {
      if (s.pieces.length >= 120) fail(400, 'This activity already contains 120 pieces.');
      s.pieces.push({...piece,id:s.nextId++,x:Math.min(maxX,piece.x+8),y:Math.min(maxY,piece.y+8)});
    }
    return;
  }
  if (a === 'addPiece') {
    if (s.pieces.length >= 120) fail(400, 'This activity already contains 120 pieces.');
    const shape = one(c.shape, ['bar', 'circle', 'square', 'partitioned-circle']);
    const partitioned = shape === 'partitioned-circle';
    s.pieces.push({
      id: s.nextId++,
      d: integer(c.d, partitioned ? 2 : 1, partitioned ? 30 : 12),
      shape,
      ...(partitioned ? { shaded: [] } : {}),
      x: coordinate(c.x, 0, maxX),
      y: coordinate(c.y, 0, maxY),
      rotation: 0,
    });
  } else if (a === 'movePiece') {
    const p = s.pieces.find((p) => p.id === c.piece);
    if (!p) fail(409, 'This piece is unavailable.');
    if (p.locked && !host) fail(403, 'Your tutor has locked this piece.');
    p.x = coordinate(c.x, 0, maxX);
    p.y = coordinate(c.y, 0, maxY);
    p.rotation = integer(c.rotation, 0, 359);
  } else if (a === 'palette') s.colors[integer(c.d, 1, 12) - 1] = color(c.color);
  else fail(400, 'Unknown fraction action.');
}
export const sharedGeoboardBand = (band, collaborate) => band.shared === true || (collaborate && band.inheritSharing === true);
function pegAction(s, a, c, host, collaborate) {
  if (a === 'boardStyle') {
    const size = one(c.size, [5, 7]);
    if (size !== s.size && s.bands.length) fail(409, 'Use a new geoboard for a different grid size.');
    s.size = size;
    s.boardColor = color(c.boardColor);
    s.pegColor = color(c.pegColor);
    s.measure = c.measure === true;
    return;
  }
  if (a === 'addBand') {
    if (s.bands.length >= 24) fail(400, 'Use a new board for more bands.');
    const start = integer(c.peg ?? 0, 0, s.size * s.size - 1);
    const neighbor = start % s.size === s.size - 1 ? start - 1 : start + 1;
    let pegs = [start, neighbor];
    if (c.shape === 'triangle') {
      const horizontal = start % s.size < s.size - 2 ? 2 : -2;
      const vertical = Math.floor(start / s.size) < s.size - 2 ? 2 : -2;
      pegs = [start, start + horizontal, start + vertical * s.size];
    }
    s.bands.push({ id: s.nextId++, color: color(c.color), shared: c.shared === true, inheritSharing: c.shared === undefined, pegs });
    return;
  }
  const b = s.bands.find((b) => b.id === c.band);
  if (!b) fail(409, 'Choose a band.');
  if (a === 'grantBand') {
    b.shared = c.shared === true;
    b.inheritSharing = false;
    return;
  }
  if (a === 'restoreBand') {
    if (!b.previousPegs) fail(409, 'This band has no previous shape.');
    b.pegs = b.previousPegs;
    delete b.previousPegs;
    return;
  }
  if (a === 'bandColor') {
    b.color = color(c.color);
    return;
  }
  if (a === 'removeBand') {
    s.bands = s.bands.filter((other) => other.id !== c.band);
    return;
  }
  if (!host && !sharedGeoboardBand(b, collaborate)) fail(403, 'Your tutor has locked this band.');
  const index = integer(c.index, 0, b.pegs.length - 1),
    peg = integer(c.peg, 0, s.size * s.size - 1);
  b.previousPegs = [...b.pegs];
  if (a === 'vertex') b.pegs[index] = peg;
  else if (a === 'addVertex' && b.pegs.length < 32) b.pegs.splice(index + 1, 0, peg);
  else fail(400, 'Choose an available vertex action.');
}
function counterAction(s, a, c) {
  if (a === 'problem') {
    const left = integer(c.left, 0, 30),
      right = integer(c.right, 0, 30),
      operator = one(c.operator, ['+', '−']);
    if (operator === '−' && right > left) fail(400, 'Use subtraction with a nonnegative result on this mat.');
    Object.assign(s, { left, right, operator, flipped: [] });
  } else if (a === 'faces') {
    s.front = color(c.front);
    s.back = color(c.back);
  } else if (a === 'flip') {
    const piece = integer(c.piece, 0, s.left + (s.operator === '+' ? s.right : 0) - 1);
    s.flipped = s.flipped.includes(piece) ? s.flipped.filter((id) => id !== piece) : [...s.flipped, piece];
  } else fail(400, 'Unknown counter action.');
}
function timerAction(s, a, c, now) {
  if (a === 'start') {
    if (s.startedAt === null && s.remainingMs > 0) s.startedAt = now;
  } else if (a === 'pause') {
    s.remainingMs = timerRemaining(s, now);
    s.startedAt = null;
  } else if (a === 'resetTimer') {
    s.duration = integer(c.seconds, 1, 7200);
    s.remainingMs = s.duration * 1000;
    s.startedAt = null;
  } else if (a === 'restartTimer') {
    s.remainingMs = s.duration * 1000;
    s.startedAt = now;
  } else if (a === 'digitalCountdown') s.digital = c.visible === true;
  else if (a === 'sandColor') s.tint = color(c.color);
  else fail(400, 'Unknown timer action.');
}
