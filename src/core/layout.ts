export interface Perch {
  key: string;
  line: number;
  character: number;
}

export interface Point {
  x: number;
  y: number;
}

export const INSECT_SIZE = 22;
export const GUTTER = 34;
/** Short files are drawn as if they had this many lines, so line 2 is not half way down. */
export const MIN_MAP_LINES = 16;

/**
 * Shares the on-screen cap between issues: every issue gets one insect before
 * any gets a second, so no bug is left without one while others have three.
 */
export function allocateInsects<T extends { insects: number }>(issues: readonly T[], max: number): { issue: T; n: number }[] {
  const result: { issue: T; n: number }[] = [];
  const most = Math.max(0, ...issues.map((i) => i.insects));
  for (let n = 0; n < most; n++) {
    for (const issue of issues) {
      if (n < issue.insects && result.length < max) result.push({ issue, n });
    }
  }
  return result;
}

export function lineToY(line: number, lineCount: number, height: number): number {
  const lines = Math.max(lineCount, MIN_MAP_LINES);
  return ((Math.min(line, lines - 1) + 0.5) / lines) * height;
}

/**
 * Places insects on the code map. y is always the issue's own line; an insect
 * that would cover another moves right to the first free column.
 */
export function layoutPerches(
  perches: readonly Perch[],
  lineCount: number,
  width: number,
  height: number,
): Map<string, Point> {
  const result = new Map<string, Point>();
  const columns = Math.max(1, Math.floor((width - GUTTER) / INSECT_SIZE));
  const ordered = [...perches].sort((a, b) => a.line - b.line || a.character - b.character);
  for (const perch of ordered) {
    const y = Math.min(Math.max(lineToY(perch.line, lineCount, height), INSECT_SIZE / 2), height - INSECT_SIZE / 2);
    const near = [...result.values()].filter((p) => Math.abs(p.y - y) < INSECT_SIZE * 0.8);
    const crowd = (column: number) => near.filter((p) => p.x === GUTTER + INSECT_SIZE / 2 + column * INSECT_SIZE).length;
    let best = 0;
    for (let column = 1; column < columns && crowd(best) > 0; column++) {
      if (crowd(column) < crowd(best)) best = column;
    }
    result.set(perch.key, { x: GUTTER + INSECT_SIZE / 2 + best * INSECT_SIZE, y });
  }
  return result;
}
