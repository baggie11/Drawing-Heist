# Drawing Heist

Drawing Heist is a real-time multiplayer social-deduction drawing game. Players cooperate on one shared canvas while secretly trying to identify the Saboteur, whose job is to subtly derail the masterpiece.

| | |
| --- | --- |
| Players | 4–10 per private room |
| Round length | About 4 minutes once the host starts |
| Client | `http://localhost:5173` |
| Game server | `http://localhost:3001` (health check at `/health`) |
| Prerequisites | Node.js 20+, Docker Desktop |

## What’s included

- Private rooms for 4–10 players with shareable four-letter codes
- Secret Artist and Saboteur roles, assigned privately at the start of each round
- Classic Heist, Double Agent, and Chaos Mode selection
- Real-time Socket.IO drawing using normalized canvas coordinates
- Simultaneous strokes, player-owned undo, colors, brush sizes, and eraser
- Timed role reveal, drawing, discussion, voting, scoring, and results
- Discussion/voting chat with server-side phase and length validation
- Server-side validation for game phases, strokes, duplicates, and votes
- Responsive, hand-drawn sketchbook interface
- PostgreSQL persistence for player profiles and completed matches
- Redis-backed public room snapshots with a six-hour TTL

## Stack

| Area | Technology |
| --- | --- |
| Client | React, TypeScript, Vite, Framer Motion, HTML Canvas |
| Server | Node.js, Express, TypeScript, Socket.IO |
| Data | PostgreSQL 16, Redis 7 |
| Local services | Docker Compose |

## Quick start

1. Install JavaScript dependencies.

   ```bash
   npm install
   ```

2. Start PostgreSQL and Redis.

   ```bash
   docker compose up -d
   ```

3. Create the server environment file from the example.

   PowerShell:

   ```powershell
   Copy-Item .env.example server\.env
   ```

   macOS/Linux:

   ```bash
   cp .env.example server/.env
   ```

4. Start the client and game server.

   ```bash
   npm run dev
   ```

5. Open `http://localhost:5173`, create a room, and share its code. Open four browser tabs or use four devices to hit the minimum player count; the host can then start the heist.

The server exposes `GET http://localhost:3001/health`, which reports the open room count and whether PostgreSQL/Redis are configured.

## How a round works

The server owns the clock and advances phases automatically. All game-changing actions are serialized per room.

| Phase | Duration | What happens |
| --- | --- | --- |
| Lobby | Until the host starts | Players join with a display name and disguise. The host needs at least 4 players (10 maximum). |
| Reveal | 4.5 seconds | Roles are assigned privately: Artists get the objective, Saboteurs get a covert sabotage goal. |
| Drawing | 2 minutes | Everyone draws on the same canvas. Strokes are broadcast as they happen; each player can undo only their own latest stroke. |
| Discussion | 60 seconds | The canvas stays visible and the chat opens so the crew can debate the evidence. New strokes are rejected. |
| Voting | 45 seconds | Each player submits one private vote for another player. Self-votes and unknown targets are rejected. Results are calculated as soon as everyone has voted. |
| Results | Until the next heist | Saboteurs, the vote tally, and the scoreboard are revealed; the match is saved if PostgreSQL is configured. |

## Game modes

| Mode | Saboteurs | Behavior |
| --- | --- | --- |
| Classic Heist | 1 | One hidden saboteur works against the crew. |
| Double Agent | 2 | Two players secretly coordinate the sabotage. |
| Chaos Mode | 1 | Selectable in the UI; currently uses the Classic rules (no extra drawing rules are implemented yet). |

