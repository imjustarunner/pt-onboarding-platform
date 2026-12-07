import {h0002TaskAccess} from '../services/h0002TaskAccess.service.js';

export async function openH0002Task(req,res,next) {
  try {
    res.set('Cache-Control','no-store');
    res.json(await h0002TaskAccess.open({taskId:Number(req.params.taskId),user:req.user}));
  } catch(error) {next(error);}
}
export async function closeH0002Task(req,res,next) {
  try {
    res.json(await h0002TaskAccess.closeTask({taskId:Number(req.params.taskId),user:req.user,reason:req.body?.reason}));
  } catch(error) {next(error);}
}
