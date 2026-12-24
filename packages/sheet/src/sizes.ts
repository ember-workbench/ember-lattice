import is from '@sindresorhus/is'

/**
 * The limits of a column width and a row height in px. The column limits are the limits of
 * `LatticeGrid`. The collab servers (TypeScript, Python, Ruby) use the same values: keep them
 * in step.
 */
export const SIZE_LIMITS = {
  col: { min: 20, max: 2000 },
  row: { min: 16, max: 400 },
} as const

/** A size in the limits, rounded to an integer px (a half goes up, as `Math.round` does). */
export function fitSize(axis: 'col' | 'row', size: number): number {
  const { min, max } = SIZE_LIMITS[axis]
  return Math.round(Math.min(max, Math.max(min, size)))
}

/** Applies the sizes of a resize op to a size map: a number sets the size, null removes it. */
export function applySizes(
  axis: 'col' | 'row',
  old: Readonly<Record<string, number>>,
  sizes: Readonly<Record<string, number | null>>,
): Record<string, number> {
  // A map, so an ID such as `__proto__` is a plain key.
  const out = new Map(Object.entries(old))
  for (const [id, size] of Object.entries(sizes)) {
    if (is.number(size)) out.set(id, fitSize(axis, size))
    else out.delete(id)
  }
  return Object.fromEntries(out)
}
