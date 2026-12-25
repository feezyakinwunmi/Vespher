// app/screens/vendor/VendorOrderDetailsScreen.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Image,
  ActivityIndicator,
  Alert,
  Linking,
  Dimensions,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { supabase } from '../../lib/supabase';
import { estimatePaystackFee } from '../../utils/fees';
import Toast from 'react-native-toast-message';
import { humanize } from '../../utils/text';
import { TC } from '../../theme/palette';
import { PackHeader } from '../../components/PackHeader';

const { width } = Dimensions.get('window');

type OrderStatus = 'pending' | 'confirmed' | 'preparing' | 'ready' | 'picked_up' | 'in_transit' | 'delivered' | 'cancelled';
// ✅ Add interface for fee breakdown
interface FeeBreakdown {
  subtotal: number;
  platformCommission: number;
  paystackFee: number;
  vatOnFee: number;
  stampDuty: number;
  vendorPayout: number;
  platformNetEarnings: number;
}

export function VendorOrderDetailsScreen() {
  const navigation = useNavigation();
  const showToast = (message: string) => {
    Toast.show({
      type: 'success',
      text1: message,
      position: 'bottom',
      visibilityTime: 2000,
    });
  };
  const route = useRoute();
  const { orderId } = route.params as { orderId: string };

  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [riderId, setRiderId] = useState<string | null>(null);
  const [riderLocation, setRiderLocation] = useState<{ latitude: number; longitude: number; timestamp?: string } | null>(null);
  const [rider, setRider] = useState<any>(null);
  const [riderGear, setRiderGear] = useState<{ bag_code: string | null; plate_number: string | null } | null>(null);
  const [customer, setCustomer] = useState<any>(null);
  const [updating, setUpdating] = useState(false);
  const [platformSettings, setPlatformSettings] = useState<any>(null);
  const [feeBreakdown, setFeeBreakdown] = useState<any>(null);
  const [mapReady, setMapReady] = useState(false);
  const [region, setRegion] = useState<Region>({
    latitude: 6.5244,
    longitude: 3.3792,
    latitudeDelta: 0.0922,
    longitudeDelta: 0.0421,
  });
  
  const mapRef = useRef<MapView>(null);
  const subscriptionRef = useRef<any>(null);

  useEffect(() => {
    fetchOrderDetails();
    fetchPlatformSettings();
    return () => {
      if (subscriptionRef.current) {
        subscriptionRef.current.unsubscribe();
      }
    };
  }, [orderId]);

  

  const fetchPlatformSettings = async () => {
    try {
      const { data, error } = await supabase
        .from('platform_settings')
        .select('*')
        .order('id', { ascending: false })
        .limit(1)
        .single();

      if (error) throw error;
      setPlatformSettings(data);
    } catch (error) {
      console.error('Error fetching platform settings:', error);
    }
  };

  const calculateFeeBreakdown = (orderData: any) => {
    if (!orderData) return null;

    const subtotal = orderData.subtotal || 0;
    // Takeaway pack fees go to the restaurant in full, so commission is on food only
    const packagingFee = orderData.packaging_fee || 0;
    const platformCommission = orderData.platform_commission || Math.round((subtotal - packagingFee) * 0.1);
    const vendorPayout = orderData.vendor_payout || (subtotal - platformCommission);
    
    const paystackFee = orderData.flutterwave_fee ?? (orderData.payment_method === 'card' ? estimatePaystackFee(orderData.total || 0) : 0);
    const vatOnFee = orderData.vat_on_fee || Math.round(paystackFee * 0.075);
    const stampDuty = orderData.stamp_duty || (orderData.total >= 10000 ? 50 : 0);
    const platformNetEarnings = orderData.platform_net_earnings || 
      (platformCommission - paystackFee - vatOnFee - stampDuty);

    return {
      subtotal,
      packagingFee,
      platformCommission,
      paystackFee,
      vatOnFee,
      stampDuty,
      vendorPayout,
      platformNetEarnings,
    };
  };

  const fetchOrderDetails = async () => {
    try {
      setLoading(true);

      const { data, error } = await supabase
        .from('orders')
        .select(`
          *,
          vendor:vendors(*),
          rider:rider_id(*),
          items:order_items(
            *,
            product:products(*)
          )
        `)
        .eq('id', orderId)
        .single();

      if (error) throw error;

      setOrder(data);
      setFeeBreakdown(calculateFeeBreakdown(data));

      if (data.customer_id) {
        const { data: customerData } = await supabase
          .from('users')
          .select('id, name, phone, email, avatar_url')
          .eq('id', data.customer_id)
          .single();

        setCustomer(customerData);
      }

      if (data.rider_id) {
        setRiderId(data.rider_id);
        setRider(data.rider);
        supabase
          .rpc('order_rider_gear', { p_order_id: String(data.id) })
          .then(({ data: gear }) => setRiderGear(Array.isArray(gear) ? gear[0] || null : gear || null));

        const { data: riderLocData, error: locError } = await supabase
          .from('users')
          .select('current_latitude, current_longitude, last_location_update')
          .eq('id', data.rider_id)
          .single();

        if (locError) {
          console.warn('No rider location yet:', locError.message);
        } else if (riderLocData?.current_latitude && riderLocData?.current_longitude) {
          setRiderLocation({
            latitude: Number(riderLocData.current_latitude),
            longitude: Number(riderLocData.current_longitude),
            timestamp: riderLocData.last_location_update || new Date().toISOString(),
          });
        }
      }
    } catch (error) {
      console.error('Error fetching order:', error);
      showToast('Failed to load order details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!riderId) return;

    if (subscriptionRef.current) {
      subscriptionRef.current.unsubscribe();
    }

    subscriptionRef.current = supabase
      .channel(`rider-location-${riderId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${riderId}`,
        },
        (payload: any) => {
          if (payload.new.current_latitude && payload.new.current_longitude) {
            setRiderLocation({
              latitude: Number(payload.new.current_latitude),
              longitude: Number(payload.new.current_longitude),
              timestamp: payload.new.last_location_update || new Date().toISOString(),
            });
          }
        }
      )
      .subscribe();

    return () => {
      if (subscriptionRef.current) {
        subscriptionRef.current.unsubscribe();
      }
    };
  }, [riderId]);

 const centerMap = () => {
    if (!mapRef.current) return;
    
    const points: { latitude: number; longitude: number }[] = [];
    
    if (order?.vendor?.latitude && order?.vendor?.longitude) {
      points.push({ latitude: order.vendor.latitude, longitude: order.vendor.longitude });
    }
    
    if (order?.delivery_address?.latitude && order?.delivery_address?.longitude) {
      points.push({ latitude: order.delivery_address.latitude, longitude: order.delivery_address.longitude });
    }
    
    if (riderLocation) {
      points.push({ latitude: riderLocation.latitude, longitude: riderLocation.longitude });
    }
    
    if (points.length === 0) return;
    
    if (points.length === 1) {
      mapRef.current.animateToRegion({
        latitude: points[0].latitude,
        longitude: points[0].longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      }, 500);
      return;
    }
    
    // Calculate bounds
    let minLat = points[0].latitude, maxLat = points[0].latitude;
    let minLng = points[0].longitude, maxLng = points[0].longitude;
    
    points.forEach(point => {
      minLat = Math.min(minLat, point.latitude);
      maxLat = Math.max(maxLat, point.latitude);
      minLng = Math.min(minLng, point.longitude);
      maxLng = Math.max(maxLng, point.longitude);
    });
    
    const padding = 0.02;
    const newRegion = {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: (maxLat - minLat) + padding,
      longitudeDelta: (maxLng - minLng) + padding,
    };
    
    mapRef.current.animateToRegion(newRegion, 500);
    setRegion(newRegion);
  };

  const updateOrderStatus = async (newStatus: OrderStatus) => {
    if (!order) return;

    setUpdating(true);
    try {
      const updates: any = {
        status: newStatus,
        updated_at: new Date().toISOString(),
      };

      if (newStatus === 'preparing') {
        updates.prepared_at = new Date().toISOString();
      } else if (newStatus === 'ready') {
        updates.ready_at = new Date().toISOString();
      }

      const { error } = await supabase
        .from('orders')
        .update(updates)
        .eq('id', order.id);

      if (error) throw error;

      showToast(`Order status updated to ${newStatus}`);
      fetchOrderDetails();
    } catch (error) {
      console.error('Error updating order:', error);
      showToast('Failed to update order status');
    } finally {
      setUpdating(false);
    }
  };

  const handleCallRider = () => {
    if (rider?.phone) {
      Linking.openURL(`tel:${rider.phone}`);
    } else {
      showToast('Rider phone not available');
    }
  };

  const handleWhatsAppRider = () => {
    if (rider?.phone) {
      const formatted = rider.phone.replace(/\+/g, '').replace(/\s/g, '');
      Linking.openURL(`https://wa.me/${formatted}`);
    }
  };

  const handleCallCustomer = () => {
    if (customer?.phone) {
      Linking.openURL(`tel:${customer.phone}`);
    }
  };

  const handleWhatsAppCustomer = () => {
    if (customer?.phone) {
      const formatted = customer.phone.replace(/\+/g, '').replace(/\s/g, '');
      Linking.openURL(`https://wa.me/${formatted}`);
    }
  };

  const handleNavigate = (lat?: number, lng?: number) => {
    if (!lat || !lng) {
      showToast('Coordinates not available');
      return;
    }
    const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    Linking.openURL(url).catch(() => {
      showToast('Could not open maps');
    });
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: '#f59e0b',
      confirmed: '#3b82f6',
      preparing: '#f97316',
      ready: '#10b981',
      picked_up: '#8b5cf6',
      in_transit: '#f97316',
      delivered: '#10b981',
      cancelled: '#ef4444',
    };
    return colors[status] || TC.muted;
  };

  const getStatusActions = () => {
    if (!order) return null;
    const actions = [];

    if (order.status === 'confirmed') {
      actions.push(
        <TouchableOpacity
          key="preparing"
          style={[styles.actionButton, styles.preparingButton]}
          onPress={() => updateOrderStatus('preparing')}
          disabled={updating}
        >
          <Feather name="coffee" size={18} color="#fff" />
          <Text style={styles.actionButtonText}>Start preparing</Text>
        </TouchableOpacity>
      );
    }

    if (order.status === 'preparing') {
      actions.push(
        <TouchableOpacity
          key="ready"
          style={[styles.actionButton, styles.readyButton]}
          onPress={() => updateOrderStatus('ready')}
          disabled={updating}
        >
          <Feather name="check-circle" size={18} color="#fff" />
          <Text style={styles.actionButtonText}>Mark as Ready</Text>
        </TouchableOpacity>
      );
    }

    return actions.length > 0 ? actions : null;
  };

  const formatLastUpdate = (timestamp?: string) => {
    if (!timestamp) return 'Never';
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getEventTypeLabel = (eventType: string) => {
    const types: Record<string, string> = {
      party: 'Party/Celebration',
      corporate: 'Corporate Event',
      family: 'Family Gathering',
      dietary: 'Dietary Restrictions',
      allergies: 'Allergies',
      other: 'Other',
    };
    return types[eventType] || eventType;
  };
  // Add this function to render promotion details
const renderPromotionDetails = () => {
  if (!order?.items) return null;
  
  // Check if any item is from a promotion
  const hasPromotion = order.items.some((item: any) => item.is_promotion || item.promotion_id);
  
  if (!hasPromotion) return null;
  
  return (
    <View style={styles.promotionCard}>
      <View style={styles.promotionHeader}>
        <Feather name="gift" size={18} color="#f97316" />
        <Text style={styles.promotionTitle}>Promotion order</Text>
      </View>
      
      {order.items.map((item: any, index: number) => (
        <React.Fragment key={index}>
        <PackHeader order={order} items={order.items || []} index={index} />
        {(() => {
        if (item.is_promotion || item.promotion_id) {
          return (
            <View key={index} style={styles.promotionItem}>
              <View style={styles.promotionItemHeader}>
                <Text style={styles.promotionItemName}>{item.name}</Text>
                {item.is_free_item && (
                  <View style={styles.freeBadge}>
                    <Text style={styles.freeBadgeText}>Free</Text>
                  </View>
                )}
              </View>
              {item.combo_details && (
                <Text style={styles.comboDetailText}>
                  Buy {item.combo_details.buy_quantity} get {item.combo_details.get_quantity} {item.combo_details.free_product_name} FREE
                </Text>
              )}
              {item.is_combo_main && (
                <Text style={styles.comboMainText}>
                  Main item in combo
                </Text>
              )}
              {item.is_free_item && (
                <Text style={styles.comboFreeText}>
                  Free gift with purchase
                </Text>
              )}
            </View>
          );
        }
        return null;
      })()}
        </React.Fragment>
      ))}
    </View>
  );
};


// app/screens/vendor/VendorOrderDetailsScreen.tsx
// Add this function after renderPromotionDetails and before renderEarningsBreakdown

// ✅ Render discount details (same as OrderDetailsModal)
const renderDiscountDetails = () => {
  if (!order?.discount || order.discount === 0) return null;

  // Read directly from order fields
  const discountCode = order.discount_code;
  const discountType = order.discount_type;
  const discountPercentage = order.discount_percentage;
  const discountMeta = order.discount_metadata || {};
  
  // Check if it's a first order discount
  const isFirstOrder = discountCode === 'FIRST_ORDER' || discountMeta?.type === 'first_order';
  
  // Check if it's a promo code discount
  const isPromoCode = discountCode && discountCode !== 'FIRST_ORDER' && discountCode !== 'UNKNOWN_DISCOUNT';
  
  // Determine if this is a vendor promo code
  const hasVendorId = discountMeta?.vendor_id !== null && discountMeta?.vendor_id !== undefined;
  const appliedByVendor = discountMeta?.applied_by === 'vendor';
  const isVendorPromo = hasVendorId || appliedByVendor;
  const vendorName = discountMeta?.vendor_name;

  // First Order Discount
  if (isFirstOrder) {
    return (
      <View style={styles.discountSection}>
        <View style={styles.discountHeader}>
          <Feather name="star" size={16} color="#f59e0b" />
          <Text style={[styles.discountTitle, { color: '#f59e0b' }]}>First order discount</Text>
        </View>
        <View style={styles.discountCard}>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Code:</Text>
            <Text style={styles.discountCodeValue}>{discountCode || 'FIRST_ORDER'}</Text>
          </View>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Discount:</Text>
            <Text style={styles.discountValue}>
              {discountPercentage ? `${discountPercentage}% OFF` : `₦${order.discount.toLocaleString()} OFF`}
            </Text>
          </View>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Description:</Text>
            <Text style={styles.discountDesc}>
              {discountMeta?.description || 'First order discount - 10% off'}
            </Text>
          </View>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Type:</Text>
            <Text style={[styles.discountTypeBadge, styles.platformTypeBadge]}>
              Platform promotion
            </Text>
          </View>
        </View>
        <View style={styles.savingsRow}>
          <Text style={styles.savingsLabel}>Total Savings:</Text>
          <Text style={styles.savingsAmount}>-₦{order.discount.toLocaleString()}</Text>
        </View>
      </View>
    );
  }

  // Promo Code Discount
  if (isPromoCode) {
    const promoCodeValue = discountMeta?.code || discountCode;
    const promoDiscountValue = discountMeta?.discount_value || discountPercentage;
    const promoDiscountType = discountMeta?.discount_type || discountType;
    
    return (
      <View style={styles.discountSection}>
        <View style={styles.discountHeader}>
          <Feather name="tag" size={16} color="#f43f5e" />
          <Text style={styles.discountTitle}>Promo code applied</Text>
        </View>
        <View style={styles.discountCard}>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Code:</Text>
            <Text style={styles.discountCodeValue}>{promoCodeValue}</Text>
          </View>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Discount:</Text>
            <Text style={styles.discountValue}>
              {promoDiscountType === 'percentage' 
                ? `${promoDiscountValue || discountPercentage}% OFF`
                : `₦${(discountMeta?.discount_value || order.discount).toLocaleString()} OFF`}
            </Text>
          </View>
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>Type:</Text>
            <Text style={[
              styles.discountTypeBadge,
              isVendorPromo ? styles.vendorTypeBadge : styles.platformTypeBadge
            ]}>
              {isVendorPromo ? 'Store Promo Code' : 'Platform Promo Code'}
            </Text>
          </View>
          {vendorName && (
            <View style={styles.discountRow}>
              <Text style={styles.discountLabel}>Store:</Text>
              <Text style={styles.discountDesc}>{vendorName}</Text>
            </View>
          )}
          {discountMeta?.description && (
            <View style={styles.discountRow}>
              <Text style={styles.discountLabel}>Description:</Text>
              <Text style={styles.discountDesc}>{discountMeta.description}</Text>
            </View>
          )}
        </View>
        <View style={styles.savingsRow}>
          <Text style={styles.savingsLabel}>Total Savings:</Text>
          <Text style={styles.savingsAmount}>-₦{order.discount.toLocaleString()}</Text>
        </View>
      </View>
    );
  }

  // Unknown / Fallback
  return (
    <View style={styles.discountSection}>
      <View style={styles.discountHeader}>
        <Feather name="tag" size={16} color="#f43f5e" />
        <Text style={styles.discountTitle}>Discount applied</Text>
      </View>
      <View style={styles.discountCard}>
        <Text style={styles.discountAmount}>
          -₦{order.discount.toLocaleString()}
        </Text>
        <Text style={styles.discountNote}>
          {discountPercentage ? `${discountPercentage}% off` : 'Special offer applied'}
        </Text>
      </View>
      <View style={styles.savingsRow}>
        <Text style={styles.savingsLabel}>Total Savings:</Text>
        <Text style={styles.savingsAmount}>-₦{order.discount.toLocaleString()}</Text>
      </View>
    </View>
  );
};






  // ✅ Render earnings breakdown
 // ✅ Render earnings breakdown with discount info
const renderEarningsBreakdown = () => {
  if (!feeBreakdown) return null;

  // Get discount info from order
  const discountAmount = order?.discount || 0;
  const discountCode = order?.discount_code;
  const discountMeta = order?.discount_metadata || {};
  const isFirstOrder = discountCode === 'FIRST_ORDER' || discountMeta?.type === 'first_order';
  const isVendorPromo = discountMeta?.applied_by === 'vendor';
  const isPlatformPromo = discountMeta?.applied_by === 'platform' && !isFirstOrder;

  return (
    <View style={styles.earningsCard}>
      <Text style={styles.sectionTitle}>Earnings breakdown</Text>
      
      <View style={styles.earningsRow}>
        <Text style={styles.earningsLabel}>Order Subtotal:</Text>
        <Text style={styles.earningsValue}>₦{feeBreakdown.subtotal.toLocaleString()}</Text>
      </View>
      {feeBreakdown.packagingFee > 0 && (
        <View style={styles.earningsRow}>
          <Text style={styles.earningsLabel}>Includes takeaway packs (no commission):</Text>
          <Text style={styles.earningsValue}>₦{feeBreakdown.packagingFee.toLocaleString()}</Text>
        </View>
      )}

      {/* ✅ Discount Section */}
      {discountAmount > 0 && (
        <>
          <View style={styles.earningsRow}>
            <Text style={styles.earningsLabel}>
              {isFirstOrder ? 'First Order Discount (10%):' : 
               isVendorPromo ? `Promo Discount (${discountCode}):` :
               isPlatformPromo ? `Platform Promo Discount (${discountCode || 'Promo'}):` :
               'Discount:'}
            </Text>
            <Text style={[styles.earningsValue, styles.deduction]}>
              -₦{discountAmount.toLocaleString()}
            </Text>
          </View>
          
          {/* Show discount details if available */}
          {discountCode && discountCode !== 'FIRST_ORDER' && (
            <View style={styles.discountInfoRow}>
              <Text style={styles.discountInfoText}>
                {isVendorPromo ? 'Store Promo Code' : 'Platform Promo Code'}: {discountCode}
              </Text>
              {discountMeta?.vendor_name && (
                <Text style={styles.discountInfoSubtext}>
                  by {discountMeta.vendor_name}
                </Text>
              )}
            </View>
          )}
          {isFirstOrder && (
            <View style={styles.discountInfoRow}>
              <Text style={styles.discountInfoText}>
                First time customer - 10% off
              </Text>
            </View>
          )}
        </>
      )}

      <View style={styles.earningsDivider} />

      <View style={styles.earningsRow}>
        <Text style={styles.earningsLabel}>Platform Commission (10%):</Text>
        <Text style={[styles.earningsValue, styles.deduction]}>
          -₦{feeBreakdown.platformCommission.toLocaleString()}
        </Text>
      </View>

      <View style={styles.earningsRow}>
        <Text style={styles.earningsLabel}>Paystack Fee:</Text>
        <Text style={[styles.earningsValue, styles.deduction]}>
          -₦{feeBreakdown.paystackFee.toLocaleString()}
        </Text>
      </View>

      <View style={styles.earningsRow}>
        <Text style={styles.earningsLabel}>VAT on Fee (7.5%):</Text>
        <Text style={[styles.earningsValue, styles.deduction]}>
          -₦{feeBreakdown.vatOnFee.toLocaleString()}
        </Text>
      </View>

      {feeBreakdown.stampDuty > 0 && (
        <View style={styles.earningsRow}>
          <Text style={styles.earningsLabel}>Stamp Duty:</Text>
          <Text style={[styles.earningsValue, styles.deduction]}>
            -₦{feeBreakdown.stampDuty.toLocaleString()}
          </Text>
        </View>
      )}

      <View style={styles.earningsDivider} />

      <View style={[styles.earningsRow, styles.netEarningsRow]}>
        <Text style={styles.netEarningsLabel}>Your Net Payout:</Text>
        <Text style={styles.netEarningsValue}>₦{feeBreakdown.vendorPayout.toLocaleString()}</Text>
      </View>

      {/* Show discount impact note */}
      {discountAmount > 0 && (
        <View style={styles.discountImpactNote}>
          <Feather name="info" size={12} color="#f59e0b" />
          <Text style={styles.discountImpactText}>
            {isVendorPromo 
              ? `This promo code discount (₦${discountAmount.toLocaleString()}) was borne by you (the vendor).`
              : `This discount (₦${discountAmount.toLocaleString()}) was borne by the platform.`}
          </Text>
        </View>
      )}

      <View style={styles.earningsNote}>
        <Feather name="info" size={12} color="#f97316" />
        <Text style={styles.earningsNoteText}>
          Payout will be sent to your registered bank account within 1-3 business days
        </Text>
      </View>
    </View>
  );
};

const renderScheduledDetails = () => {
  if (!order?.is_scheduled) return null;

  const scheduledDateTime = order.scheduled_datetime ? new Date(order.scheduled_datetime) : null;

  return (
    <View style={styles.scheduledCard}>
      <Text style={styles.sectionTitle}>
        <Feather name="calendar" size={16} color="#8b5cf6" /> Scheduled order
      </Text>
      
      {scheduledDateTime && (
        <>
          <View style={styles.infoRow}>
            <Feather name="calendar" size={16} color="#f97316" />
            <Text style={styles.infoText}>
              Date: {scheduledDateTime.toLocaleDateString()}
            </Text>
          </View>
          
          <View style={styles.infoRow}>
            <Feather name="clock" size={16} color="#f97316" />
            <Text style={styles.infoText}>
              Time: {scheduledDateTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
        </>
      )}
      
      {order.event_type && order.event_type !== 'other' && (
        <View style={styles.infoRow}>
          <Feather name="tag" size={16} color="#f97316" />
          <Text style={styles.infoText}>
            Event Type: {order.event_type.charAt(0).toUpperCase() + order.event_type.slice(1)}
          </Text>
        </View>
      )}
      
      {order.special_request_category && (
        <View style={styles.infoRow}>
          <Feather name="alert-circle" size={16} color="#f97316" />
          <Text style={styles.infoText}>
            Request Category: {order.special_request_category}
          </Text>
        </View>
      )}
      
      {order.special_request_text && (
        <View style={styles.instructionsContainer}>
          <Text style={styles.instructionsLabel}>Special Request:</Text>
          <Text style={styles.instructionsText}>{order.special_request_text}</Text>
        </View>
      )}
    </View>
  );
};

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f97316" />
        <Text style={styles.loadingText}>Loading order details...</Text>
      </View>
    );
  }

  if (!order) {
    return (
      <View style={styles.errorContainer}>
        <Feather name="alert-circle" size={48} color="#ef4444" />
        <Text style={styles.errorTitle}>Order not found</Text>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.errorButton}>
          <Text style={styles.errorButtonText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const statusActions = getStatusActions();

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Feather name="arrow-left" size={24} color={TC.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Order #{order?.order_number || order?.id?.slice(0, 8)}</Text>
        <TouchableOpacity onPress={centerMap} style={styles.centerButton}>
          <Feather name="target" size={20} color="#f97316" />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.mapContainer}>
          {!mapReady && (
            <View style={styles.mapLoadingOverlay}>
              <ActivityIndicator size="large" color="#f97316" />
            </View>
          )}
          
             <MapView
            ref={mapRef}
            style={styles.map}
            provider={PROVIDER_GOOGLE}
            initialRegion={region}
            region={region}
            onMapReady={() => setMapReady(true)}
            showsUserLocation={true}
            showsMyLocationButton={false}
          >
            {/* Vendor Marker */}
            {order?.vendor?.latitude && order?.vendor?.longitude && (
              <Marker
                coordinate={{
                  latitude: order.vendor.latitude,
                  longitude: order.vendor.longitude,
                }}
                title="Restaurant"
              >
                <View style={[styles.marker, { backgroundColor: '#ea580c' }]}>
                  <Feather name="coffee" size={18} color="#fff" />
                </View>
              </Marker>
            )}
            
            {/* Delivery Location Marker */}
            {order?.delivery_address?.latitude && order?.delivery_address?.longitude && (
              <Marker
                coordinate={{
                  latitude: order.delivery_address.latitude,
                  longitude: order.delivery_address.longitude,
                }}
                title="Delivery location"
              >
                <View style={[styles.marker, { backgroundColor: '#10b981' }]}>
                  <Feather name="home" size={18} color="#fff" />
                </View>
              </Marker>
            )}
            
            {/* Rider Marker */}
            {riderLocation && (
              <Marker
                coordinate={{
                  latitude: riderLocation.latitude,
                  longitude: riderLocation.longitude,
                }}
                title="Rider"
              >
                <View style={[styles.marker, { backgroundColor: '#3b82f6' }]}>
                  <Feather name="truck" size={18} color="#fff" />
                </View>
              </Marker>
            )}
            
            {/* Route Line between vendor and delivery */}
            {order?.vendor?.latitude && order?.vendor?.longitude && 
             order?.delivery_address?.latitude && order?.delivery_address?.longitude && (
              <Polyline
                coordinates={[
                  { latitude: order.vendor.latitude, longitude: order.vendor.longitude },
                  { latitude: order.delivery_address.latitude, longitude: order.delivery_address.longitude },
                ]}
                strokeColor="#f97316"
                strokeWidth={4}
              />
            )}
          </MapView>

          {/* Map Legend */}
          <View style={styles.mapLegend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#ea580c' }]} />
              <Text style={styles.legendText}>Restaurant</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#10b981' }]} />
              <Text style={styles.legendText}>Delivery</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#3b82f6' }]} />
              <Text style={styles.legendText}>Rider</Text>
            </View>
          </View>

          <View style={styles.mapStatus}>
            <Text style={styles.mapStatusText}>
              {riderLocation
                ? 'Rider is on the way'
                : order?.status === 'ready'
                ? 'Waiting for rider assignment'
                : `Order status: ${order?.status?.replace('_', ' ')}`}
            </Text>
          </View>
        </View>

        {statusActions && (
          <View style={styles.statusActionsContainer}>
            {statusActions}
          </View>
        )}

        <View style={styles.statusCard}>
          <Text style={styles.statusLabel}>Order status</Text>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(order?.status) }]}>
            <Text style={styles.statusBadgeText}>{humanize(order?.status)}</Text>
          </View>
        </View>

        {/* ✅ Scheduled Details - Now from orders table */}
        {renderScheduledDetails()}

        {/* ✅ Earnings Breakdown */}
        {feeBreakdown && renderEarningsBreakdown()}

        <View style={styles.customerCard}>
          <Text style={styles.sectionTitle}>Customer details</Text>
          <View style={styles.customerInfo}>
            <View style={styles.customerAvatar}>
              {customer?.avatar_url ? (
                <Image source={{ uri: customer.avatar_url }} style={styles.customerAvatarImage} />
              ) : (
                <View style={[styles.customerAvatarPlaceholder, { backgroundColor: '#ea580c' }]}>
                  <Text style={styles.customerAvatarText}>
                    {customer?.name?.charAt(0) || order?.customer_name?.charAt(0) || 'C'}
                  </Text>
                </View>
              )}
            </View>
            <View style={styles.customerDetails}>
              <Text style={styles.customerName}>
                {customer?.name || order?.customer_name || 'Customer'}
              </Text>
              <View style={styles.contactRow}>
                <Feather name="phone" size={14} color={TC.muted} />
                <Text style={styles.contactText}>{customer?.phone || order?.customer_phone || 'No phone'}</Text>
              </View>
              {customer?.email && (
                <View style={styles.contactRow}>
                  <Feather name="mail" size={14} color={TC.muted} />
                  <Text style={styles.contactText}>{customer.email}</Text>
                </View>
              )}
            </View>
            {customer?.phone && (
              <View style={styles.actionButtonsSmall}>
                <TouchableOpacity onPress={handleCallCustomer} style={styles.iconButton}>
                  <Feather name="phone" size={18} color="#10b981" />
                </TouchableOpacity>
                <TouchableOpacity onPress={handleWhatsAppCustomer} style={styles.iconButton}>
                  <Feather name="message-circle" size={18} color="#25D366" />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        <View style={styles.infoCard}>
          <Text style={styles.sectionTitle}>Delivery address</Text>
          <View style={styles.infoRow}>
            <Feather name="map-pin" size={16} color="#f97316" />
            <Text style={styles.infoText}>
              {order?.delivery_address?.street}, {order?.delivery_address?.area || ''}
            </Text>
          </View>
          {order?.delivery_address?.phone && (
            <View style={styles.infoRow}>
              <Feather name="phone" size={16} color={TC.muted} />
              <Text style={styles.infoText}>{order.delivery_address.phone}</Text>
            </View>
          )}
        </View>

        {rider && (
          <View style={styles.riderCard}>
            <Text style={styles.sectionTitle}>Rider details</Text>
            <View style={styles.riderInfo}>
              <View style={styles.riderAvatar}>
                {rider.avatar_url ? (
                  <Image source={{ uri: rider.avatar_url }} style={styles.riderAvatarImage} />
                ) : (
                  <View style={[styles.riderAvatarPlaceholder, { backgroundColor: '#ea580c' }]}>
                    <Text style={styles.riderAvatarText}>
                      {rider.name?.charAt(0) || 'R'}
                    </Text>
                  </View>
                )}
              </View>
              <View style={styles.riderDetails}>
                <Text style={styles.riderName}>{rider.name}</Text>
                <Text style={styles.riderPhone}>{rider.phone}</Text>
                {rider.vehicle_type && (
                  <Text style={styles.riderVehicle}>{rider.vehicle_type}{riderGear?.plate_number ? ` · ${riderGear.plate_number}` : ''}</Text>
                )}
              </View>
              <View style={styles.riderActions}>
                <TouchableOpacity onPress={handleCallRider} style={styles.riderAction}>
                  <Feather name="phone" size={18} color="#10b981" />
                </TouchableOpacity>
                <TouchableOpacity onPress={handleWhatsAppRider} style={styles.riderAction}>
                  <Feather name="message-circle" size={18} color="#25D366" />
                </TouchableOpacity>
              </View>
            </View>
            <View style={[styles.gearBox, !riderGear?.bag_code && styles.gearBoxWarn]}>
              <Feather name="shopping-bag" size={16} color={riderGear?.bag_code ? '#10b981' : '#f59e0b'} />
              <View style={{ flex: 1 }}>
                <Text style={styles.gearTitle}>
                  {riderGear?.bag_code ? `Vesphe bag ${riderGear.bag_code}` : 'No Vesphe bag on record'}
                </Text>
                <Text style={styles.gearText}>
                  {riderGear?.bag_code
                    ? 'Only hand the order to this rider if their bag shows this code.'
                    : "Don't hand over the order. Contact Vesphe support."}
                </Text>
              </View>
            </View>
            {riderLocation && (
              <Text style={styles.lastUpdated}>
                Last location update: {formatLastUpdate(riderLocation.timestamp)}
              </Text>
            )}
          </View>
        )}

      <View style={styles.itemsCard}>
  <Text style={styles.sectionTitle}>Order items</Text>
  {order?.items?.map((item: any, index: number) => (
    <React.Fragment key={index}>
    <PackHeader order={order} items={order.items || []} index={index} />
    <View key={index} style={styles.itemRow}>
      <View style={styles.itemInfo}>
        <Text style={styles.itemName}>{item.name}</Text>
        <Text style={styles.itemQuantity}>x{item.quantity}</Text>
      </View>
      <Text style={styles.itemPrice}>₦{(item.price * item.quantity).toLocaleString()}</Text>
    </View>
    </React.Fragment>
  ))}

  {/* ✅ Add discount details here */}
  {renderDiscountDetails()}

  <View style={styles.totalRow}>
    <Text style={styles.totalLabel}>Total</Text>
    <Text style={styles.totalValue}>₦{order?.total?.toLocaleString()}</Text>
  </View>
</View>
        
        {renderPromotionDetails()}


        <View style={styles.paymentCard}>
          <Text style={styles.sectionTitle}>Payment information</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Method:</Text>
            <Text style={styles.infoValue}>{order?.payment_method || 'N/A'}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Status:</Text>
            <Text style={[styles.infoValue, { color: order?.payment_status === 'paid' ? '#10b981' : '#f59e0b' }]}>
              {humanize(order?.payment_status) || 'Pending'}
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// Add new styles for earnings breakdown
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: TC.bg,
    paddingBottom: 60,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: TC.bg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: TC.muted,
    marginTop: 12,
    fontSize: 14,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: TC.bg,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: TC.text,
    marginTop: 16,
    marginBottom: 20,
  },
  errorButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: '#ea580c',
    borderRadius: 8,
  },
  errorButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  scheduledCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(139,92,246,0.3)',
  },
  instructionsContainer: {
    marginTop: 12,
    padding: 12,
    backgroundColor: TC.raised,
    borderRadius: 8,
  },
  instructionsLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#f97316',
    marginBottom: 4,
  },
  instructionsText: {
    fontSize: 13,
    color: TC.text,
    lineHeight: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: TC.hairline,
  },
  // Add these styles to the styles object
