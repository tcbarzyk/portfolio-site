/** How far a tap fell from the nearest beat, in seconds; negative is early. */
export function beatError(time: number, firstBeat: number, beatSeconds: number): number {
  const beats = (time - firstBeat) / beatSeconds;
  return (beats - Math.round(beats)) * beatSeconds;
}

/** The offset the taps point to, in milliseconds. The median shrugs off a few stray ones. */
export function suggestedOffset(errors: readonly number[]): number {
  const sorted = [...errors].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(median * 1000) || 0;
}
