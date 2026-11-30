import { createClient } from 'redis';
import type { RoomPublic } from '@drawing-heist/shared';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Server } from 'socket.io';

const url = process.env.REDIS_URL;
const client = url ? createClient({ url }) : undefined;
let ready = false;
let pubClient: ReturnType<typeof createClient> | undefined;
let subClient: ReturnType<typeof createClient> | undefined;

export async function initializeRoomCache() {
  if (!client) { console.info('REDIS_URL not set; using in-memory room store.'); return; }
  client.on('error', error => console.error('Redis error:', error.message));
  await client.connect(); ready = true; console.info('Redis room cache ready.');
}

/** Enables cross-instance Socket.IO broadcasts when Redis is configured. */
export async function initializeSocketAdapter(io: Server) {
  if (!url) { console.warn('Redis adapter disabled; scaling is unavailable without REDIS_URL.'); return; }
  pubClient = createClient({ url }); subClient = pubClient.duplicate();
  await Promise.all([pubClient.connect(), subClient.connect()]);
  io.adapter(createAdapter(pubClient, subClient));
  console.info('Socket.IO Redis adapter ready.');
}

export async function closeRoomCache() {
  await Promise.all([client?.isOpen ? client.quit() : undefined, pubClient?.isOpen ? pubClient.quit() : undefined, subClient?.isOpen ? subClient.quit() : undefined]);
  ready = false;
}

export function cacheRoom(room: RoomPublic) {
  if (!ready || !client) return;
  void client.set(`drawing-heist:room:${room.code}`, JSON.stringify(room), { EX: 60 * 60 * 6 }).catch(error => console.error('Redis write failed:', error.message));
}
