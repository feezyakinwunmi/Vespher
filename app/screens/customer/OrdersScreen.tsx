// app/screens/customer/OrdersScreen.tsx
import { imageSource } from '../../utils/images';
import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Image,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
  Alert,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useOrders } from '../../hooks/customer/useOrders';
import { useCart } from '../../contexts/CartContext';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import type { Order, OrderStatus, PackLine, Product } from '../../types';
import { fetchPackMenu } from '../../services/packs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { CustomerHeader } from '../../components/customer/CustomerHeader';
import Toast from 'react-native-toast-message';
import { TAB_BAR_SPACE } from '../../navigation/tabBarOptions';
import { TC } from '../../theme/palette';

type OrdersScreenNavigationProp = NativeStackNavigationProp<RootStackParamList>;

const orderTabs = [
  { value: 'active', label: 'Active' },
  { value: 'past', label: 'Past Orders' },
];

const statusConfig: Record<OrderStatus, { label: string; color: string; icon: keyof typeof Feather.glyphMap }> = {
  pending: { label: 'Pending', color: '#f59e0b', icon: 'clock' },
  confirmed: { label: 'Confirmed', color: '#f97316', icon: 'check-circle' },
  preparing: { label: 'Preparing', color: '#f97316', icon: 'coffee' },
  ready: { label: 'Ready', color: '#f43f5e', icon: 'package' },
  picked_up: { label: 'Picked Up', color: '#8b5cf6', icon: 'truck' },
  in_transit: { label: 'On the Way', color: '#f97316', icon: 'truck' },
  delivered: { label: 'Delivered', color: '#10b981', icon: 'check-circle' },
  cancelled: { label: 'Cancelled', color: '#ef4444', icon: 'x-circle' },
  scheduled: { label: 'Scheduled', color: '#8b5cf6', icon: 'calendar' },
};

