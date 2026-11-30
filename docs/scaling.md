# Scaling Drawing Heist

## Target tiers

| Tier | Concurrent rooms | Concurrent players | Instances |
| --- | ---: | ---: | ---: |
| Friends / portfolio demo | 50 | 400 | 2 |
| Public beta | 500 | 4,000 | 3 |
| Stretch | 2,000 | 16,000 | 4+ |

The default scale Compose stack starts two game-server instances. A room holds 4–10 players; capacity planning uses an average of eight players per room.

## Active state model

Redis is the shared authority whenever `REDIS_URL` is configured.

- `drawing-heist:room:<code>` holds a JSON room document and a monotonic `version`.
- `drawing-heist:strokes:<code>` holds capped, ordered stroke events.
- `drawing-heist:active-rooms` is a sorted set scored by `endsAt`, used by every instance’s sweeper.
- `drawing-heist:lease:room:<code>` is a short timer-ownership lease.
- Local memory is only a read-through cache for short-lived socket handling; it is never trusted after a Redis write fails or conflicts.

Game-changing updates use Redis optimistic concurrency (`WATCH` / `MULTI`) against `version`. A conflict reloads and retries. This serializes joins, starts, strokes, undo, chat, votes, and phase transitions across instances without relying on an in-process queue.

## Phase advancement and failure handling

Every instance runs a one-second sweeper. It reads due rooms from `active-rooms`, then tries:

```text
SET drawing-heist:lease:room:<code> <instance-id> NX PX 5000
```

Only the lease holder may attempt a transition. The transition checks both the expected `(round, phase)` and the deadline before changing state, so late sweepers cannot double-advance or skip phases. The new deadline is written back to the sorted set atomically with the new state.

If the lease holder crashes, its lease expires in at most five seconds. Another instance claims the lease on the next sweep and performs the single valid compare-and-set transition. Clients may observe a small timer delay, but not a duplicated phase or a lost room.

## Socket transport and load balancing

The client is configured for **WebSocket-only** transport. This avoids HTTP long-polling affinity requirements. Nginx still forwards WebSocket upgrade headers. The Socket.IO Redis adapter fans broadcasts out to sockets connected to all game-server instances.

For deployments that re-enable polling, the load balancer must use sticky sessions.

## Persistence and idempotency

PostgreSQL stores profiles and final match records. `matches.id` is the idempotency key. The insert and profile score increments run in one transaction; a duplicate match ID is a no-op, so retries cannot double-count scores. Persistence is queued outside the socket response path.

## Known limits

- Redis JSON documents are practical at the demo and beta tiers. The stroke list is capped and can be moved to Redis Streams if audit/replay beyond the cap is required.
- Canvas snapshots are replayed from stored strokes; very large canvases may need periodic raster checkpoints.
- PostgreSQL persists completed matches only, not every drawing point.
