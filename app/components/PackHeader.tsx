// app/components/PackHeader.tsx
// Divider shown before the first item of each takeaway pack in an order's item list.
// Order items carry `pack` (1-based); items without it are not in a pack.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { TC } from '../theme/palette';

/** True when `items[index]` starts a new pack. */
export function startsPack(items: any[], index: number) {
  const pack = items[index]?.pack;
  return typeof pack === 'number' && items[index - 1]?.pack !== pack;
}

/** True when `items[index]` is the first loose item after some packs. */
export function startsLoose(items: any[], index: number) {
  return index > 0 && typeof items[index]?.pack !== 'number' && typeof items[index - 1]?.pack === 'number';
}

export function packFeeFor(order: any, pack: number): number {
  const packs = Array.isArray(order?.packs) ? order.packs : [];
  return Number(packs.find((p: any) => p.number === pack)?.fee) || 0;
}

export function PackHeader({ order, items, index }: { order: any; items: any[]; index: number }) {
  if (startsPack(items, index)) {
    const pack = items[index].pack as number;
    const fee = packFeeFor(order, pack);
    const portions = items.filter(i => i.pack === pack).reduce((n, i) => n + (Number(i.quantity) || 0), 0);
    return (
      <View style={[styles.header, index > 0 && styles.spaced]}>
        <Feather name="package" size={14} color="#f97316" />
        <Text style={styles.title}>Pack {pack}</Text>
        <Text style={styles.meta}>
          {portions} portion{portions === 1 ? '' : 's'}
          {fee > 0 ? ` · pack ₦${fee.toLocaleString()}` : ''}
        </Text>
      </View>
    );
  }
  if (startsLoose(items, index)) {
    return (
      <View style={[styles.header, styles.spaced]}>
        <Feather name="shopping-bag" size={14} color={TC.subtle} />
        <Text style={styles.title}>Other items</Text>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  spaced: { marginTop: 10 },
  title: { color: TC.text, fontSize: 14, fontWeight: '600' },
  meta: { color: TC.subtle, fontSize: 12, marginLeft: 'auto' },
});
