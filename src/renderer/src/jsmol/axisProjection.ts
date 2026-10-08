export interface ProjectedAxis { x: number; y: number; z: number }

// Use JSmol's Cartesian cell vectors so nonorthogonal and reoriented cells
// match the structure, instead of assuming a Cartesian a/b/c triad.
export function projectCrystalAxes(orientation: unknown, cell: unknown): ProjectedAxis[] | null {
  const matrix = (orientation as { rotationMatrix?: number[][] } | null)?.rotationMatrix;
  const vectors = (cell as { oabc?: unknown[] } | null)?.oabc;
  if (!Array.isArray(matrix) || matrix.length !== 3 ||
      matrix.some(row => !Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite)) ||
      !Array.isArray(vectors) || vectors.length < 4) return null;
  const result: ProjectedAxis[] = [];
  for (const value of vectors.slice(1, 4)) {
    const p = value as { x?: number; y?: number; z?: number };
    const v = Array.isArray(value) ? value.slice(0, 3) : [p?.x, p?.y, p?.z];
    if (v.length !== 3 || !v.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
    const length = Math.hypot(...v as number[]);
    if (length < 1e-9) return null;
    const rotated = matrix.map(row => row.reduce((sum, n, i) => sum + n * v[i]!, 0) / length);
    // Screen coordinates increase downward; JSmol model coordinates increase upward.
    result.push({ x: rotated[0], y: -rotated[1], z: rotated[2] });
  }
  return result;
}
