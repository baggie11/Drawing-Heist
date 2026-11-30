import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { objectives, type GameMode, type Player, type RoomPublic, type Stroke } from '@drawing-heist/shared';
import { db, initializeDatabase, saveMatch, upsertProfile } from './services/database.js';
import { cacheRoom, closeRoomCache, initializeRoomCache, initializeSocketAdapter } from './services/room-cache.js';

type Room = RoomPublic & { roles: Map<string, 'artist' | 'saboteur'>; votes: Map<string, string>; queue: Promise<void>; objective: typeof objectives[number] };
const rooms = new Map<string, Room>();
const seats = new Map<string, { code: string; playerId: string }>();
const instanceId = process.env.INSTANCE_ID || crypto.randomUUID();
let actions = 0, rejectedActions = 0, shuttingDown = false;
const app = express(); const http = createServer(app); const io = new Server(http, { cors: { origin: '*' } });
app.get('/health', async (_, res) => {
  const started = performance.now();
  try { if (db) await db.query('SELECT 1'); } catch { /* reported below */ }
  res.json({ ok: !shuttingDown, instanceId, rooms: rooms.size, postgres: Boolean(process.env.DATABASE_URL), redis: Boolean(process.env.REDIS_URL), postgresLatencyMs: db ? Math.round(performance.now() - started) : null });
});
app.get('/metrics', (_, res) => { res.type('text/plain').send(`# TYPE drawing_heist_connected_sockets gauge\ndrawing_heist_connected_sockets ${io.engine.clientsCount}\n# TYPE drawing_heist_rooms gauge\ndrawing_heist_rooms ${rooms.size}\n# TYPE drawing_heist_actions_total counter\ndrawing_heist_actions_total ${actions}\n# TYPE drawing_heist_rejected_actions_total counter\ndrawing_heist_rejected_actions_total ${rejectedActions}\n`); });
const code = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const publicRoom = (r: Room) => ({ code:r.code, phase:r.phase, mode:r.mode, players:r.players, hostId:r.hostId, round:r.round, endsAt:r.endsAt, strokes:r.strokes });
const enqueue = (r: Room, fn: () => void) => { r.queue = r.queue.then(fn).catch(console.error); };
function emitRoom(r: Room) { const snapshot = publicRoom(r); cacheRoom(snapshot); io.to(r.code).emit('room_updated', snapshot); }
function beginDrawing(r: Room) { r.phase='drawing'; r.endsAt=Date.now()+120_000; emitRoom(r); io.to(r.code).emit('drawing_started'); setTimeout(() => enqueue(r,()=> { if(r.phase==='drawing') startDiscussion(r); }),120_100); }
function startDiscussion(r: Room) { r.phase='discussion'; r.endsAt=Date.now()+60_000; emitRoom(r); io.to(r.code).emit('discussion_started'); setTimeout(()=>enqueue(r,()=> {if(r.phase==='discussion') startVoting(r)}),60_100); }
function startVoting(r: Room) { r.phase='voting'; r.endsAt=Date.now()+45_000; r.votes.clear(); emitRoom(r); io.to(r.code).emit('voting_started'); setTimeout(()=>enqueue(r,()=> {if(r.phase==='voting') results(r)}),45_100); }
function results(r: Room) { r.phase='results'; const sabotage=[...r.roles].filter(([,v])=>v==='saboteur').map(([id])=>id); const tally=Object.fromEntries(r.players.map(p=>[p.id,0])); r.votes.forEach(v=>tally[v]++); const most=Object.entries(tally).sort((a,b)=>b[1]-a[1])[0]?.[0]; r.players.forEach(p=>{const sab=sabotage.includes(p.id); p.score += sab ? (most && !sabotage.includes(most) ? 5:0) : (r.votes.get(p.id) && sabotage.includes(r.votes.get(p.id)!) ? 3:0)}); emitRoom(r); io.to(r.code).emit('results_announced',{ saboteurs:sabotage, tally, objective:r.objective }); void saveMatch({ id: crypto.randomUUID(), roomCode:r.code, mode:r.mode, objective:r.objective.title, saboteurs:sabotage, tally, players:r.players.map(p=>({id:p.id,name:p.name,score:p.score,role:r.roles.get(p.id) ?? 'artist'})) }).catch(error=>console.error('Could not persist match:',error.message)); }
io.on('connection', socket => {
  if (shuttingDown) { socket.disconnect(true); return; }
  const playerToken = typeof socket.handshake.auth.playerToken === 'string' ? socket.handshake.auth.playerToken : crypto.randomUUID();
  socket.on('create_room', ({name,avatar,mode='classic'}:{name:string;avatar:string;mode?:GameMode}, ack) => { actions++; let c=code(); while(rooms.has(c))c=code(); const p:Player={id:socket.id,name:name.slice(0,18)||'Masterpiece',avatar:avatar||'🎨',score:0,connected:true,isHost:true}; const r:Room={code:c,phase:'lobby',mode,players:[p],hostId:p.id,round:0,strokes:[],roles:new Map(),votes:new Map(),queue:Promise.resolve(),objective:objectives[0]}; rooms.set(c,r); seats.set(playerToken,{code:c,playerId:p.id}); cacheRoom(publicRoom(r)); void upsertProfile(p).catch(error=>console.error('Could not save profile:',error.message)); socket.join(c); ack?.({ok:true,room:publicRoom(r),playerId:socket.id,playerToken}); });
  socket.on('join_room', ({code:raw,name,avatar}:{code:string;name:string;avatar:string},ack) => { const r=rooms.get(raw.toUpperCase()); if(!r || r.phase!=='lobby' || r.players.length>=10)return ack?.({ok:false,error:'That room is unavailable.'}); const p:Player={id:socket.id,name:name.slice(0,18)||'Guest Artist',avatar:avatar||'✨',score:0,connected:true,isHost:false}; r.players.push(p); seats.set(playerToken,{code:r.code,playerId:p.id}); void upsertProfile(p).catch(error=>console.error('Could not save profile:',error.message)); socket.join(r.code); emitRoom(r); ack?.({ok:true,room:publicRoom(r),playerId:socket.id,playerToken}); });
  socket.on('rejoin_room', (_:unknown, ack) => { const seat=seats.get(playerToken); const r=seat && rooms.get(seat.code); const p=r?.players.find(player=>player.id===seat?.playerId); if(!r || !p) return ack?.({ok:false}); const oldId=p.id; p.id=socket.id; p.connected=true; if(r.hostId===oldId)r.hostId=socket.id; const role=r.roles.get(oldId); if(role){r.roles.delete(oldId);r.roles.set(socket.id,role);} r.strokes.forEach(stroke=>{if(stroke.authorId===oldId)stroke.authorId=socket.id}); seats.set(playerToken,{code:r.code,playerId:socket.id}); socket.join(r.code); emitRoom(r); ack?.({ok:true,room:publicRoom(r),playerId:socket.id}); });
  socket.on('start_game', ({code}:{code:string},ack) => { const r=rooms.get(code); if(!r||r.hostId!==socket.id||r.players.length<4||r.phase!=='lobby')return ack?.({ok:false,error:'A heist needs at least 4 players.'}); enqueue(r,()=>{r.round++;r.strokes=[];r.objective=objectives[Math.floor(Math.random()*objectives.length)];r.phase='reveal'; const n=r.mode==='double'?2:1; const shuffled=[...r.players].sort(()=>Math.random()-.5);r.roles=new Map(r.players.map(p=>[p.id,shuffled.slice(0,n).some(x=>x.id===p.id)?'saboteur':'artist'])); r.players.forEach(p=>io.to(p.id).emit('role_assigned',{role:r.roles.get(p.id),objective:r.roles.get(p.id)==='saboteur'?r.objective.sabotage:r.objective.title}));emitRoom(r);setTimeout(()=>enqueue(r,()=>{if(r.phase==='reveal')beginDrawing(r)}),4500)});ack?.({ok:true}); });
  socket.on('draw_stroke', ({code,stroke}:{code:string;stroke:Stroke},ack) => { const r=rooms.get(code); if(!r||r.phase!=='drawing'||stroke.authorId!==socket.id||r.strokes.some(s=>s.id===stroke.id))return ack?.({ok:false}); enqueue(r,()=>{r.strokes.push({...stroke,points:stroke.points.slice(0,800)});io.to(r.code).emit('drawing_updated',r.strokes[r.strokes.length-1])});ack?.({ok:true}); });
  socket.on('undo_stroke',({code}:{code:string})=>{const r=rooms.get(code);if(!r||r.phase!=='drawing')return;enqueue(r,()=>{for(let i=r.strokes.length-1;i>=0;i--)if(r.strokes[i].authorId===socket.id){r.strokes.splice(i,1);break} io.to(r.code).emit('canvas_snapshot',r.strokes)})});
  socket.on('cursor_move',({code,x,y}:{code:string;x:number;y:number})=>socket.to(code).emit('player_cursor_updated',{id:socket.id,x,y}));
  socket.on('send_chat',({code,text}:{code:string;text:string})=>{const r=rooms.get(code);const p=r?.players.find(p=>p.id===socket.id);if(r&&p&&['discussion','voting'].includes(r.phase)&&text.trim())io.to(code).emit('chat_received',{id:crypto.randomUUID(),name:p.name,avatar:p.avatar,text:text.slice(0,220)})});
  socket.on('submit_vote',({code,target}:{code:string;target:string},ack)=>{const r=rooms.get(code);if(!r||r.phase!=='voting'||target===socket.id||!r.players.some(p=>p.id===target))return ack?.({ok:false});enqueue(r,()=>{r.votes.set(socket.id,target);io.to(socket.id).emit('vote_received_status',{ok:true});if(r.votes.size===r.players.length)results(r)});ack?.({ok:true})});
  socket.on('disconnect',()=>rooms.forEach(r=>{const p=r.players.find(p=>p.id===socket.id);if(p){p.connected=false;emitRoom(r)}}));
});
async function shutdown(signal: string) { if (shuttingDown) return; shuttingDown = true; console.info(`${signal}: draining Drawing Heist ${instanceId}`); io.close(); await new Promise<void>(resolve => http.close(() => resolve())); await closeRoomCache(); await db?.end(); process.exit(0); }
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
const port = Number(process.env.PORT || 3001);
Promise.all([initializeDatabase(), initializeRoomCache()]).then(() => initializeSocketAdapter(io)).catch(error => console.error('Persistence initialization failed:', error.message)).finally(() => http.listen(port,()=>console.log(`Drawing Heist ${instanceId} on :${port}`)));
