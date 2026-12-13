export interface Product {
  name: string;
  price: number;
}

export const featured: Product = {
  name: 'Butterfly net',
  price: 12.5,
};

export function formatPrice(product: Product): string {
  return `${product.name}: $${product.price.toFixed(2)}`;
}
