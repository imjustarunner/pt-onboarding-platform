import { decryptChatText } from './chatEncryption.service.js';

import { ids } from '../../../frontend/src/config/teachingTools/catalog.js';
import { applyToolAction, createInstance } from '../../../frontend/src/config/teachingTools/instances.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const within = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const id = (n) => Number.isSafeInteger(n) && n > 0;
const requireHost = (ctx) => {
  if (ctx.role !== 'provider') throw fail(403, 'Only the session host can do that.');
};
const scopeSql = 'session_kind=? AND session_id=? AND generation=? AND agency_id=?';
const scope = (ctx) => [ctx.kind, ctx.sessionId, ctx.generation || 0, ctx.agencyId];
export const unpack = (row) => JSON.parse(decryptChatText(JSON.parse(row.payload_envelope)));
export const boardTypes = new Set([
  'board_lock',
  'board_surface',
  'board_clear',
  'board_restore',
  'board_prompt',
  'board_tool_action',
  'board_move',
  'board_visibility',
  'board_answer',
  'board_review'
]);
const text = (s, max) => {
  if (typeof s !== 'string' || !s.trim() || s.length > max)
    throw fail(400, 'Enter a shorter nonempty value.');
  return s.trim();
};
export function promptFields(p) {
  const prompt = text(p.prompt, 1200);
  if (!['choice', 'text', 'ink', 'example'].includes(p.format))
    throw fail(400, 'Choose a question format.');
  const options = p.format === 'choice' ? p.options : [];
  if (!Array.isArray(options) || (p.format === 'choice' && (options.length < 2 || options.length > 6)))
    throw fail(400, 'Enter two to six answer choices.');
  const choices = options.map((o) => text(o, 180));
  if (new Set(choices).size !== choices.length) throw fail(400, 'Each choice must be distinct.');
  return { prompt, format: p.format, options: choices };
}
function practiceModel(model) {
  if (model == null) return null;
  if (
    !['fraction_strip', 'number_line'].includes(model.type) ||
    !Number.isInteger(model.parts) ||
    model.parts < 2 ||
    model.parts > 12
  )
    throw fail(400, 'Choose a diagram with two to twelve equal parts.');
  if (!Number.isInteger(model.mark) || model.mark < 0 || model.mark > model.parts)
    throw fail(400, 'Choose a mark inside the diagram.');
  return { type: model.type, parts: model.parts, mark: model.mark };
}
function bounds(p) {
  if (!within(p.x, 0, 100) || !within(p.y, 0, 94) || !within(p.width, 24, 100) || p.x + p.width > 100.01)
    throw fail(400, 'Keep the question inside the board.');
  if(p.height!==undefined&&(!within(p.height,8,94)||p.y+p.height>100.01))throw fail(400,'Keep the question height inside the board.');
  return { x:p.x,y:p.y,width:p.width,...(p.height!==undefined?{height:p.height}:{}) };
}
async function latest(db, ctx, clause, args = []) {
  const [[row]] = await db.execute(
    `SELECT id,actor,actor_role,artifact_type,payload_envelope FROM therapy_session_artifacts WHERE ${scopeSql} AND ${clause} ORDER BY id DESC LIMIT 1`,
    [...scope(ctx), ...args]
  );
  return row;
}
export async function priorBoardRequest(db, ctx, key) {
  if (typeof key !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key))
    throw fail(400, 'Invalid board request.');
  return latest(db, ctx, 'board_request_id=? AND actor=?', [key, ctx.actor]);
}
// Rebuild only visibility from append-only events; never rewrite erased work.
export function visibleBoardItems(rows) {
  const items=new Map();
  for(const row of rows){const p=unpack(row);
    if(['drawing','board_prompt'].includes(row.artifact_type))items.set(Number(row.id),{row,visible:true,changedBy:null});
    if(row.artifact_type==='board_clear')for(const item of items.values()){item.visible=false;item.changedBy=row.actor;}
    if(row.artifact_type==='board_restore')for(const id of p.targetIds||[]){const item=items.get(Number(id));if(item){item.visible=true;item.changedBy=row.actor;}}
    if(row.artifact_type==='board_visibility'){const item=items.get(Number(p.targetId));if(item){item.visible=p.visible;item.changedBy=row.actor;}}
  }
  return items;
}
async function pageItems(db,ctx,boardId){const [rows]=await db.execute(`SELECT id,actor,actor_role,artifact_type,payload_envelope FROM therapy_session_artifacts WHERE ${scopeSql} AND board_id=? ORDER BY id`,[...scope(ctx),boardId]);return visibleBoardItems(rows);}
// Caller holds the encounter row lock for the entire validation and append.
export async function authorizeBoard(db, ctx, type, p) {
  const host = ctx.role === 'provider';
  let current = await latest(db, ctx, "artifact_type='share'");
  let shared = current && unpack(current);
  if (type === 'share') {
    if (!host && (p.mode === 'whiteboard' || shared?.mode === 'whiteboard'))
      throw fail(403, 'Only the host can open or replace a whiteboard.');
    if (p.boardId !== undefined) {
      const origin =
        id(p.boardId) && (await latest(db, ctx, "id=? AND artifact_type='share'", [p.boardId]));
      if (
        p.mode !== 'whiteboard' ||
        !origin ||
        unpack(origin).mode !== 'whiteboard' ||
        unpack(origin).boardId ||
        Boolean(unpack(origin).screenOverlay) !== Boolean(p.screenOverlay)
      )
        throw fail(400, 'Choose a whiteboard from this encounter.');
    }
    return p;
  }
  // Materials and prior exercises can also be reviewed after changing tools.
  if (type === 'board_review') {
    requireHost(ctx);
    if (
      ctx.kind !== 'tutoring' ||
      !id(p.targetId) ||
      !['needs_review','emerging','developing','nearly_secure','secure','not_observed'].includes(p.rating)
    )
      throw fail(400, 'Choose a tutoring exercise and rating.');
    const item = await latest(db, ctx, 'id=?', [p.targetId]);
    if (!item || !['share', 'board_prompt'].includes(item.artifact_type))
      throw fail(404, 'Session activity unavailable.');
    const source = unpack(item);
    if (item.artifact_type === 'share' && (source.mode === 'video' || source.boardId))
      throw fail(400, 'Choose instructional material.');
    if (await latest(db, ctx, "board_target_id=? AND artifact_type='board_review'", [p.targetId]))
      throw fail(409, 'This activity already has a saved rating.');
    return {
      targetId: p.targetId,
      shareId: source.shareId || p.targetId,
      rating: p.rating,
      grade: source.grade || '',
      skill: source.skill || '',
      goalId: source.goalId || null
    };
  }
  // In the NLU Hub, a screen annotation can be active alongside the lesson board.
  // Retain the current lesson share beneath annotations without reopening older lesson pages.
  if (ctx.kind === 'tutoring' && ctx.teachingTools && shared?.screenOverlay) {
    const annotationId = Number(shared.boardId || current.id);
    if (p.shareId === annotationId && !host) requireHost(ctx);
    if (p.shareId !== annotationId) {
      do {
        current = await latest(db, ctx, "artifact_type='share' AND id<?", [current.id]);
        shared = current && unpack(current);
      } while (shared?.screenOverlay);
    }
  }
  if (
    !id(p.shareId) ||
    shared?.mode !== 'whiteboard' ||
    Number(shared.boardId || current.id) !== p.shareId
  )
    throw fail(409, 'The whiteboard page changed before this edit was saved.');
  let pageLock;
  if (!host || type === 'board_tool_action') {
    const lock = await latest(db, ctx, "artifact_type='board_lock' AND board_id=?", [p.shareId]);
    pageLock = lock && unpack(lock);
  }
  if (!host) {
    if (!['drawing', 'board_visibility', 'board_answer', 'board_tool_action'].includes(type)) requireHost(ctx);
    if (pageLock?.locked !== false) throw fail(403, 'The host has paused student editing.');
  }
  const base = { shareId: p.shareId };
  if (type === 'board_lock') {
    if (typeof p.locked !== 'boolean') throw fail(400, 'Choose an editing mode.');
    return {
      ...base,
      locked: p.locked,
      ...(!p.locked && ctx.teachingTools && p.collaborateTools === true ? { collaborateTools: true } : {})
    };
  }
  if (type === 'board_surface') {
    if (!['blank', 'dots', 'lined', 'grid'].includes(p.surface))
      throw fail(400, 'Choose a board background.');
    return { ...base, surface: p.surface };
  }
  if(type==='board_clear'){
    const items=await pageItems(db,ctx,p.shareId);
    return {...base,targetIds:[...items].filter(([,item])=>item.visible).map(([id])=>id)};
  }
  if(type==='board_restore'){
    const clear=await latest(db,ctx,"board_id=? AND artifact_type='board_clear'",[p.shareId]);
    if(!clear||Number(clear.id)!==p.targetId)throw fail(409,'Choose the most recently cleared page.');
    if(await latest(db,ctx,"board_id=? AND artifact_type='board_restore' AND id>?",[p.shareId,clear.id]))throw fail(409,'This page has already been restored.');
    const original=unpack(clear);
    if(!Array.isArray(original.targetIds))throw fail(409,'This older clear has no restoration snapshot.');
    return {...base,targetId:Number(clear.id),targetIds:original.targetIds};
  }
  if (type === 'board_prompt') {
    if (p.goalId && (!id(p.goalId) || ctx.kind !== 'tutoring'))
      throw fail(400, 'Choose a goal from this lesson.');
    let excerpt = null;
    if (p.excerpt) {
      const { image, page, label } = p.excerpt;
      if (
        typeof image !== 'string' ||
        image.length > 800000 ||
        !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(image) ||
        !id(page)
      )
        throw fail(400, 'Choose a valid worksheet excerpt.');
      excerpt = {
        image,
        page,
        label: text(label, 140),
        ...(p.excerpt.materialId && ctx.kind === 'tutoring' && id(p.excerpt.materialId)
          ? { materialId: p.excerpt.materialId }
          : {})
      };
    }
    let teachingTool;
    if (p.teachingTool !== undefined) {
      if (!ctx.teachingTools || ctx.kind !== 'tutoring') throw fail(403, 'Teaching tools require an NLU Learning Hub.');
      if (p.format !== 'example') throw fail(400, 'Use a teaching tool activity.');
      teachingTool = createInstance(p.teachingTool?.toolId, p.teachingTool?.mode, p.teachingTool?.template);
      if (p.teachingTool.modeExplicit === true) teachingTool.modeExplicit = true;
      if (p.teachingTool.soundWord !== undefined) {
        if (teachingTool.toolId !== ids.sounds || !p.teachingTool.soundWord) {
          throw fail(400, 'Choose a reviewed Sound Boxes word.');
        }
        const { word, segments } = p.teachingTool.soundWord;
        teachingTool = {
          ...applyToolAction(teachingTool, {revision: 0, action: 'setWord', word, segments}, {host: true}),
          revision: 0
        };
      }
      if (p.duplicateOf !== undefined) {
        const source = id(p.duplicateOf) && await latest(db, ctx, "id=? AND artifact_type='board_prompt'", [p.duplicateOf]);
        const sourcePayload = source && unpack(source);
        if (!sourcePayload?.teachingTool || sourcePayload.shareId !== p.shareId) throw fail(404, 'Choose a tool on this board.');
        const stateRow = await latest(db, ctx, "board_target_id=? AND artifact_type='board_tool_action'", [p.duplicateOf]);
        teachingTool = { ...(stateRow ? unpack(stateRow).state : sourcePayload.teachingTool), revision: 0, mode:'demonstrate', modeExplicit: false, submitted:false };
      }
    }
    const model = practiceModel(p.model);
    return {
      ...base,
      ...promptFields(p),
      ...(teachingTool ? { teachingTool } : {}),
      ...bounds(p),
      ...(model ? { model } : {}),
      grade: p.grade ? text(p.grade, 30) : '',
      skill: p.skill ? text(p.skill, 100) : '',
      goalId: p.goalId || null,
      excerpt
    };
  }
  if (type === 'drawing' && !p.targetId) return p;
  if (!id(p.targetId)) throw fail(400, 'Choose an item on this board.');
  const item = await latest(db, ctx, 'id=?', [p.targetId]);
  if (!item || !['drawing', 'board_prompt'].includes(item.artifact_type))
    throw fail(404, 'Board item unavailable.');
  const original = unpack(item);
  if (original.shareId !== p.shareId) throw fail(404, 'Board item unavailable.');
  const clear = await latest(db, ctx, "board_id=? AND artifact_type='board_clear'", [p.shareId]);
  if (Number(clear?.id || 0) >= p.targetId) {const items=await pageItems(db,ctx,p.shareId);if(!items.get(p.targetId)?.visible)throw fail(409, 'This item was cleared. Restore the page first.');}
  const target = { ...base, targetId: p.targetId };
  if (type === 'board_visibility') {
    if(p.expectedObjectEventId !== undefined){
      requireHost(ctx);
      const changed=await latest(db,ctx,'board_target_id=?',[p.targetId]);
      if(p.expectedObjectEventId !== Number(changed?.id || item.id))throw fail(409,'Someone changed this object. Review their work before undoing.');
    }
    if (!host && (item.actor !== ctx.actor || item.artifact_type !== 'drawing'))
      throw fail(403, 'You can erase only your own ink.');
    const previous = await latest(db, ctx, "board_target_id=? AND artifact_type='board_visibility'", [
      p.targetId
    ]);
    // Repeated own eraser contact is harmless, but cannot take ownership of a host erase.
    if(!host&&previous&&previous.actor!==ctx.actor&&(unpack(previous).visible===p.visible))throw fail(403,'This stroke was changed by the host.');
    if (!host && p.visible === true) {
      if (!previous || previous.actor !== ctx.actor || unpack(previous).visible !== false)
        throw fail(403, 'Only the person who erased this stroke may restore it.');
    }
    if (typeof p.visible !== 'boolean') throw fail(400, 'Choose an undo or restore action.');
    return { ...target, visible: p.visible };
  }
  if (item.artifact_type !== 'board_prompt') throw fail(400, 'Choose a question.');
  const last = await latest(db, ctx, "board_target_id=? AND artifact_type='board_visibility'", [
    p.targetId
  ]);
  if (last && !unpack(last).visible) throw fail(409, 'This question is hidden.');
  const placement = await latest(db, ctx, "board_target_id=? AND artifact_type='board_move'", [p.targetId]);
  if (!host && placement && unpack(placement).locked) throw fail(403, 'Your tutor has locked this object.');
  if (type === 'board_tool_action') {
    if (!ctx.teachingTools || ctx.kind !== 'tutoring' || !original.teachingTool) throw fail(403, 'This teaching tool is unavailable.');
    const prior = await latest(db, ctx, "board_target_id=? AND artifact_type='board_tool_action'", [p.targetId]);
    const state = prior ? unpack(prior).state : original.teachingTool;
    if (p.action === 'restoreTool') {
      requireHost(ctx);
      if (p.revision !== state.revision || p.expectedEventId !== Number(prior?.id || item.id)) throw fail(409, 'Someone changed this object. Review their work before undoing.');
      const saved = p.restoreEventId === null ? null : id(p.restoreEventId) && await latest(db, ctx, "id=? AND board_target_id=? AND artifact_type='board_tool_action'", [p.restoreEventId,p.targetId]);
      if (p.restoreEventId !== null && !saved) throw fail(404, 'The saved object state is unavailable.');
      return {...target,action:p.action,state:{...(saved?unpack(saved).state:original.teachingTool),revision:state.revision+1}};
    }
    const next = applyToolAction(state, p, {
      host,
      collaborateTools: ctx.teachingTools && pageLock?.locked === false && pageLock.collaborateTools === true
    });
    return { ...target, action: p.action, state: next };
  }
  if (type === 'board_move') {
    if (p.expectedMoveId !== undefined && p.expectedMoveId !== Number(placement?.id || item.id)) throw fail(409,'Someone moved this object. Review the current position before undoing.');
    const properties = {...(placement?unpack(placement):{})};
    if(p.layer!==undefined){if(!Number.isSafeInteger(p.layer)||Math.abs(p.layer)>1000000000)throw fail(400,'Invalid object layer.');properties.layer=p.layer;}
    if(p.locked!==undefined){if(typeof p.locked!=='boolean')throw fail(400,'Choose an object lock.');properties.locked=p.locked;}
    if(p.groupId!==undefined){if(p.groupId!==null && (typeof p.groupId!=='string'||! /^[a-f0-9-]{36}$/i.test(p.groupId)))throw fail(400,'Invalid group.');properties.groupId=p.groupId;}
    const changesGeometry = ['x', 'y', 'width', 'height'].some(key => p[key] !== undefined);
    const geometry = bounds(changesGeometry ? p : placement ? unpack(placement) : original);
    return { ...target, ...geometry, ...Object.fromEntries(['layer','locked','groupId'].filter(k=>properties[k]!==undefined).map(k=>[k,properties[k]])) };
  }
  if (type === 'drawing') return p;
  if (type === 'board_answer') {
    if (host || !['text', 'choice'].includes(original.format))
      throw fail(400, 'Choose an answerable student question.');
    const answer = text(p.answer, 2000);
    if (original.format === 'choice' && !original.options.includes(answer))
      throw fail(400, 'Select one of the displayed choices.');
    return { ...target, answer };
  }

  throw fail(400, 'Unsupported board action.');
}
