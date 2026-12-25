// app/components/vendor/PackSettingsCard.tsx
// Restaurant setting for takeaway packs: on/off, fee per pack, optional portion limit.
// When on, customers build plates from portions and each pack adds this fee
// (kept in full by the restaurant, no commission).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Toast from 'react-native-toast-message';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { TC } from '../../theme/palette';

export function PackSettingsCard() {
  const { user } = useAuth();
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [fee, setFee] = useState('');
  const [maxPortions, setMaxPortions] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('vendors')
      .select('id, pack_enabled, pack_fee, pack_max_portions')
      .eq('owner_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setVendorId(data.id);
          setEnabled(data.pack_enabled === true);
          setFee(data.pack_fee ? String(Number(data.pack_fee)) : '');
          setMaxPortions(data.pack_max_portions ? String(data.pack_max_portions) : '');
        }
        setLoading(false);
      });
  }, [user?.id]);

  const save = async () => {
    if (!vendorId) return;
    const feeValue = Number(fee.replace(/[^0-9]/g, '')) || 0;
    const maxValue = maxPortions ? Number(maxPortions.replace(/[^0-9]/g, '')) || null : null;
    if (feeValue > 10000) {
      Toast.show({ type: 'error', text1: 'Pack fee can be at most ₦10,000' });
      return;
    }
    if (maxValue !== null && (maxValue < 1 || maxValue > 50)) {
      Toast.show({ type: 'error', text1: 'Portions per pack must be between 1 and 50' });
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from('vendors')
      .update({ pack_enabled: enabled, pack_fee: feeValue, pack_max_portions: maxValue })
      .eq('id', vendorId);
    setSaving(false);
    if (error) {
      Toast.show({ type: 'error', text1: 'Could not save', text2: error.message });
      return;
    }
    setDirty(false);
    Toast.show({ type: 'success', text1: 'Takeaway packs saved' });
  };

  if (loading) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color="#f97316" />
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Takeaway packs</Text>
          <Text style={styles.body}>
            Customers build a plate from portions (for example 2 jollof, 1 fried rice, 3 beef) and each pack adds your fee. You keep the full pack fee.
          </Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={v => {
            setEnabled(v);
            setDirty(true);
          }}
          trackColor={{ false: TC.raised, true: '#f97316' }}
          thumbColor="#ffffff"
        />
      </View>

      {enabled && (
        <View style={styles.fields}>
          <View style={styles.field}>
            <Text style={styles.label}>Fee per pack (₦)</Text>
            <TextInput
              value={fee}
              onChangeText={t => {
                setFee(t.replace(/[^0-9]/g, ''));
                setDirty(true);
              }}
              keyboardType="number-pad"
              placeholder="300"
              placeholderTextColor={TC.muted}
              style={styles.input}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Max portions per pack</Text>
            <TextInput
              value={maxPortions}
              onChangeText={t => {
                setMaxPortions(t.replace(/[^0-9]/g, ''));
                setDirty(true);
              }}
              keyboardType="number-pad"
              placeholder="No limit"
              placeholderTextColor={TC.muted}
              style={styles.input}
            />
          </View>
          <Text style={styles.hint}>
            Prices on your menu are per portion. Turn off "Needs a takeaway pack" on items like bottled drinks so they're added on their own.
          </Text>
        </View>
      )}

      {dirty && (
        <TouchableOpacity onPress={save} disabled={saving} style={[styles.save, saving && { opacity: 0.6 }]}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save</Text>}
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: TC.surface, borderRadius: 16, borderWidth: 1, borderColor: TC.hairline2, padding: 16, marginBottom: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { color: TC.text, fontSize: 16, fontWeight: '600' },
  body: { color: TC.subtle, fontSize: 13, lineHeight: 18, marginTop: 4 },
  fields: { gap: 12 },
  field: { gap: 6 },
  label: { color: TC.text2, fontSize: 13, fontWeight: '500' },
  input: { height: 44, borderRadius: 10, borderWidth: 1, borderColor: TC.hairline3, backgroundColor: TC.bg, color: TC.text, paddingHorizontal: 12, fontSize: 15 },
  hint: { color: TC.muted, fontSize: 12, lineHeight: 17 },
  save: { height: 44, borderRadius: 12, backgroundColor: '#ea580c', alignItems: 'center', justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
