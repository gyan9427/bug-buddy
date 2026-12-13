// Bug: two values are computed and never read.
export function initials(name) {
  const upper = name.toUpperCase();
  const length = name.length;
  return name[0];
}
