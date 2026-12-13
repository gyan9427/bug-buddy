// Bugs that no diagnostic reports: the code is valid but wrong.

/** Should return the last item. */
export function last(items) {
  return items[items.length];
}

/** Should add up every price. */
export function sum(prices) {
  let total = 0;
  for (let i = 1; i < prices.length; i++) total += prices[i];
  return total;
}

/** Should sort numbers from small to large, without changing the input. */
export function sorted(numbers) {
  return numbers.sort();
}