// Rating Modal Component
function RatingModal({ 
  isOpen, 
  onClose, 
  orderId, 
  vendorId, 
  vendorName 
}: { 
  isOpen: boolean; 
  onClose: () => void; 
  orderId: string; 
  vendorId: string; 
  vendorName: string;
}) {
  const { user } = useAuth();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  
  const showToast = (message: string) => {
    Toast.show({
      type: 'success',
      text1: message,
      position: 'bottom',
      visibilityTime: 2000,
    });
  };
  
  const handleSubmit = async () => {
    if (rating === 0) {
      showToast('Please select a rating');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase
        .from('reviews')
        .insert({
          order_id: orderId,
          user_id: user?.id,
          vendor_id: vendorId,
          rating,
          comment: comment.trim() || null,
        });

      if (error) throw error;

      showToast('Thank you for your review');
      onClose();
    } catch (error) {
      console.error('Error submitting review:', error);
      showToast('Failed to submit review');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={isOpen}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Rate {vendorName}</Text>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseButton}>
              <Feather name="x" size={20} color={TC.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.modalBody}>
            {/* Stars */}
            <View style={styles.starsContainer}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setRating(star)}
                  onPressIn={() => setHover(star)}
                  onPressOut={() => setHover(0)}
                  style={styles.starButton}
                >
                  <Feather
                    name="star"
                    size={32}
                    color={(hover || rating) >= star ? '#fbbf24' : TC.muted}
                  />
                </TouchableOpacity>
              ))}
            </View>

            {/* Comment */}
            <View style={styles.commentContainer}>
              <Text style={styles.commentLabel}>Comment (Optional)</Text>
              <TextInput
                style={styles.commentInput}
                value={comment}
                onChangeText={setComment}
                placeholder="Share your experience..."
                placeholderTextColor={TC.muted}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
            </View>

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={submitting}
              style={styles.submitButton}
            >
              <View style={[styles.submitGradient, { backgroundColor: '#ea580c' }]}>
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.submitText}>Submit review</Text>
                )}
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function OrderCard({ order, onPress, onOrderUpdated }: { order: Order; onPress: () => void; onOrderUpdated?: () => void }) {
  
  const showToast = (message: string) => {
    Toast.show({
      type: 'success',
      text1: message,
      position: 'bottom',
      visibilityTime: 2000,
    });
  };
  const navigation = useNavigation();
  const { addItem, addPackDirect } = useCart();
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [imageError, setImageError] = useState(false);
  
  const status = statusConfig[order.status];
  const isActive = ['pending', 'confirmed', 'preparing', 'ready', 'picked_up', 'in_transit'].includes(order.status);

  const vendorName = order.vendor?.name || 'Vendor';

  const [itemImage, setItemImage] = useState<string | null>(null);

  // Get the first item's image
  const parsedItems = Array.isArray(order.items)
    ? order.items
    : typeof order.items === 'string'
      ? JSON.parse(order.items)
      : [];
  const firstItem = parsedItems[0] || null;    

  React.useEffect(() => {
    async function fetchImage() {
      const parsedItems = Array.isArray(order.items)
        ? order.items
        : typeof order.items === 'string'
          ? JSON.parse(order.items)
          : [];

      const firstItem = parsedItems[0];
      if (!firstItem?.product_id) return;

      try {
        const { data, error } = await supabase
          .from('products')
          .select('image_url')
          .eq('id', firstItem.product_id)
          .single();

        if (error || !data?.image_url) {
          setItemImage(null);
          return;
        }

        setItemImage(data.image_url);
      } catch (err) {
        console.log('Error fetching product image:', err);
        setItemImage(null);
      }
    }

    fetchImage();
  }, [order.items]);

const handleReorder = async (e: any) => {
  e.stopPropagation();

  try {
    const lines: any[] = Array.isArray(order.items) ? order.items : parsedItems;
    const ids = [...new Set(lines.map(l => l.product_id).filter(Boolean))];
    const { data: rows, error } = await supabase.from('products').select('*').in('id', ids);
    if (error) throw error;

    // Current prices and availability, mapped to the cart's product shape.
    const byId = new Map<string, Product>();
    (rows || []).forEach((p: any) => {
      if (p.is_available === false || p.approval_status !== 'approved') return;
      byId.set(p.id, {
        id: p.id,
        vendorId: p.vendor_id,
        name: p.name,
        description: p.description || '',
        price: p.price,
        original_price: p.original_price,
        image: p.image_url,
        image_url: p.image_url,
        category: p.category,
        isAvailable: p.is_available,
        is_popular: p.is_popular,
        needs_pack: p.needs_pack !== false,
      } as Product);
    });

    const vendorIdForOrder = order.vendor_id || rows?.[0]?.vendor_id;
    const menu = vendorIdForOrder ? await fetchPackMenu(vendorIdForOrder, true) : null;
    const usesPacks = !!menu?.settings.enabled;

    // Same packs as last time. Food that was ordered before packs existed goes into one pack.
    const packs = new Map<number, PackLine[]>();
    let skipped = 0;
    for (const item of lines) {
      const product = byId.get(item.product_id);
      if (!product || item.is_free_item) {
        skipped += product ? 0 : 1;
        continue;
      }
      if (usesPacks && product.needs_pack !== false) {
        const key = typeof item.pack === 'number' ? item.pack : 0;
        packs.set(key, [...(packs.get(key) || []), { product, quantity: item.quantity }]);
      } else {
        await addItem(product, item.quantity);
      }
    }
    [...packs.keys()].sort((x, y) => x - y).forEach(k => addPackDirect(vendorIdForOrder, packs.get(k)!, menu!.settings.fee));

    showToast(skipped ? `Added to cart. ${skipped} item${skipped === 1 ? ' is' : 's are'} no longer available` : 'Added to cart');
    navigation.navigate('Cart' as never);
  } catch (error) {
    console.error('Error reordering:', error);
    showToast('Failed to add items to cart');
  }
};

  const handleCallRider = (e: any) => {
    e.stopPropagation();
    if (order.rider?.phone) {
      // Will implement later
    }
  };

  return (
    <>
      <TouchableOpacity onPress={onPress} style={styles.orderCard}>
        {/* Header */}
        <View style={styles.orderHeader}>
          <View style={styles.vendorInfo}>
            <View style={styles.itemImageContainer}>
              <Image 
                source={imageSource(itemImage)} 
                style={styles.itemImage}
                onError={() => setImageError(true)}
              />
              {imageError && (
                <View style={styles.itemImageFallback}>
                  <Feather name="image" size={20} color={TC.muted} />
                </View>
              )}
            </View>
            <View>
              <Text style={styles.vendorName}>{vendorName}</Text>
              <Text style={styles.orderNumber}>{order.order_number || order.id.slice(0, 8)}</Text>
            </View>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: `${status.color}20` }]}>
            <Feather name={status.icon} size={12} color={status.color} />
            <Text style={[styles.statusText, { color: status.color }]}>
              {status.label}
            </Text>
          </View>
        </View>

        {/* Items */}
        <View style={styles.itemsContainer}>
          {order.items.slice(0, 2).map((item: any, idx: number) => (
            <Text key={idx} style={styles.itemText}>
              {item.quantity}x {item.name}
            </Text>
          ))}
          {order.items.length > 2 && (
            <Text style={styles.moreItemsText}>
              +{order.items.length - 2} more items
            </Text>
          )}
        </View>

        {/* Footer */}
        <View style={styles.orderFooter}>
          <View style={styles.dateContainer}>
            <Feather name="clock" size={14} color={TC.muted} />
            <Text style={styles.dateText}>
              {new Date(order.created_at).toLocaleDateString()}
            </Text>
          </View>
          <View style={styles.totalContainer}>
            <Text style={styles.totalText}>₦{order.total.toLocaleString()}</Text>
            <Feather name="chevron-right" size={16} color={TC.muted} />
          </View>
        </View>

        {/* Action Buttons for Active Orders - Track & Call Rider */}
        {isActive && order.status === 'in_transit' && order.rider && (
          <View style={styles.actionButtons}>
            <TouchableOpacity 
              onPress={handleCallRider}
              style={styles.actionButtonSecondary}
            >
              <Feather name="phone" size={16} color="#f97316" />
              <Text style={styles.actionButtonSecondaryText}>Call rider</Text>
            </TouchableOpacity>
            <TouchableOpacity 
              onPress={onPress}
              style={styles.actionButtonPrimary}
            >
              <Text style={styles.actionButtonPrimaryText}>Track order</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Reorder and Rate buttons for Delivered Orders */}
        {order.status === 'delivered' && (
          <View style={styles.actionButtons}>
            <TouchableOpacity 
              onPress={handleReorder}
              style={styles.actionButtonSecondary}
            >
              <Feather name="refresh-cw" size={16} color="#f97316" />
              <Text style={styles.actionButtonSecondaryText}>Reorder</Text>
            </TouchableOpacity>
            <TouchableOpacity 
              onPress={(e) => {
                e.stopPropagation();
                setShowRatingModal(true);
              }}
              style={styles.actionButtonSecondary}
            >
              <Feather name="star" size={16} color="#f97316" />
              <Text style={styles.actionButtonSecondaryText}>Rate</Text>
            </TouchableOpacity>
          </View>
        )}
      </TouchableOpacity>

      {/* Rating Modal */}
      <RatingModal
        isOpen={showRatingModal}
        onClose={() => setShowRatingModal(false)}
        orderId={order.id}
        vendorId={order.vendor_id}
        vendorName={vendorName}
      />
    </>
  );
}

