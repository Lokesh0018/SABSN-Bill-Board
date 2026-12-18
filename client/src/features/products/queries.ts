import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { useIsOwner } from '@/stores/session';
import type { Product } from '@/types/api';

export interface ProductsData { products: Product[]; categories: string[] }
const KEY = ['products'];

/** Every product (owners also get hidden ones). Loaded once; edits update the cache in place. */
export function useProducts() {
  const owner = useIsOwner();
  return useQuery({
    // owner and staff get different lists (hidden products): never share one cache between them
    queryKey: [...KEY, owner ? 'all' : 'active'],
    queryFn: () => apiGet<ProductsData>('products', owner ? { all: '1' } : {}),
    staleTime: 5 * 60_000,
  });
}

export const activeProducts = (d?: ProductsData) => (d?.products || []).filter(p => p.active);

const sortProducts = (list: Product[]) => [...list].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

export function putProduct(p: Product) {
  queryClient.setQueriesData<ProductsData>({ queryKey: KEY }, d => {
    if (!d) return d;
    const exists = d.products.some(x => x.id === p.id);
    const products = sortProducts(exists ? d.products.map(x => (x.id === p.id ? p : x)) : [...d.products, p]);
    const categories = p.category && !d.categories.includes(p.category) ? [...d.categories, p.category] : d.categories;
    return { products, categories };
  });
}

export function dropProduct(id: number) {
  queryClient.setQueriesData<ProductsData>({ queryKey: KEY }, d => (d ? { ...d, products: d.products.filter(x => x.id !== id) } : d));
}

export const reloadProducts = () => queryClient.invalidateQueries({ queryKey: KEY });
