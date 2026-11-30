import { describe, expect, it, vi } from 'vitest';
vi.mock('../chatEncryption.service.js', () => ({ decryptChatText: (envelope) => envelope.text }));
import { authorizeBoard } from '../teachingBoard.service.js';
import { createInstance, applyToolAction } from '../../../../frontend/src/config/teachingTools/instances.js';
import { ids } from '../../../../frontend/src/config/teachingTools/catalog.js';

const host = {kind:'tutoring',sessionId:900,generation:0,agencyId:453,actor:'qa-host',role:'provider',teachingTools:true};
const student = {...host,actor:'qa-student',role:'client'};
function fixture() {
  const rows=[];
  function append(type,payload,ctx=host) {
    const row={id:rows.length+1,actor:ctx.actor,actor_role:ctx.role,artifact_type:type,payload_envelope:JSON.stringify({text:JSON.stringify(payload)}),ctx,payload};
    rows.push(row);return row;
  }
  // Execute only the scoped read shapes used by authorization; no mutation shortcuts.
  const db={execute:vi.fn(async(sql,args)=>{
    expect(sql).toContain('session_kind=? AND session_id=? AND generation=? AND agency_id=?');
    const clause=sql.split('agency_id=? AND ')[1].split(' ORDER BY')[0];
    let index=4;
    const predicates=clause.split(' AND ').map(part=>{
      const match=/^(\w+)(=|>|<)\?$/.exec(part);
      if(match){const value=args[index++];return row=>{
        const actual=match[1]==='board_target_id'?row.payload.targetId:match[1]==='board_id'?row.payload.shareId:row[match[1]];
        return match[2]==='='?actual===value:match[2]==='>'?actual>value:actual<value;
      };}
      const fixed=/^(\w+)='([^']+)'$/.exec(part);
      if(!fixed)throw new Error('Unhandled query: '+part);
      return row=>row[fixed[1]]===fixed[2];
    });
    let matches=rows.filter(row=>[row.ctx.kind,row.ctx.sessionId,row.ctx.generation,row.ctx.agencyId].every((v,i)=>v===args[i])&&predicates.every(test=>test(row)));
    if(sql.includes('DESC'))matches=matches.reverse();
    if(sql.includes('LIMIT 1'))matches=matches.slice(0,1);
    return [matches];
  })};
  append('share',{mode:'whiteboard'});
  append('board_lock',{shareId:1,locked:false});
  const tool=createInstance(ids.line);
  append('board_prompt',{shareId:1,prompt:'Number line',format:'example',options:[],x:4,y:4,width:58,height:18,teachingTool:tool});
  return {db,append,rows,tool};
}
describe('canvas authorization and append-only object history',()=>{
  it('lets a student erase only their own ink and never clear or move host objects',async()=>{
    const {db,append}=fixture();
    const own=append('drawing',{shareId:1,points:[[1,1],[2,2]]},student);
    const other=append('drawing',{shareId:1,points:[[3,3],[4,4]]});
    await expect(authorizeBoard(db,student,'board_visibility',{shareId:1,targetId:own.id,visible:false})).resolves.toMatchObject({visible:false});
    for(const [type,payload] of [['board_visibility',{targetId:other.id,visible:false}],['board_clear',{}],['board_move',{targetId:3,x:5,y:5,width:58}],['board_prompt',{}]])
      await expect(authorizeBoard(db,student,type,{shareId:1,...payload})).rejects.toHaveProperty('status',403);
    append('board_lock',{shareId:1,locked:true});
    await expect(authorizeBoard(db,student,'board_visibility',{shareId:1,targetId:own.id,visible:false})).rejects.toHaveProperty('status',403);
  });
  it('preserves layer, object lock and group metadata, rejecting stale move undo',async()=>{
    const {db,append}=fixture();
    const move=await authorizeBoard(db,host,'board_move',{shareId:1,targetId:3,x:5,y:5,width:58,height:18,layer:20,locked:true,groupId:'11111111-1111-4111-8111-111111111111'});
    const saved=append('board_move',move);
    const next=await authorizeBoard(db,host,'board_move',{shareId:1,targetId:3,x:6,y:5,width:58,height:18,expectedMoveId:saved.id});
    expect(next).toMatchObject({layer:20,locked:true,groupId:move.groupId});append('board_move',next);
    await expect(authorizeBoard(db,host,'board_move',{shareId:1,targetId:3,x:5,y:5,width:58,expectedMoveId:saved.id})).rejects.toHaveProperty('status',409);
    await expect(authorizeBoard(db,student,'board_tool_action',{shareId:1,targetId:3,revision:0,action:'marker',value:3})).rejects.toHaveProperty('status',403);
  });
  it('undo appends a new revision and rejects foreign, stale and student restore requests',async()=>{
    const {db,append,tool,rows}=fixture();
    const state=applyToolAction(tool,{revision:0,action:'mode',mode:'collaborate'},{host:true});
    const saved=append('board_tool_action',{shareId:1,targetId:3,action:'mode',state});
    const request={shareId:1,targetId:3,action:'restoreTool',revision:1,expectedEventId:saved.id,restoreEventId:null};
    const restored=await authorizeBoard(db,host,'board_tool_action',request);
    expect(restored.state).toMatchObject({mode:'demonstrate',revision:2});expect(rows.at(-1).payload.state).toEqual(state);
    await expect(authorizeBoard(db,student,'board_tool_action',request)).rejects.toHaveProperty('status',403);
    const foreign=append('board_tool_action',{shareId:1,targetId:3,state},{...host,agencyId:6});
    await expect(authorizeBoard(db,host,'board_tool_action',{...request,restoreEventId:foreign.id})).rejects.toHaveProperty('status',404);
    const other=append('board_tool_action',{shareId:1,targetId:88,state});
    await expect(authorizeBoard(db,host,'board_tool_action',{...request,restoreEventId:other.id})).rejects.toHaveProperty('status',404);
    append('board_tool_action',restored);
    await expect(authorizeBoard(db,host,'board_tool_action',request)).rejects.toHaveProperty('status',409);
  });
  it('does not erase an insertion during undo after a collaborator changes it',async()=>{
    const {db,append}=fixture();
    append('board_tool_action',{shareId:1,targetId:3,state:{revision:1}},student);
    await expect(authorizeBoard(db,host,'board_visibility',{shareId:1,targetId:3,visible:false,expectedObjectEventId:3})).rejects.toHaveProperty('status',409);
  });
  it('duplicates the current tool state within this board, resetting learner access and revision',async()=>{
    const {db,append,tool}=fixture();
    append('board_tool_action',{shareId:1,targetId:3,state:{...tool,mode:'practice',marker:5,revision:4,submitted:true}});
    const payload={shareId:1,duplicateOf:3,prompt:'Number line',format:'example',options:[],x:4,y:25,width:58,height:18,teachingTool:{toolId:ids.line}};
    const cloned=await authorizeBoard(db,host,'board_prompt',payload);
    expect(cloned.teachingTool).toMatchObject({marker:5,mode:'demonstrate',revision:0,submitted:false});
    const foreign=append('board_prompt',{...payload,teachingTool:tool},{...host,sessionId:901});
    await expect(authorizeBoard(db,host,'board_prompt',{...payload,duplicateOf:foreign.id})).rejects.toHaveProperty('status',404);
  });
});


