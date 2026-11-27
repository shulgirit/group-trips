/**
 * Scores for quiz / bingo / leaderboard from stored block data rows (tripBlockData). Pure, so the server computes
 * them and tests pin them down.
 */

export interface BlockDataRow {
  blockId: string;
  scope: "trip" | "family" | "user";
  ownerKey: string;
  key: string;
  value: unknown;
}

export interface ScoreSource {
  blockId: string;
  type: "quiz" | "bingo";
  /** bingo: points per ticked cell (default 10) */
  pointsPerCell?: number;
  /** bingo: grid size (a full line adds a bonus) */
  size?: number;
  cellIds?: string[];
}

const LINE_BONUS = 20;

/** Bingo lines (rows, columns, two diagonals) fully ticked. */
export function bingoLines(size: number, cellIds: string[], done: Set<string>): number {
  if (cellIds.length !== size * size) return 0;
  const at = (row: number, col: number) => done.has(cellIds[row * size + col]);
  let lines = 0;
  for (let i = 0; i < size; i++) {
    if (Array.from({ length: size }, (_, j) => at(i, j)).every(Boolean)) lines++;
    if (Array.from({ length: size }, (_, j) => at(j, i)).every(Boolean)) lines++;
  }
  if (Array.from({ length: size }, (_, i) => at(i, i)).every(Boolean)) lines++;
  if (Array.from({ length: size }, (_, i) => at(i, size - 1 - i)).every(Boolean)) lines++;
  return lines;
}

/** Points per owner (user id or family id) across the sources. */
export function scoreboard(rows: BlockDataRow[], sources: ScoreSource[]): Map<string, number> {
  const totals = new Map<string, number>();
  const add = (owner: string, points: number) => totals.set(owner, (totals.get(owner) ?? 0) + points);
  for (const source of sources) {
    const mine = rows.filter((row) => row.blockId === source.blockId);
    if (source.type === "quiz") {
      for (const row of mine) {
        const value = row.value as { points?: unknown } | null;
        add(row.ownerKey, typeof value?.points === "number" ? value.points : 0);
      }
    } else {
      const byOwner = new Map<string, Set<string>>();
      for (const row of mine) {
        if (!(row.value as { done?: unknown } | null)?.done) continue;
        if (!byOwner.has(row.ownerKey)) byOwner.set(row.ownerKey, new Set());
        byOwner.get(row.ownerKey)!.add(row.key);
      }
      for (const [owner, done] of byOwner) {
        const lines = source.size && source.cellIds ? bingoLines(source.size, source.cellIds, done) : 0;
        add(owner, done.size * (source.pointsPerCell ?? 10) + lines * LINE_BONUS);
      }
    }
  }
  return totals;
}