The mode is chosen when the room is created. See [Known limitations](#known-limitations) for the lobby picker behavior.

## Controls

- **Draw:** drag on the shared canvas with a pointer; pick a color, brush size (2–28), or eraser from the toolbar.
- **Undo:** removes only your most recent stroke; other players’ work is untouched.
- **Room code:** copy it from the header to invite players.
- **Chat:** available during discussion and voting; messages are capped at 220 characters.
- **Start:** only the room host can start a heist, and only with 4+ players.

## Scoring

- **Artists** earn 3 points if their vote targets a Saboteur.
- **Saboteurs** earn 5 points if the plurality of votes lands on a non-Saboteur.
- Ties in the plurality are resolved by player order (the first player with the top tally).
- Final scores are written to player profiles (`total_score`, `games_played`) in PostgreSQL when a match is saved.

## Environment variables

The server loads `server/.env` automatically; variables exported in the shell also work.

| Variable | Read by | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Server | unset | PostgreSQL connection string for profiles and match history. Persistence is disabled when unset. |
| `REDIS_URL` | Server | unset | Redis connection string for public room snapshots. The cache is disabled when unset. |
| `VITE_SERVER_URL` | Client | `http://localhost:3001` | Socket.IO server URL. Set it when the client is opened from another device or deployed separately. |

`VITE_SERVER_URL` is read by Vite at build/dev time and belongs in `client/.env` (or the build environment), not `server/.env`.

```dotenv
DATABASE_URL=postgresql://drawing_heist:drawing_heist_local@localhost:5432/drawing_heist
REDIS_URL=redis://localhost:6379
```

Without `DATABASE_URL` and `REDIS_URL`, the game still runs with in-memory room state, but profiles, match history, and Redis snapshots are disabled.

## HTTP and Socket.IO API

### HTTP

| Endpoint | Response |
| --- | --- |
| `GET /health` | `{ ok, rooms, postgres, redis }` — useful for confirming the server and persistence configuration. |

### Client → server events

| Event | Payload | Acknowledgement |
| --- | --- | --- |
| `create_room` | `{ name, avatar, mode }` | `{ ok, room, playerId }` or `{ ok: false, error }` |
| `join_room` | `{ code, name, avatar }` | `{ ok, room, playerId }` or `{ ok: false, error }` |
| `start_game` | `{ code }` | `{ ok }` or `{ ok: false, error }` (host only, 4+ players) |
| `draw_stroke` | `{ code, stroke }` | `{ ok }` — rejected outside the drawing phase, for other players’ strokes, or for duplicate stroke IDs |
| `undo_stroke` | `{ code }` | None — removes the sender’s latest stroke and broadcasts a canvas snapshot |
| `send_chat` | `{ code, text }` | None — accepted only during discussion/voting |
| `submit_vote` | `{ code, target }` | `{ ok }` — one vote per player, no self-votes |
| `cursor_move` | `{ code, x, y }` | None — server-side hook that relays `player_cursor_updated` |

### Server → client events

| Event | Payload |
| --- | --- |
| `room_updated` | Public room snapshot: `code`, `phase`, `mode`, `players`, `hostId`, `round`, `endsAt`, `strokes` |
| `role_assigned` | `{ role, objective }` — sent privately to each player |
| `drawing_started`, `discussion_started`, `voting_started` | Phase transitions |
| `drawing_updated` | A newly accepted stroke |
| `canvas_snapshot` | Full stroke list after an undo |
| `chat_received` | `{ id, name, avatar, text }` |
| `vote_received_status` | `{ ok: true }` for the voter |
| `results_announced` | `{ saboteurs, tally, objective }` |
| `player_cursor_updated` | `{ id, x, y }` — relayed by the server; the current client does not render remote cursors |

## Docker data services

`docker-compose.yml` runs the following local services:

| Service | Address | Purpose |
| --- | --- | --- |
| PostgreSQL | `localhost:5432` | Player profiles and completed-match records |
| Redis | `localhost:6379` | Cached public room snapshots |

Both use named Docker volumes, so data remains after containers stop.

```bash
docker compose up -d       # start services
docker compose ps          # inspect status
docker compose down        # stop containers, retain data
docker compose down -v     # stop containers and delete local data volumes
```

> `docker compose down -v` permanently deletes local PostgreSQL and Redis data.

The server creates `player_profiles`, `matches`, and `match_players` automatically on startup.

## Scaling mode

The scale configuration targets the friends/portfolio tier: **50 rooms, about 400 concurrent players, and two server instances**. Redis enables the Socket.IO adapter, so broadcasts reach clients attached to either instance. Clients use WebSocket-only Socket.IO transport; nginx forwards WebSocket upgrade headers, so cookie-based sticky sessions are not required.

```bash
docker compose -f docker-compose.scale.yml up --build
```

The scale entry point is `http://localhost:3001`; nginx forwards traffic to `server-1` and `server-2`. Give every deployed server a unique `INSTANCE_ID` and the same `DATABASE_URL` and `REDIS_URL`.

Useful operational endpoints:

- `GET /health` — instance ID, local room count, and persistence configuration
- `GET /metrics` — Prometheus-style socket, room, accepted-action, and rejected-action counters

For the complete room-state, lease, failure-mode, and transport design, see [docs/scaling.md](docs/scaling.md).

## Architecture

```text
client/                         React/Vite interface and interactive canvas
  src/main.tsx                  Game screens, Socket.IO client, drawing logic
  src/styles.css                Base visual system
  src/layout-fixes.css          Responsive landing-page layout
  vite.config.ts                Dev server on port 5173
server/                         Express and Socket.IO game server
  src/index.ts                  Room lifecycle, phases, validation, events
  src/services/database.ts      PostgreSQL profiles and match persistence
  src/services/room-cache.ts    Redis room-snapshot cache
shared/                         Shared game types and objectives
docker-compose.yml              Local PostgreSQL and Redis services
```

### Multiplayer model

The server remains authoritative for active rooms and serializes game-changing actions per room. Clients transmit drawing strokes, not canvas images. Each client keeps an ordered local stroke list so concurrent drawing events render cumulatively. Strokes use normalized `0–1` coordinates and are capped at 800 points each. The server validates ownership, phase, and duplicate stroke IDs; players can undo only their own latest stroke; votes are limited to one valid target per player.

Active room objects stay in memory for low-latency gameplay. Each public room snapshot is also written to Redis with a six-hour TTL, establishing a shared-state foundation for recovery and eventual multi-instance coordination. PostgreSQL stores player profiles and completed rounds.

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Starts both the Vite client and Socket.IO server. |
| `npm run build` | Type-checks and builds the client (`client/dist`) and server (`server/dist`). |
| `npm run dev --workspace client` | Starts only the client. |
| `npm run dev --workspace server` | Starts only the game server. |
| `npm run build --workspace client` | Builds only the client. |
| `npm run build --workspace server` | Compiles only the server. |

## Troubleshooting

- **Client cannot connect:** confirm the server is listening on port 3001 and that remote devices use `VITE_SERVER_URL` with a reachable host. Check `GET /health`.
- **“A heist needs at least 4 players”:** a heist requires 4–10 players in the lobby and can only be started by the host.
- **No profiles or match history:** set `DATABASE_URL`, restart the server, and confirm `postgres: true` in `/health`.
- **No Redis snapshots:** set `REDIS_URL`, restart the server, and confirm `redis: true` in `/health`.
- **Rooms disappear after a server restart:** active rooms are memory-only. Redis holds snapshots as a cache for future recovery, not automatic restoration.
- **Drawing or chat seems ignored:** both are phase-restricted. Drawing works only during the drawing phase; chat works only during discussion and voting.

## Known limitations

- Chaos Mode is currently a Classic Heist with one Saboteur; the “unexpected drawing rules” shown in the UI are not implemented yet.
- Changing the mode in the lobby updates only the UI selection. The server uses the mode chosen when the room was created.
- There is no production `start` script or automated test suite yet; serve `client/dist` statically and run the compiled server separately for production deployments.
