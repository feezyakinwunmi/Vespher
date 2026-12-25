// app/contexts/CartContext.tsx
// Cart = loose items (drinks, promo items, shops without packs) + takeaway packs.
// For a restaurant that uses packs, adding any food opens the pack builder
// (rendered here, so every "add to cart" button in the app gets it).
import React, { createContext, useContext, useReducer, useCallback, useState } from 'react';
import { Alert } from 'react-native';
import type { CartItem, CartPack, PackLine, Product, SelectedOption } from '../types';
import { supabase } from '../lib/supabase';
import { PackBuilder } from '../components/customer/PackBuilder';
import { PackMenu, fetchPackMenu, needsPackBuilder, packFoodTotal } from '../services/packs';

interface ComboGroup {
  id: string; // The promotion_id
  items: string[]; // Array of product IDs in this combo
  mainProductId: string;
  freeProductId: string;
}

interface CartState {
  items: CartItem[];
  packs: CartPack[];
  vendorId: string | null;
  comboGroups: ComboGroup[];
}

type CartAction =
  | { type: 'ADD_ITEM'; payload: { product: Product; quantity: number; selectedOptions?: SelectedOption[] } }
  | { type: 'REMOVE_ITEM'; payload: string }
  | { type: 'UPDATE_QUANTITY'; payload: { productId: string; quantity: number } }
  | { type: 'SAVE_PACK'; payload: { vendorId: string; pack: CartPack; replaceCart: boolean } }
  | { type: 'REMOVE_PACK'; payload: string }
  | { type: 'DUPLICATE_PACK'; payload: string }
  | { type: 'CLEAR_CART' }
  | { type: 'CLEAR_VENDOR' };

/** One line of the order as stored in orders.items. `pack` is the pack number (1-based). */
export interface OrderLine {
  product: Product;
  quantity: number;
  selectedOptions?: SelectedOption[];
  pack?: number;
}

