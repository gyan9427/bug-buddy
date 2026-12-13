// Bug: two names that were never declared.
export function total(prices) {
  let sum = 0;
  for (const price of prices) sum += price;
  return sum + shipping + taxx;
}
