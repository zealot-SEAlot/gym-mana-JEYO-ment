// How many of each plate a count loads onto the start screen's bar (Barbell.tsx).
// The plates of a competition set, heaviest first
export const PLATES = [25, 20, 15, 10, 5, 1] as const;
export type Plate = (typeof PLATES)[number];

/** The fewest plates that add up to count, heaviest first, the way a lifter loads a bar. */
export function platesFor(count: number): Plate[] {
  let left = count;
  return PLATES.flatMap((plate) => {
    const howMany = Math.floor(left / plate);
    left %= plate;
    return Array.from({ length: howMany }, () => plate);
  });
}
