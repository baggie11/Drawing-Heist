export type GameMode = 'classic' | 'double' | 'chaos';
export type Phase = 'lobby' | 'reveal' | 'drawing' | 'discussion' | 'voting' | 'results';
export type Player = { id: string; name: string; avatar: string; score: number; connected: boolean; isHost: boolean };
export type Point = { x: number; y: number };
export type Stroke = { id: string; authorId: string; color: string; size: number; eraser?: boolean; points: Point[]; createdAt: number };
export type RoomPublic = { code: string; phase: Phase; mode: GameMode; players: Player[]; hostId: string; round: number; endsAt?: number; strokes: Stroke[] };
export const objectives = [
  { title: 'A beautiful beach', sabotage: 'Secretly make the beach feel dangerous.' },
  { title: 'A cozy neighborhood café', sabotage: 'Subtly turn the café into a suspicious hideout.' },
  { title: 'A magical forest', sabotage: 'Make the forest feel slightly cursed.' },
  { title: 'A birthday party', sabotage: 'Include quiet signs that the party is going wrong.' }
];