it('uses the page-wide unlock for current and newly inserted tools while enforcing explicit tutor locks', async () => {
  const { db, append, tool } = fixture();
  const command = { shareId: 1, targetId: 3, revision: 0, action: 'marker', value: 4 };
  await expect(authorizeBoard(db, student, 'board_tool_action', command)).rejects.toHaveProperty('status', 403);
  const unlock = await authorizeBoard(db, host, 'board_lock', { shareId: 1, locked: false, collaborateTools: true });
  expect(unlock).toMatchObject({ collaborateTools: true });
  append('board_lock', unlock);
  await expect(authorizeBoard(db, student, 'board_tool_action', command)).resolves.toMatchObject({ state: { marker: 4 } });
  const second = append('board_prompt', { shareId: 1, teachingTool: tool });
  await expect(authorizeBoard(db, student, 'board_tool_action', { ...command, targetId: second.id })).resolves.toMatchObject({ state: { marker: 4 } });
  const explicit = await authorizeBoard(db, host, 'board_tool_action', { ...command, action: 'mode', mode: 'demonstrate' });
  append('board_tool_action', explicit);
  await expect(authorizeBoard(db, student, 'board_tool_action', { ...command, revision: 1 })).rejects.toHaveProperty('status', 403);
  append('board_lock', { shareId: 1, locked: true });
  await expect(authorizeBoard(db, student, 'board_tool_action', { ...command, targetId: second.id })).rejects.toHaveProperty('status', 403);
});

