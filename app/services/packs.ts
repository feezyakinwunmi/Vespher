// app/services/packs.ts
// Takeaway packs: a vendor's pack settings and the menu a pack can be built from.
import { supabase } from '../lib/supabase';
import type { Product } from '../types';

export interface PackSettings {
  enabled: boolean;
  fee: number;
  maxPortions: number | null;
}

export interface PackMenu {
  settings: PackSettings;
  products: Product[]; // approved, available, in stock, needs a pack
}

const OFF: PackSettings = { enabled: false, fee: 0, maxPortions: null };
const TTL = 60_000;
const cache = new Map<string, { at: number; menu: PackMenu }>();

function toProduct(p: any): Product {
  return {
    id: p.id,
    vendorId: p.vendor_id,
    name: p.name || 'Item',
    description: p.description || '',
    price: Number(p.price) || 0,
    image: p.image_url || '',
    image_url: p.image_url || undefined,
    category: p.category || 'Other',
    isAvailable: p.is_available ?? true,
    is_available: p.is_available,
    allergens: p.allergens || [],
    health_tags: p.health_tags || [],
    ingredients: p.ingredients || [],
    needs_pack: p.needs_pack !== false,
  };
}

export async function fetchPackMenu(vendorId: string, fresh = false): Promise<PackMenu> {
  const hit = cache.get(vendorId);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit.menu;

  const [{ data: vendor }, { data: rows }] = await Promise.all([
    supabase.from('vendors').select('pack_enabled, pack_fee, pack_max_portions').eq('id', vendorId).maybeSingle(),
    supabase
      .from('products')
      .select('id, vendor_id, name, description, price, image_url, category, is_available, needs_pack, approval_status, track_stock, stock_quantity, allergens, health_tags, ingredients')
      .eq('vendor_id', vendorId)
      .eq('is_available', true),
  ]);

  const settings: PackSettings = vendor
    ? {
        enabled: vendor.pack_enabled === true,
        fee: Math.max(0, Number(vendor.pack_fee) || 0),
        maxPortions: vendor.pack_max_portions ?? null,
      }
    : OFF;

  const products = (rows || [])
    .filter((p: any) => p.approval_status === 'approved' && p.needs_pack !== false)
    .filter((p: any) => !p.track_stock || (p.stock_quantity || 0) > 0)
    .map(toProduct);

  const menu = { settings, products };
  cache.set(vendorId, { at: Date.now(), menu });
  return menu;
}

/** Does adding this product go through the plate builder? Promo and free items never do. */
export async function needsPackBuilder(product: Product): Promise<PackMenu | null> {
  const p = product as any;
  if (p.is_promotion || p.is_free_item || p.is_combo_main || p.promotion_id) return null;
  if (product.needs_pack === false) return null;
  try {
    const menu = await fetchPackMenu(product.vendorId);
    if (!menu.settings.enabled) return null;
    if (!menu.products.some(m => m.id === product.id)) return null;
    return menu;
  } catch {
    return null; // fall back to a normal cart line rather than blocking the order
  }
}

export const packPortions = (lines: { quantity: number }[]) => lines.reduce((n, l) => n + l.quantity, 0);
export const packFoodTotal = (lines: { product: Product; quantity: number }[]) =>
  lines.reduce((n, l) => n + l.product.price * l.quantity, 0);

/** Sections in a sensible eating order: mains first, drinks last. */
const ORDER = ['rice', 'swallow', 'pasta', 'main', 'soup', 'protein', 'meat', 'chicken', 'fish', 'side', 'extra', 'snack', 'dessert', 'drink'];
export function sectionRank(category: string) {
  const c = category.toLowerCase();
  const i = ORDER.findIndex(k => c.includes(k));
  return i === -1 ? ORDER.length - 2 : i;
}
