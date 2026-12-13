// Bug Buddy demo: a tiny shopping cart. It starts clean. Break it and watch.

export function cartTotal(items) {
  let total = 0;
  for (const item of items) {
    total += item.price * item.quantity;
  }
  return total;
}

export function applyDiscount(total, percent) {
  return total - total * (percent / 100);
}