it('keeps the current lesson page writable under NLU screen annotations and rejects earlier pages', async () => {
  const { db, append } = fixture();
  const page = append('share', { mode: 'whiteboard' });
  append('board_lock', { shareId: page.id, locked: false, collaborateTools: true });
  const overlay = append('share', { mode: 'whiteboard', screenOverlay: true });
  const drawing = { points: [[1, 1], [2, 2]], color: '#123456' };
  await expect(authorizeBoard(db, student, 'drawing', { ...drawing, shareId: page.id })).resolves.toMatchObject(drawing);
  await expect(authorizeBoard(db, host, 'drawing', { ...drawing, shareId: overlay.id })).resolves.toMatchObject(drawing);
  await expect(authorizeBoard(db, student, 'drawing', { ...drawing, shareId: overlay.id })).rejects.toHaveProperty('status', 403);
  await expect(authorizeBoard(db, host, 'drawing', { ...drawing, shareId: 1 })).rejects.toHaveProperty('status', 409);
});

it('inserts and resets only the reviewed Sound Boxes mapping', async () => {
  const {db, append} = fixture();
  const soundWord = {word: 'rain', segments: ['r', 'ai', 'n'], slots: [1]};
  const payload = {
    shareId: 1, format: 'example', prompt: 'Sound boxes', x: 4, y: 12, width: 64, height: 30,
    teachingTool: {toolId: ids.sounds, soundWord}
  };
  const inserted = await authorizeBoard(db, host, 'board_prompt', payload);
  expect(inserted.teachingTool).toMatchObject({
    word: 'rain', segments: ['r', 'ai', 'n'], slots: [null, null, null], revision: 0
  });
  const item = append('board_prompt', inserted);
  const restored = await authorizeBoard(db, host, 'board_tool_action', {
    shareId: 1, targetId: item.id, revision: 0, action: 'restoreTool', expectedEventId: item.id, restoreEventId: null
  });
  expect(restored.state).toMatchObject({word: 'rain', segments: ['r', 'ai', 'n'], revision: 1});
  for (const teachingTool of [
    {toolId: ids.line, soundWord}, {toolId: ids.sounds, soundWord: {word: 'rain', segments: ['']}}
  ]) {
    await expect(authorizeBoard(db, host, 'board_prompt', {...payload, teachingTool})).rejects.toHaveProperty('status', 400);
  }
});

it('applies a tutor lock without reversing a concurrent move or subsequent layering', async () => {
  const {db, append} = fixture();
  append('board_lock', {shareId: 1, locked: false, collaborateTools: true});
  append('board_move', await authorizeBoard(db, host, 'board_move', {shareId: 1, targetId: 3, x: 20, y: 5, width: 64, height: 40}));
  const locked = await authorizeBoard(db, host, 'board_move', {shareId: 1, targetId: 3, locked: true});
  expect(locked).toMatchObject({x: 20, y: 5, width: 64, height: 40, locked: true});
  append('board_move', locked);
  const layer = await authorizeBoard(db, host, 'board_move', {shareId: 1, targetId: 3, layer: 32});
  expect(layer).toMatchObject({x: 20, locked: true, layer: 32});
  append('board_move', layer);
  await expect(authorizeBoard(db, student, 'board_tool_action', {
    shareId: 1, targetId: 3, action: 'marker', value: 2, revision: 0
  })).rejects.toHaveProperty('status', 403);
});
