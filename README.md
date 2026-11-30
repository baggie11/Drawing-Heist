# Drawing Heist

Drawing Heist is a real-time multiplayer social-deduction drawing game. Players cooperate on one shared canvas while secretly trying to identify the Saboteur, whose job is to subtly derail the masterpiece.

## What’s included

- Private rooms for 4–10 players
- Secret Artist and Saboteur roles
- Classic Heist, Double Agent, and Chaos Mode selection
- Real-time Socket.IO drawing using normalized canvas coordinates
- Simultaneous strokes, player-owned undo, colors, brush sizes, and eraser
- Timed role reveal, drawing, discussion, voting, scoring, and results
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

Prerequisites: Node.js 20+ and Docker Desktop.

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

Open `http://localhost:5173`. The game server runs at `http://localhost:3001`.

Open four browser tabs or devices, create a room, and share its code. A host can start the heist once four players have joined.

## Environment variables

The server reads `server/.env` automatically.

```dotenv
DATABASE_URL=postgresql://drawing_heist:drawing_heist_local@localhost:5432/drawing_heist
REDIS_URL=redis://localhost:6379
```

Without these variables, the game still runs with in-memory room state, but profiles, match history, and Redis snapshots are disabled.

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

## Gameplay

1. Pick a display name and disguise.
2. Create or join a private room.
3. Artists receive the public drawing objective; Saboteurs receive a private sabotage objective.
4. Draw together while watching for suspicious contributions.
5. Discuss the final image and submit one private vote.
6. Reveal the Saboteur, vote distribution, and updated scores.

## Architecture

```text
client/                         React/Vite interface and interactive canvas
  src/main.tsx                  Game screens, Socket.IO client, drawing logic
  src/styles.css                Base visual system
  src/layout-fixes.css          Responsive landing-page layout
server/                         Express and Socket.IO game server
  src/index.ts                  Room lifecycle, phases, validation, events
  src/services/database.ts      PostgreSQL profiles and match persistence
  src/services/room-cache.ts    Redis room-snapshot cache
shared/                         Shared game types and objectives
docker-compose.yml              Local PostgreSQL and Redis services
```

### Multiplayer model

The server remains authoritative for active rooms and serializes game-changing actions per room. Clients transmit drawing strokes, not canvas images. Each client keeps an ordered local stroke list so concurrent drawing events render cumulatively. The server validates ownership, phase, and duplicate stroke IDs; players can undo only their own latest stroke; votes are limited to one valid target per player.

Active room objects stay in memory for low-latency gameplay. Each public room snapshot is also written to Redis, establishing a shared-state foundation for recovery and eventual multi-instance coordination. PostgreSQL stores player profiles and completed rounds.

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Starts both the Vite client and Socket.IO server. |
| `npm run build` | Type-checks and creates production builds. |
| `npm run dev --workspace client` | Starts only the client. |
| `npm run dev --workspace server` | Starts only the game server. |
