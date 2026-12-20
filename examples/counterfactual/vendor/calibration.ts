// Three private calibration schemes with different raw scores.
export const linear = (x: number) => x
export const shifted = (x: number) => (x % 4 === 3 ? x - 3 : x + 1)
export const mirrored = (x: number) => (x & ~3) + 3 - (x % 4)
