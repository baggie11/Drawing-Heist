import { Pool } from 'pg';

const connectionString = process.env.DATABASE_URL;
export const db = connectionString ? new Pool({ connectionString }) : undefined;

export async function initializeDatabase() {
  if (!db) { console.info('DATABASE_URL not set; PostgreSQL persistence disabled.'); return; }
  await db.query(`
    CREATE TABLE IF NOT EXISTS player_profiles (
      player_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      avatar TEXT NOT NULL,
      total_score INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS matches (
      id UUID PRIMARY KEY,
      room_code TEXT NOT NULL,
      mode TEXT NOT NULL,
      objective TEXT NOT NULL,
      saboteur_ids JSONB NOT NULL,
      vote_tally JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS match_players (
      match_id UUID REFERENCES matches(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL,
      score INTEGER NOT NULL,
      PRIMARY KEY (match_id, player_id)
    );
  `);
  console.info('PostgreSQL schema ready.');
}

export async function upsertProfile(player: { id: string; name: string; avatar: string }) {
  if (!db) return;
  await db.query(`INSERT INTO player_profiles (player_id, display_name, avatar)
    VALUES ($1, $2, $3)
    ON CONFLICT (player_id) DO UPDATE SET display_name=EXCLUDED.display_name, avatar=EXCLUDED.avatar, updated_at=NOW()`, [player.id, player.name, player.avatar]);
}

export async function saveMatch(input: { id: string; roomCode: string; mode: string; objective: string; saboteurs: string[]; tally: Record<string, number>; players: { id: string; name: string; score: number; role: string }[] }) {
  if (!db) return;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO matches (id, room_code, mode, objective, saboteur_ids, vote_tally) VALUES ($1,$2,$3,$4,$5,$6)', [input.id, input.roomCode, input.mode, input.objective, JSON.stringify(input.saboteurs), JSON.stringify(input.tally)]);
    for (const player of input.players) {
      await client.query('INSERT INTO match_players (match_id, player_id, display_name, role, score) VALUES ($1,$2,$3,$4,$5)', [input.id, player.id, player.name, player.role, player.score]);
      await client.query('UPDATE player_profiles SET total_score=total_score+$2, games_played=games_played+1, updated_at=NOW() WHERE player_id=$1', [player.id, player.score]);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