export function OrdersScreen() {
  const navigation = useNavigation<OrdersScreenNavigationProp>();
  const [activeTab, setActiveTab] = useState('active');
  const { orders, isLoading, refreshOrders } = useOrders();
  const [refreshing, setRefreshing] = useState(false);

  const activeOrders = orders.filter(o => 
    ['pending', 'confirmed', 'preparing', 'ready', 'picked_up', 'in_transit'].includes(o.status)
  );

  const pastOrders = orders.filter(o => 
    ['delivered', 'cancelled'].includes(o.status)
  );

  const displayedOrders = activeTab === 'active' ? activeOrders : pastOrders;

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshOrders();
    setRefreshing(false);
  };

  const handleOrderPress = (orderId: string) => {
    navigation.navigate('OrderTracking', { orderId });
  };

  if (isLoading && !refreshing) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f97316" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Shared tab header (cart, notifications, profile) — same as Home/Explore/Vendors */}
      <CustomerHeader showSearch={false} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>My orders</Text>
      </View>

      {/* Tabs */}
      <View style={styles.tabContainer}>
        <View style={styles.tabBar}>
          {orderTabs.map(tab => (
            <TouchableOpacity
              key={tab.value}
              onPress={() => setActiveTab(tab.value)}
              style={[
                styles.tab,
                activeTab === tab.value && styles.activeTab,
              ]}
            >
              <Text style={[
                styles.tabText,
                activeTab === tab.value && styles.activeTabText,
              ]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Orders List */}
      <ScrollView contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }} 
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#f97316" />
        }
      >
        {displayedOrders.length > 0 ? (
          <View style={styles.ordersList}>
            {displayedOrders.map(order => (
              <OrderCard 
                key={order.id} 
                order={order} 
                onPress={() => handleOrderPress(order.id)}
                onOrderUpdated={onRefresh}
              />
            ))}
          </View>
        ) : (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconContainer}>
              <Feather name="package" size={40} color={TC.muted} />
            </View>
            <Text style={styles.emptyTitle}>
              No {activeTab === 'active' ? 'active' : 'past'} orders
            </Text>
            <Text style={styles.emptyText}>
              {activeTab === 'active' 
                ? "You don't have any active orders right now"
                : 'Your order history will appear here'}
            </Text>
            {activeTab === 'active' && (
              <TouchableOpacity 
                onPress={() => navigation.navigate('CustomerTabs', { screen: 'Vendors' })}
                style={styles.emptyButton}
              >
                <View style={[styles.emptyButtonGradient, { backgroundColor: '#ea580c' }]}>
                  <Text style={styles.emptyButtonText}>Order now</Text>
                </View>
              </TouchableOpacity>
            )}
          </View>
        )}
        <View style={styles.bottomPadding} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: TC.bg,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: TC.bg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 10,
    borderBottomWidth: 1,
    borderBottomColor: TC.hairline,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: TC.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: TC.text,
  },
  headerRight: {
    width: 40,
  },
  tabContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: TC.hairline,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: TC.surface,
    borderRadius: 12,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  activeTab: {
    backgroundColor: '#ea580c',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '500',
    color: TC.muted,
  },
  activeTabText: {
    color: '#fff',
  },
  content: {
    flex: 1,
  },
  ordersList: {
    padding: 16,
    gap: 16,
  },
  orderCard: {
    backgroundColor: TC.surface,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  vendorInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemImageContainer: {
    width: 48,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: TC.raised,
  },
  itemImage: {
    width: '100%',
    height: '100%',
  },
  itemImageFallback: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: TC.raised,
  },
  vendorName: {
    fontSize: 14,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 2,
  },
  orderNumber: {
    fontSize: 11,
    color: TC.muted,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '500',
  },
  itemsContainer: {
    marginBottom: 12,
  },
  itemText: {
    fontSize: 13,
    color: TC.muted,
    marginBottom: 2,
  },
  moreItemsText: {
    fontSize: 12,
    color: TC.muted,
    marginTop: 2,
  },
  orderFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateText: {
    fontSize: 12,
    color: TC.muted,
  },
  totalContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  totalText: {
    fontSize: 14,
    fontWeight: '600',
    color: TC.text,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  actionButtonPrimary: {
    flex: 1,
    backgroundColor: '#ea580c',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionButtonPrimaryText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  actionButtonSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: TC.raised,
    paddingVertical: 10,
    borderRadius: 8,
  },
  actionButtonSecondaryText: {
    color: '#f97316',
    fontSize: 13,
    fontWeight: '500',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: TC.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: TC.muted,
    textAlign: 'center',
    marginBottom: 20,
  },
  emptyButton: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
  },
  emptyButtonGradient: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  bottomPadding: {
    height: 20,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '90%',
    backgroundColor: TC.surface,
    borderRadius: 20,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: TC.hairline,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: TC.text,
  },
  modalCloseButton: {
    padding: 4,
  },
  modalBody: {
    padding: 20,
    gap: 20,
  },
  starsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  starButton: {
    padding: 4,
  },
  commentContainer: {
    gap: 8,
  },
  commentLabel: {
    fontSize: 14,
    color: TC.muted,
  },
  commentInput: {
    backgroundColor: TC.raised,
    borderRadius: 12,
    padding: 12,
    color: TC.text,
    fontSize: 14,
    height: 100,
    textAlignVertical: 'top',
  },
  submitButton: {
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
  },
  submitGradient: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
});