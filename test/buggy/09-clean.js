// Control: nothing is wrong here, so no insect should appear.
export function clamp(value, low, high) {
  return Math.min(Math.max(value, low), high);
}