interface CartContextType {
  items: CartItem[];
  packs: CartPack[];
  vendorId: string | null;
  addItem: (product: Product, quantity: number, selectedOptions?: SelectedOption[]) => Promise<void>;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  clearVendor: () => void;
  getItemCount: () => number;
  /** Food + pack fees. Matches orders.subtotal. */
  getSubtotal: () => number;
  /** Food only: commission and percentage discounts apply to this. */
  getFoodSubtotal: () => number;
  getPackagingFee: () => number;
  getTotal: (deliveryFee: number, discount?: number) => number;
  getOrderLines: () => OrderLine[];
  canAddFromVendor: (vendorId: string) => boolean;
  openPackBuilder: (vendorId: string) => Promise<void>;
  editPack: (packId: string) => Promise<void>;
  removePack: (packId: string) => void;
  duplicatePack: (packId: string) => void;
  /** Put already-chosen lines straight into a new pack (reorder). */
  addPackDirect: (vendorId: string, lines: PackLine[], fee: number) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const newPackId = () => `pack_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const checkProductStock = async (productId: string, requestedQuantity: number): Promise<{ available: boolean; stockQuantity: number }> => {
  try {
    const { data, error } = await supabase
      .from('products')
      .select('stock_quantity, track_stock')
      .eq('id', productId)
      .single();
    if (error) throw error;
    if (!data.track_stock) return { available: true, stockQuantity: Infinity };
    const availableStock = data.stock_quantity || 0;
    return { available: requestedQuantity <= availableStock, stockQuantity: availableStock };
  } catch (error) {
    console.error('Error checking stock:', error);
    // If error, assume available (fail open)
    return { available: true, stockQuantity: Infinity };
  }
};

const isEmpty = (items: CartItem[], packs: CartPack[]) => items.length === 0 && packs.length === 0;

function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'ADD_ITEM': {
      const { product, quantity, selectedOptions } = action.payload;

      const maxQuantity = (product as any).max_quantity || (product as any).promotion_max_quantity;
      const isComboMain = (product as any).is_combo_main === true;
      const comboId = (product as any).promotion_id;
      const isFreeItem = (product as any).is_free_item === true;

      if (state.vendorId === null || state.vendorId === product.vendorId) {
        const existingItemIndex = state.items.findIndex(item => item.product.id === product.id);

        if (existingItemIndex > -1) {
          const existingItem = state.items[existingItemIndex];
          const newQuantity = existingItem.quantity + quantity;
          if (maxQuantity && newQuantity > maxQuantity) {
            Alert.alert('Limit reached', `You can only order ${maxQuantity} of this promotional item.`);
            return state;
          }
          const newItems = [...state.items];
          newItems[existingItemIndex] = { ...existingItem, quantity: newQuantity };
          return { ...state, items: newItems };
        }

        if (maxQuantity && quantity > maxQuantity) {
          Alert.alert('Limit reached', `You can only order ${maxQuantity} of this promotional item.`);
          return state;
        }

        const newComboGroups = [...state.comboGroups];
        if (comboId && (isComboMain || isFreeItem)) {
          const existingGroup = newComboGroups.find(g => g.id === comboId);
          if (!existingGroup) {
            newComboGroups.push({
              id: comboId,
              items: [product.id],
              mainProductId: isComboMain ? product.id : '',
              freeProductId: isFreeItem ? product.id : '',
            });
          } else {
            if (!existingGroup.items.includes(product.id)) existingGroup.items.push(product.id);
            if (isComboMain && !existingGroup.mainProductId) existingGroup.mainProductId = product.id;
            if (isFreeItem && !existingGroup.freeProductId) existingGroup.freeProductId = product.id;
          }
        }

        return {
          ...state,
          vendorId: product.vendorId,
          items: [...state.items, { product, quantity, selectedOptions }],
          comboGroups: newComboGroups,
        };
      }

      // Different vendor: start a new cart.
      if (maxQuantity && quantity > maxQuantity) {
        Alert.alert('Limit reached', `You can only order ${maxQuantity} of this promotional item.`);
        return state;
      }
      let newComboGroups: ComboGroup[] = [];
      if (comboId && (isComboMain || isFreeItem)) {
        newComboGroups = [{
          id: comboId,
          items: [product.id],
          mainProductId: isComboMain ? product.id : '',
          freeProductId: isFreeItem ? product.id : '',
        }];
      }
      return {
        vendorId: product.vendorId,
        items: [{ product, quantity, selectedOptions }],
        packs: [],
        comboGroups: newComboGroups,
      };
    }

    case 'REMOVE_ITEM': {
      const productId = action.payload;
      const comboGroup = state.comboGroups.find(g => g.items.includes(productId));
      const toRemove = comboGroup ? comboGroup.items : [productId];
      const newItems = state.items.filter(item => !toRemove.includes(item.product.id));
      return {
        ...state,
        items: newItems,
        vendorId: isEmpty(newItems, state.packs) ? null : state.vendorId,
        comboGroups: comboGroup ? state.comboGroups.filter(g => g.id !== comboGroup.id) : state.comboGroups,
      };
    }

    case 'UPDATE_QUANTITY': {
      const { productId, quantity } = action.payload;
      const comboGroup = state.comboGroups.find(g => g.items.includes(productId));

      if (quantity <= 0) {
        const toRemove = comboGroup ? comboGroup.items : [productId];
        const newItems = state.items.filter(item => !toRemove.includes(item.product.id));
        return {
          ...state,
          items: newItems,
          vendorId: isEmpty(newItems, state.packs) ? null : state.vendorId,
          comboGroups: comboGroup ? state.comboGroups.filter(g => g.id !== comboGroup.id) : state.comboGroups,
        };
      }

      const itemToUpdate = state.items.find(item => item.product.id === productId);
      const maxQuantity = itemToUpdate ? (itemToUpdate.product as any).max_quantity || (itemToUpdate.product as any).promotion_max_quantity : null;
      if (maxQuantity && quantity > maxQuantity) {
        Alert.alert('Limit reached', `You can only order ${maxQuantity} of this promotional item.`);
        return state;
      }
      return {
        ...state,
        items: state.items.map(item => (item.product.id === productId ? { ...item, quantity } : item)),
      };
    }

    case 'SAVE_PACK': {
      const { vendorId, pack, replaceCart } = action.payload;
      if (replaceCart) {
        return { vendorId, items: [], packs: [pack], comboGroups: [] };
      }
      const exists = state.packs.some(p => p.id === pack.id);
      return {
        ...state,
        vendorId,
        packs: exists ? state.packs.map(p => (p.id === pack.id ? pack : p)) : [...state.packs, pack],
      };
    }

    case 'REMOVE_PACK': {
      const packs = state.packs.filter(p => p.id !== action.payload);
      return { ...state, packs, vendorId: isEmpty(state.items, packs) ? null : state.vendorId };
    }

    case 'DUPLICATE_PACK': {
      const source = state.packs.find(p => p.id === action.payload);
      if (!source) return state;
      const copy: CartPack = { id: newPackId(), fee: source.fee, lines: source.lines.map(l => ({ ...l })) };
      const i = state.packs.indexOf(source);
      const packs = [...state.packs.slice(0, i + 1), copy, ...state.packs.slice(i + 1)];
      return { ...state, packs };
    }

    case 'CLEAR_CART':
      return { items: [], packs: [], vendorId: null, comboGroups: [] };

    case 'CLEAR_VENDOR':
      return { ...state, vendorId: null };

    default:
      return state;
  }
}

interface BuilderState {
  vendorId: string;
  menu: PackMenu;
  initial: PackLine[];
  editId: string | null;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, { items: [], packs: [], vendorId: null, comboGroups: [] });
  const [builder, setBuilder] = useState<BuilderState | null>(null);

  // Quantity of a product across loose items and packs, optionally skipping one pack.
  const quantityInCart = useCallback(
    (productId: string, skipPackId?: string | null) =>
      state.items.filter(i => i.product.id === productId).reduce((n, i) => n + i.quantity, 0) +
      state.packs
        .filter(p => p.id !== skipPackId)
        .reduce((n, p) => n + p.lines.filter(l => l.product.id === productId).reduce((m, l) => m + l.quantity, 0), 0),
    [state.items, state.packs]
  );

  const addItem = useCallback(async (product: Product, quantity: number, selectedOptions?: SelectedOption[]) => {
    // Restaurants that use packs: open the builder with this food already in it.
    if (!selectedOptions?.length) {
      const menu = await needsPackBuilder(product);
      if (menu) {
        const item = menu.products.find(p => p.id === product.id) || product;
        setBuilder({ vendorId: product.vendorId, menu, initial: [{ product: item, quantity: Math.max(1, quantity) }], editId: null });
        return;
      }
    }

    const totalRequestedQuantity = quantityInCart(product.id) + quantity;
    const { available, stockQuantity } = await checkProductStock(product.id, totalRequestedQuantity);
    if (!available) {
      Alert.alert('Out of stock', `Only ${stockQuantity} left in stock. You already have ${quantityInCart(product.id)} in cart.`);
      return;
    }

    const maxQuantity = (product as any).max_quantity || (product as any).promotion_max_quantity;
    if (maxQuantity && totalRequestedQuantity > maxQuantity) {
      Alert.alert('Limit reached', `You can only order ${maxQuantity} of this promotional item.`);
      return;
    }

    const itemWithPromo = {
      ...product,
      promotion_id: (product as any).promotion_id,
      is_promotion: (product as any).is_promotion || false,
      is_free_item: (product as any).is_free_item || false,
      is_combo_main: (product as any).is_combo_main || false,
      combo_details: (product as any).combo_details,
      promotion_price: (product as any).promotion_price,
    };
    dispatch({ type: 'ADD_ITEM', payload: { product: itemWithPromo, quantity, selectedOptions } });
  }, [quantityInCart]);

  const openPackBuilder = useCallback(async (vendorId: string) => {
    try {
      const menu = await fetchPackMenu(vendorId);
      if (!menu.settings.enabled || menu.products.length === 0) return;
      setBuilder({ vendorId, menu, initial: [], editId: null });
    } catch (e) {
      console.error('Could not open pack builder:', e);
    }
  }, []);

  const editPack = useCallback(async (packId: string) => {
    const pack = state.packs.find(p => p.id === packId);
    if (!pack || !state.vendorId) return;
    try {
      const menu = await fetchPackMenu(state.vendorId);
      // Keep items that have since left the menu visible while editing.
      const extra = pack.lines.map(l => l.product).filter(p => !menu.products.some(m => m.id === p.id));
      setBuilder({
        vendorId: state.vendorId,
        menu: { ...menu, products: [...menu.products, ...extra] },
        initial: pack.lines,
        editId: packId,
      });
    } catch (e) {
      console.error('Could not open pack for editing:', e);
    }
  }, [state.packs, state.vendorId]);

  const confirmPack = useCallback(async (lines: PackLine[]) => {
    if (!builder) return;
    const { vendorId, menu, editId } = builder;

    for (const line of lines) {
      const wanted = quantityInCart(line.product.id, editId) + line.quantity;
      const { available, stockQuantity } = await checkProductStock(line.product.id, wanted);
      if (!available) {
        Alert.alert('Out of stock', `Only ${stockQuantity} ${line.product.name} left.`);
        return;
      }
    }

    const existing = editId ? state.packs.find(p => p.id === editId) : null;
    const pack: CartPack = { id: editId || newPackId(), lines, fee: existing ? existing.fee : menu.settings.fee };
    const otherVendor = state.vendorId !== null && state.vendorId !== vendorId;

    const save = (replaceCart: boolean) => {
      dispatch({ type: 'SAVE_PACK', payload: { vendorId, pack, replaceCart } });
      setBuilder(null);
    };

    if (otherVendor) {
      Alert.alert('Start a new cart?', 'Your cart has food from another restaurant. Adding this pack will clear it.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start new cart', style: 'destructive', onPress: () => save(true) },
      ]);
      return;
    }
    save(false);
  }, [builder, quantityInCart, state.packs, state.vendorId]);

  const addPackDirect = useCallback((vendorId: string, lines: PackLine[], fee: number) => {
    if (!lines.length) return;
    const replaceCart = state.vendorId !== null && state.vendorId !== vendorId;
    dispatch({ type: 'SAVE_PACK', payload: { vendorId, pack: { id: newPackId(), lines, fee }, replaceCart } });
  }, [state.vendorId]);

  const removeItem = useCallback((productId: string) => {
    dispatch({ type: 'REMOVE_ITEM', payload: productId });
  }, []);

  const updateQuantity = useCallback(async (productId: string, quantity: number) => {
    if (quantity < 0) return;
    const item = state.items.find(i => i.product.id === productId);
    if (!item) return;
    if (quantity > item.quantity) {
      const { available, stockQuantity } = await checkProductStock(productId, quantityInCart(productId) - item.quantity + quantity);
      if (!available) {
        Alert.alert('Out of stock', `Only ${stockQuantity} left in stock.`);
        return;
      }
    }
    dispatch({ type: 'UPDATE_QUANTITY', payload: { productId, quantity } });
  }, [state.items, quantityInCart]);

  const removePack = useCallback((packId: string) => dispatch({ type: 'REMOVE_PACK', payload: packId }), []);
  const duplicatePack = useCallback((packId: string) => dispatch({ type: 'DUPLICATE_PACK', payload: packId }), []);
  const clearCart = useCallback(() => dispatch({ type: 'CLEAR_CART' }), []);
  const clearVendor = useCallback(() => dispatch({ type: 'CLEAR_VENDOR' }), []);

  const getItemCount = useCallback(
    () => state.items.reduce((n, i) => n + i.quantity, 0) + state.packs.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.quantity, 0), 0),
    [state.items, state.packs]
  );

  const getFoodSubtotal = useCallback(
    () => state.items.reduce((n, i) => n + i.product.price * i.quantity, 0) + state.packs.reduce((n, p) => n + packFoodTotal(p.lines), 0),
    [state.items, state.packs]
  );

  const getPackagingFee = useCallback(() => state.packs.reduce((n, p) => n + p.fee, 0), [state.packs]);

  const getSubtotal = useCallback(() => getFoodSubtotal() + getPackagingFee(), [getFoodSubtotal, getPackagingFee]);

  const getTotal = useCallback((deliveryFee: number, discount: number = 0) => getSubtotal() + deliveryFee - discount, [getSubtotal]);

  const getOrderLines = useCallback((): OrderLine[] => [
    ...state.packs.flatMap((p, i) => p.lines.map(l => ({ product: l.product, quantity: l.quantity, pack: i + 1 }))),
    ...state.items.map(i => ({ product: i.product, quantity: i.quantity, selectedOptions: i.selectedOptions })),
  ], [state.items, state.packs]);

  const canAddFromVendor = useCallback((vendorId: string) => state.vendorId === null || state.vendorId === vendorId, [state.vendorId]);

  return (
    <CartContext.Provider
      value={{
        items: state.items,
        packs: state.packs,
        vendorId: state.vendorId,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
        clearVendor,
        getItemCount,
        getSubtotal,
        getFoodSubtotal,
        getPackagingFee,
        getTotal,
        getOrderLines,
        canAddFromVendor,
        openPackBuilder,
        editPack,
        removePack,
        duplicatePack,
        addPackDirect,
      }}
    >
      {children}
      <PackBuilder
        visible={builder !== null}
        products={builder?.menu.products || []}
        settings={builder?.menu.settings || { enabled: false, fee: 0, maxPortions: null }}
        initial={builder?.initial || EMPTY}
        editing={!!builder?.editId}
        onClose={() => setBuilder(null)}
        onConfirm={confirmPack}
      />
    </CartContext.Provider>
  );
}

const EMPTY: PackLine[] = [];

export function useCart() {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
