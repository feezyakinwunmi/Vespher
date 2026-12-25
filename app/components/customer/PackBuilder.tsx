// app/components/customer/PackBuilder.tsx
// Build one takeaway pack: pick portions from the restaurant's menu (2 jollof,
// 1 fried rice, 3 beef...). The pack fee is added once per pack.
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ModalSafeArea } from '../ModalSafeArea';
import { TC } from '../../theme/palette';
import type { PackLine, Product } from '../../types';
import { PackSettings, packFoodTotal, packPortions, sectionRank } from '../../services/packs';

const ACCENT = '#f97316';
const naira = (n: number) => `₦${Math.round(n).toLocaleString()}`;

export interface PackBuilderProps {
  visible: boolean;
  products: Product[];
  settings: PackSettings;
  initial: PackLine[];
  editing: boolean;
  onClose: () => void;
  onConfirm: (lines: PackLine[]) => void;
}

export function PackBuilder({ visible, products, settings, initial, editing, onClose, onConfirm }: PackBuilderProps) {
  const [qty, setQty] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!visible) return;
    const start: Record<string, number> = {};
    initial.forEach(l => (start[l.product.id] = (start[l.product.id] || 0) + l.quantity));
    setQty(start);
  }, [visible, initial]);

  const sections = useMemo(() => {
    const groups = new Map<string, Product[]>();
    products.forEach(p => {
      const key = p.category || 'Other';
      groups.set(key, [...(groups.get(key) || []), p]);
    });
    return [...groups.entries()].sort((a, b) => sectionRank(a[0]) - sectionRank(b[0]) || a[0].localeCompare(b[0]));
  }, [products]);

  const lines: PackLine[] = useMemo(
    () => products.filter(p => (qty[p.id] || 0) > 0).map(p => ({ product: p, quantity: qty[p.id] })),
    [products, qty]
  );
  const portions = packPortions(lines);
  const food = packFoodTotal(lines);
  const full = settings.maxPortions !== null && portions >= settings.maxPortions;

  const change = (id: string, delta: number) =>
    setQty(q => {
      const next = Math.max(0, (q[id] || 0) + delta);
      if (delta > 0 && full) return q;
      return { ...q, [id]: next };
    });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ModalSafeArea style={styles.container}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{editing ? 'Edit pack' : 'Build your pack'}</Text>
            <Text style={styles.subtitle}>
              Prices are per portion{settings.fee > 0 ? ` · ${naira(settings.fee)} takeaway pack` : ''}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="Close">
            <Feather name="x" size={20} color={TC.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {sections.map(([section, items]) => (
            <View key={section} style={styles.section}>
              <Text style={styles.sectionTitle}>{section}</Text>
              <View style={styles.card}>
                {items.map((p, i) => {
                  const n = qty[p.id] || 0;
                  return (
                    <View key={p.id} style={[styles.row, i > 0 && styles.rowDivider]}>
                      {p.image ? (
                        <Image source={{ uri: p.image }} style={styles.thumb} />
                      ) : (
                        <View style={[styles.thumb, styles.thumbEmpty]}>
                          <Feather name="coffee" size={16} color={TC.subtle} />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.name} numberOfLines={1}>{p.name}</Text>
                        <Text style={styles.price}>{naira(p.price)}</Text>
                      </View>
                      {n === 0 ? (
                        <Pressable
                          onPress={() => change(p.id, 1)}
                          disabled={full}
                          style={[styles.addBtn, full && { opacity: 0.4 }]}
                          accessibilityLabel={`Add ${p.name}`}
                        >
                          <Feather name="plus" size={16} color={ACCENT} />
                        </Pressable>
                      ) : (
                        <View style={styles.stepper}>
                          <Pressable onPress={() => change(p.id, -1)} style={styles.stepBtn} accessibilityLabel={`Remove one ${p.name}`}>
                            <Feather name="minus" size={16} color={TC.text} />
                          </Pressable>
                          <Text style={styles.count}>{n}</Text>
                          <Pressable
                            onPress={() => change(p.id, 1)}
                            disabled={full}
                            style={[styles.stepBtn, full && { opacity: 0.4 }]}
                            accessibilityLabel={`Add one ${p.name}`}
                          >
                            <Feather name="plus" size={16} color={TC.text} />
                          </Pressable>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>

        <View style={styles.footer}>
          <View style={styles.summary}>
            <Text style={styles.summaryText}>
              {portions} portion{portions === 1 ? '' : 's'}
              {settings.maxPortions ? ` of ${settings.maxPortions}` : ''}
              {settings.fee > 0 ? ` · pack ${naira(settings.fee)}` : ''}
            </Text>
            {full && <Text style={styles.fullText}>This pack is full. Add another pack from the cart.</Text>}
          </View>
          <TouchableOpacity
            onPress={() => onConfirm(lines)}
            disabled={portions === 0}
            style={[styles.confirm, portions === 0 && { opacity: 0.4 }]}
          >
            <Text style={styles.confirmText}>
              {editing ? 'Save pack' : 'Add pack'} · {naira(food + (portions > 0 ? settings.fee : 0))}
            </Text>
          </TouchableOpacity>
        </View>
      </ModalSafeArea>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: TC.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12, gap: 12 },
  title: { color: TC.text, fontSize: 20, fontWeight: '600' },
  subtitle: { color: TC.subtle, fontSize: 13, marginTop: 2 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: TC.surface, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 16, paddingBottom: 24 },
  section: { marginTop: 16 },
  sectionTitle: { color: TC.subtle, fontSize: 13, fontWeight: '500', marginBottom: 8, marginLeft: 4 },
  card: { backgroundColor: TC.surface, borderRadius: 16, borderWidth: 1, borderColor: TC.hairline2, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: TC.hairline3 },
  thumb: { width: 44, height: 44, borderRadius: 10, backgroundColor: TC.raised },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  name: { color: TC.text, fontSize: 15, fontWeight: '500' },
  price: { color: TC.subtle, fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
  addBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(249,115,22,0.5)', alignItems: 'center', justifyContent: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: TC.raised, borderRadius: 18, height: 36 },
  stepBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  count: { color: TC.text, fontSize: 15, fontWeight: '600', minWidth: 20, textAlign: 'center', fontVariant: ['tabular-nums'] },
  footer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: TC.hairline3, backgroundColor: TC.bg, gap: 10 },
  summary: { gap: 2 },
  summaryText: { color: TC.text2, fontSize: 13 },
  fullText: { color: '#f59e0b', fontSize: 12 },
  confirm: { height: 52, borderRadius: 14, backgroundColor: '#ea580c', alignItems: 'center', justifyContent: 'center' },
  confirmText: { color: '#fff', fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
