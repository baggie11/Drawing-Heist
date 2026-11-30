import { createClient } from 'redis';
import type { RoomPublic } from '@drawing-heist/shared';

const url = process.env.REDIS_URL;
const client = url ? createClient({ url }) : undefined;
let ready = false;

export async function initializeRoomCache() {
  if (!client) { console.info('REDIS_URL not set; using in-memory room store.'); return; }
  client.on('error', error => console.error('Redis error:', error.message));
  await client.connect(); ready = true; console.info('Redis room cache ready.');
}

export function cacheRoom(room: RoomPublic) {
  if (!ready || !client) return;
  void client.set(`drawing-heist:room:${room.code}`, JSON.stringify(room), { EX: 60 * 60 * 6 }).catch(error => console.error('Redis write failed:', error.message));
}