discountSection: {
  marginTop: 12,
  marginBottom: 8,
  padding: 12,
  backgroundColor: 'rgba(239,68,68,0.05)',
  borderRadius: 8,
  borderWidth: 1,
  borderColor: 'rgba(239,68,68,0.2)',
},
discountHeader: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  marginBottom: 10,
},
discountTitle: {
  fontSize: 13,
  fontWeight: '600',
  color: '#f43f5e',
},
// Add these styles
discountInfoRow: {
  marginTop: 4,
  marginBottom: 8,
  paddingLeft: 12,
  borderLeftWidth: 2,
  borderLeftColor: '#f97316',
},
discountInfoText: {
  fontSize: 11,
  color: '#f97316',
},
discountInfoSubtext: {
  fontSize: 10,
  color: TC.muted,
  marginTop: 2,
},
discountImpactNote: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  backgroundColor: 'rgba(245,158,11,0.1)',
  padding: 10,
  borderRadius: 8,
  marginTop: 12,
  marginBottom: 8,
},
discountImpactText: {
  flex: 1,
  fontSize: 11,
  color: '#f59e0b',
  lineHeight: 16,
},
discountCard: {
  backgroundColor: TC.raised,
  borderRadius: 8,
  padding: 10,
  gap: 6,
},
discountRow: {
  flexDirection: 'row',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
},
discountLabel: {
  width: 80,
  fontSize: 11,
  color: TC.muted,
},
discountCodeValue: {
  flex: 1,
  fontSize: 12,
  fontWeight: '600',
  color: '#f97316',
  fontFamily: 'monospace',
},
discountValue: {
  flex: 1,
  fontSize: 12,
  fontWeight: '600',
  color: '#10b981',
},
discountDesc: {
  flex: 1,
  fontSize: 11,
  color: TC.muted,
},
discountTypeBadge: {
  fontSize: 11,
  paddingHorizontal: 8,
  paddingVertical: 2,
  borderRadius: 4,
  overflow: 'hidden',
},
platformTypeBadge: {
  backgroundColor: 'rgba(139,92,246,0.1)',
  color: '#8b5cf6',
},
vendorTypeBadge: {
  backgroundColor: 'rgba(249,115,22,0.1)',
  color: '#f97316',
},
discountAmount: {
  fontSize: 16,
  fontWeight: '600',
  color: '#f43f5e',
  textAlign: 'center',
},
discountNote: {
  fontSize: 11,
  color: TC.muted,
  textAlign: 'center',
  marginTop: 4,
},
savingsRow: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  marginTop: 8,
  paddingTop: 8,
  borderTopWidth: 1,
  borderTopColor: 'rgba(239,68,68,0.2)',
},
savingsLabel: {
  fontSize: 12,
  color: '#f43f5e',
},
savingsAmount: {
  fontSize: 12,
  fontWeight: '600',
  color: '#f43f5e',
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
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
  },
  centerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: TC.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
 
  promotionCard: {
  backgroundColor: TC.surface,
  marginHorizontal: 16,
  marginBottom: 12,
  padding: 16,
  borderRadius: 12,
  borderWidth: 1,
  borderColor: 'rgba(249,115,22,0.3)',
},
promotionHeader: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  marginBottom: 12,
},
promotionTitle: {
  fontSize: 15,
  fontWeight: '600',
  color: '#f97316',
},
promotionItem: {
  backgroundColor: TC.bg,
  padding: 12,
  borderRadius: 8,
  marginBottom: 8,
  borderWidth: 1,
  borderColor: TC.hairline,
},
promotionItemHeader: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 4,
},
promotionItemName: {
  fontSize: 14,
  fontWeight: '500',
  color: '#fff',
},
freeBadge: {
  backgroundColor: 'rgba(16,185,129,0.2)',
  paddingHorizontal: 8,
  paddingVertical: 2,
  borderRadius: 4,
},
freeBadgeText: {
  fontSize: 10,
  color: '#10b981',
  fontWeight: '600',
},
comboDetailText: {
  fontSize: 11,
  color: '#f97316',
  marginTop: 4,
},
comboMainText: {
  fontSize: 10,
  color: TC.muted,
  marginTop: 2,
},
comboFreeText: {
  fontSize: 10,
  color: '#10b981',
  marginTop: 2,
},

  riderMarker: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'blue',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  callout: {
    backgroundColor: TC.surface,
    borderRadius: 8,
    padding: 12,
    minWidth: 200,
    borderWidth: 1,
    borderColor: TC.hairline3,
  },
  calloutTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#f97316',
    marginBottom: 4,
  },
  calloutAddress: {
    fontSize: 12,
    color: TC.text,
    marginBottom: 2,
  },
  calloutContact: {
    fontSize: 11,
    color: TC.muted,
    marginBottom: 8,
  },
  calloutButton: {
    backgroundColor: '#ea580c',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 4,
    alignItems: 'center',
  },
  calloutButtonText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
  },
  calloutRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  calloutIconButton: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 4,
    alignItems: 'center',
  },
  mapContainer: {
    height: 300,
    margin: 16,
    borderRadius: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  map: {
    flex: 1,
  },
  mapLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  marker: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },

  mapLegend: {
    position: 'absolute',
    bottom: 60,
    right: 16,
    backgroundColor: TC.surface,
    padding: 8,
    borderRadius: 8,
    gap: 4,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10,
    color: TC.text,
  },
  mapStatus: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(0,0,0,0.7)',
    padding: 8,
    borderRadius: 8,
  },
  mapStatusText: {
    color: TC.text,
    fontSize: 12,
    textAlign: 'center',
  },
  statusActionsContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 16,
    gap: 12,
  },
  actionButton: {
    flex: 1,
    height: 48,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  preparingButton: {
    backgroundColor: '#ea580c',
  },
  readyButton: {
    backgroundColor: '#10b981',
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  statusCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  statusLabel: {
    fontSize: 14,
    color: TC.muted,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  statusBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  earningsCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(249,115,22,0.2)',
  },
  earningsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  earningsLabel: {
    fontSize: 13,
    color: TC.muted,
  },
  earningsValue: {
    fontSize: 13,
    color: TC.text,
  },
  deduction: {
    color: '#f43f5e',
  },
  earningsDivider: {
    height: 1,
    backgroundColor: TC.hairline,
    marginVertical: 8,
  },
  netEarningsRow: {
    marginTop: 4,
  },
  netEarningsLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: TC.text,
  },
  netEarningsValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#10b981',
  },
  earningsNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(249,115,22,0.1)',
    padding: 10,
    borderRadius: 8,
    marginTop: 12,
  },
  earningsNoteText: {
    fontSize: 11,
    color: '#f97316',
    flex: 1,
  },
  customerCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 12,
  },
  customerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
    marginRight: 12,
  },
  customerAvatarImage: {
    width: '100%',
    height: '100%',
  },
  customerAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  customerAvatarText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  customerDetails: {
    flex: 1,
  },
  customerName: {
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 4,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  contactText: {
    fontSize: 13,
    color: TC.muted,
  },
  actionButtonsSmall: {
    flexDirection: 'row',
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: TC.hairline,
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: TC.muted,
    flex: 1,
  },
  infoLabel: {
    fontSize: 13,
    color: TC.muted,
    width: 80,
  },
  infoValue: {
    fontSize: 13,
    color: TC.text,
    flex: 1,
  },
  riderCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  riderInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  riderAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    marginRight: 12,
  },
  riderAvatarImage: {
    width: '100%',
    height: '100%',
  },
  riderAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  riderAvatarText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  riderDetails: {
    flex: 1,
  },
  gearBox: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(16,185,129,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
  },
  gearBoxWarn: { backgroundColor: 'rgba(245,158,11,0.08)', borderColor: 'rgba(245,158,11,0.3)' },
  gearTitle: { color: TC.text, fontSize: 14, fontWeight: '600' },
  gearText: { color: TC.subtle, fontSize: 12, marginTop: 2, lineHeight: 17 },
  riderName: {
    fontSize: 15,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 2,
  },
  riderPhone: {
    fontSize: 13,
    color: TC.muted,
  },
  riderVehicle: {
    fontSize: 11,
    color: TC.muted,
    marginTop: 2,
  },
  riderActions: {
    flexDirection: 'row',
    gap: 8,
  },
  riderAction: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: TC.hairline,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lastUpdated: {
    fontSize: 10,
    color: TC.muted,
    marginTop: 8,
    textAlign: 'right',
  },
  itemsCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  itemInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemName: {
    fontSize: 14,
    color: TC.text,
  },
  itemQuantity: {
    fontSize: 13,
    color: TC.muted,
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '500',
    color: '#f97316',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
  },
  totalValue: {
    fontSize: 18,
    fontWeight: '600',
    color: '#f97316',
  },
  paymentCard: {
    backgroundColor: TC.surface,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
});