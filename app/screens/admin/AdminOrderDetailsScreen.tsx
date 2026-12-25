// app/screens/admin/AdminOrderDetailsScreen.tsx
import React, { useState, useEffect } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';
import { humanize } from '../../utils/text';
import { TC } from '../../theme/palette';
import { PackHeader } from '../../components/PackHeader';

const { width } = Dimensions.get('window');

export function AdminOrderDetailsScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { orderId } = route.params as { orderId: string };
  
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [rider, setRider] = useState<any>(null);
  const [vendor, setVendor] = useState<any>(null);
  const [customer, setCustomer] = useState<any>(null);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const [showFinancialBreakdown, setShowFinancialBreakdown] = useState(false);

  useEffect(() => {
    fetchOrderDetails();
  }, [orderId]);

  const fetchOrderDetails = async () => {
    try {
      // Fetch order with all related data
      const { data, error } = await supabase
        .from('orders')
        .select(`
          *,
          customer:customer_id (
            id,
            name,
            phone,
            email
          ),
          vendor:vendor_id (
            id,
            name,
            phone,
            email,
            address,
            image_url
          ),
          rider:rider_id (
            id,
            name,
            phone,
            email,
            avatar_url
          )
        `)
        .eq('id', orderId)
        .single();

      if (error) throw error;

      // Fetch product images for all items
      const items = data.items || [];
      const productIds = items.map((item: any) => item.product_id).filter(Boolean);
      
      let productImages: Record<string, string> = {};
      if (productIds.length > 0) {
        const { data: products } = await supabase
          .from('products')
          .select('id, image_url')
          .in('id', productIds);
        
        productImages = (products || []).reduce((acc: Record<string, string>, product: any) => {
          acc[product.id] = product.image_url || '';
          return acc;
        }, {});
      }

      // Enrich items with product images
      const enrichedItems = items.map((item: any) => ({
        ...item,
        product: {
          id: item.product_id,
          name: item.name,
          price: item.price,
          image: productImages[item.product_id] || '',
        }
      }));

      setOrder({
        ...data,
        items: enrichedItems,
        itemCount: enrichedItems.length
      });

      if (data.vendor) setVendor(data.vendor);
      if (data.customer) setCustomer(data.customer);
      if (data.rider) setRider(data.rider);

    } catch (error) {
      console.error('Error fetching order:', error);
    } finally {
      setLoading(false);
    }
  };

  // ✅ Render discount details (same as vendor modal)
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

  const callRider = () => {
    if (rider?.phone) {
      Linking.openURL(`tel:${rider.phone}`);
    }
  };

  const messageRider = () => {
    if (rider?.phone) {
      Linking.openURL(`sms:${rider.phone}`);
    }
  };

  const callVendor = () => {
    if (vendor?.phone) {
      Linking.openURL(`tel:${vendor.phone}`);
    }
  };

  const callCustomer = () => {
    if (customer?.phone) {
      Linking.openURL(`tel:${customer.phone}`);
    }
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

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f97316" />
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

  // Calculate platform share from delivery (50%)
  const platformDeliveryShare = order.delivery_fee ? order.delivery_fee * 0.5 : 0;
  
  // Calculate rider share from delivery (50%)
  const riderShare = order.delivery_fee ? order.delivery_fee * 0.5 : 0;

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Feather name="arrow-left" size={24} color={TC.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Order #{order.order_number || order.id.slice(0, 8)}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Order Status Banner */}
        <View style={[styles.statusBanner, { backgroundColor: '#ea580c' }]}>
          <View style={styles.statusBannerContent}>
            <Text style={styles.statusBannerLabel}>Order status</Text>
            <View style={[styles.statusBannerBadge, { backgroundColor: getStatusColor(order.status) }]}>
              <Text style={styles.statusBannerText}>{humanize(order.status)}</Text>
            </View>
          </View>
          <Text style={styles.statusBannerDate}>
            {new Date(order.created_at).toLocaleString()}
          </Text>
        </View>

        {/* Order Items */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Order items</Text>
          {order.items?.map((item: any, index: number) => (
            <React.Fragment key={index}>
            <PackHeader order={order} items={order.items || []} index={index} />
            <View key={index} style={styles.itemCard}>
              <View style={styles.itemImageContainer}>
                {item.product?.image && !imageErrors[item.product.id] ? (
                  <Image
                    source={{ uri: item.product.image }}
                    style={styles.itemImage}
                    onError={() => setImageErrors(prev => ({ ...prev, [item.product.id]: true }))}
                  />
                ) : (
                  <View style={[styles.itemImagePlaceholder, { backgroundColor: '#ea580c' }]}>
                    <Feather name="package" size={20} color="#fff" />
                  </View>
                )}
              </View>
              <View style={styles.itemDetails}>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.itemPrice}>
                  ₦{item.price.toLocaleString()} x {item.quantity}
                </Text>
              </View>
              <Text style={styles.itemTotal}>
                ₦{(item.price * item.quantity).toLocaleString()}
              </Text>
            </View>
            </React.Fragment>
          ))}

          {/* Order Summary with Discount Details */}
          <View style={styles.summaryContainer}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>{(order.packaging_fee || 0) > 0 ? 'Food' : 'Subtotal'}</Text>
              <Text style={styles.summaryValue}>₦{((order.subtotal || 0) - (order.packaging_fee || 0)).toLocaleString()}</Text>
            </View>
            {(order.packaging_fee || 0) > 0 && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Takeaway packs ({Array.isArray(order.packs) ? order.packs.length : 0})</Text>
                <Text style={styles.summaryValue}>₦{(order.packaging_fee || 0).toLocaleString()}</Text>
              </View>
            )}
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Delivery fee</Text>
              <Text style={styles.summaryValue}>₦{order.delivery_fee?.toLocaleString() || 0}</Text>
            </View>
            
            {/* ✅ Render discount details here */}
            {renderDiscountDetails()}
            
            <View style={[styles.summaryRow, styles.totalRow]}>
              <Text style={styles.totalLabel}>Customer total</Text>
              <Text style={styles.totalValue}>₦{order.total?.toLocaleString() || 0}</Text>
            </View>
          </View>
        </View>

        {/* FINANCIAL BREAKDOWN - UPDATED SECTION WITH DISCOUNT IMPACT */}
        <View style={styles.section}>
          <TouchableOpacity 
            style={styles.accordionHeader}
            onPress={() => setShowFinancialBreakdown(!showFinancialBreakdown)}
          >
            <Text style={styles.sectionTitle}>Financial breakdown</Text>
            <Feather 
              name={showFinancialBreakdown ? "chevron-up" : "chevron-down"} 
              size={20} 
              color="#f97316" 
            />
          </TouchableOpacity>

          {showFinancialBreakdown && (
            <View style={styles.financialCard}>
              {/* Platform Commission (from order) */}
              <View style={styles.financialRow}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="percent" size={14} color="#f97316" />
                  <Text style={styles.financialLabel}>Platform commission</Text>
                </View>
                <Text style={styles.financialValue}>
                  ₦{order.platform_commission?.toLocaleString() || 0}
                </Text>
              </View>
              <Text style={styles.financialSubtext}>
                ({order.platform_commission_percentage || 10}% of ₦{order.subtotal?.toLocaleString()})
              </Text>

              {/* Discount Impact on Platform */}
              {order.discount > 0 && (
                <View style={styles.financialRow}>
                  <View style={styles.financialLabelContainer}>
                    <Feather name="tag" size={14} color="#f43f5e" />
                    <Text style={styles.financialLabel}>Discount applied</Text>
                  </View>
                  <Text style={[styles.financialValue, styles.deductionText]}>
                    -₦{order.discount.toLocaleString()}
                  </Text>
                </View>
              )}

              {/* Paystack Fee */}
              <View style={styles.financialRow}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="credit-card" size={14} color="#ef4444" />
                  <Text style={styles.financialLabel}>Paystack fee</Text>
                </View>
                <Text style={[styles.financialValue, styles.feeText]}>
                  -₦{order.flutterwave_fee?.toLocaleString() || 0}
                </Text>
              </View>
              <Text style={styles.financialSubtext}>
                (1.4% of transaction)
              </Text>

              {/* Platform Delivery Share (50% of delivery) */}
              <View style={styles.financialRow}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="truck" size={14} color="#f97316" />
                  <Text style={styles.financialLabel}>Platform delivery share</Text>
                </View>
                <Text style={styles.financialValue}>
                  ₦{platformDeliveryShare.toLocaleString()}
                </Text>
              </View>
              <Text style={styles.financialSubtext}>
                (50% of ₦{order.delivery_fee?.toLocaleString()} delivery fee)
              </Text>

              {/* Platform Net Earnings (Commission - Paystack +/- Discount impact) */}
              <View style={styles.financialRow}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="trending-up" size={14} color="#10b981" />
                  <Text style={styles.financialLabel}>Platform Net from Order</Text>
                </View>
                <Text style={[styles.financialValue, { color: '#10b981' }]}>
                  ₦{order.platform_net_earnings?.toLocaleString() || 0}
                </Text>
              </View>

              {/* TOTAL PLATFORM INCOME (Delivery Share + Net Earnings) */}
              <View style={[styles.financialRow, styles.financialTotalRow]}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="briefcase" size={14} color="#f97316" />
                  <Text style={styles.financialTotalLabel}>Total platform income</Text>
                </View>
                <Text style={styles.financialTotalValue}>
                  ₦{(platformDeliveryShare + (order.platform_net_earnings || 0)).toLocaleString()}
                </Text>
              </View>

              <View style={styles.financialDivider} />

              {/* Vendor Payout */}
              <View style={styles.financialRow}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="home" size={14} color="#8b5cf6" />
                  <Text style={styles.financialLabel}>Vendor payout</Text>
                </View>
                <Text style={styles.financialValue}>
                  ₦{order.vendor_payout?.toLocaleString() || (order.subtotal - (order.platform_commission || 0)).toLocaleString()}
                </Text>
              </View>

              {/* Rider Payout (50% of delivery) */}
              <View style={styles.financialRow}>
                <View style={styles.financialLabelContainer}>
                  <Feather name="user" size={14} color="#10b981" />
                  <Text style={styles.financialLabel}>Rider payout</Text>
                </View>
                <Text style={styles.financialValue}>
                  ₦{order.rider_earnings?.toLocaleString() || riderShare.toLocaleString()}
                </Text>
              </View>

              {/* Discount Info (if any) */}
              {order.discount > 0 && (
                <View style={styles.discountImpactInfo}>
                  <Feather name="info" size={12} color="#f59e0b" />
                  <Text style={styles.discountImpactText}>
                    {order.discount_metadata?.applied_by === 'vendor' 
                      ? `This discount (₦${order.discount.toLocaleString()}) was borne by the vendor.`
                      : `This discount (₦${order.discount.toLocaleString()}) was borne by the platform.`}
                  </Text>
                </View>
              )}

              {/* Payment Reference if available */}
              {order.payment_reference && (
                <View style={styles.paymentReference}>
                  <Text style={styles.paymentReferenceLabel}>Payment Reference:</Text>
                  <Text style={styles.paymentReferenceValue}>{order.payment_reference}</Text>
                </View>
              )}

              {/* Gateway Response (if available) */}
              {order.payment_gateway_response && (
                <TouchableOpacity 
                  style={styles.viewResponseButton}
                  onPress={() => {
                    Alert.alert(
                      'Gateway response',
                      JSON.stringify(order.payment_gateway_response, null, 2),
                      [{ text: 'OK' }]
                    );
                  }}
                >
                  <Text style={styles.viewResponseText}>View gateway response</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* Customer Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Customer details</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Feather name="user" size={16} color="#f97316" />
              <Text style={styles.infoText}>{customer?.name || 'N/A'}</Text>
            </View>
            {customer?.phone && (
              <View style={styles.infoRow}>
                <Feather name="phone" size={16} color="#f97316" />
                <Text style={styles.infoText}>{customer.phone}</Text>
                <TouchableOpacity onPress={callCustomer} style={styles.infoAction}>
                  <Feather name="phone-call" size={16} color="#f97316" />
                </TouchableOpacity>
              </View>
            )}
            {customer?.email && (
              <View style={styles.infoRow}>
                <Feather name="mail" size={16} color="#f97316" />
                <Text style={styles.infoText}>{customer.email}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Delivery Address */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Delivery address</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Feather name="map-pin" size={16} color="#f97316" />
              <Text style={styles.infoText}>
                {order.delivery_address?.street}, {order.delivery_address?.area}
              </Text>
            </View>
            {order.delivery_address?.landmark && (
              <Text style={styles.infoSubtext}>Landmark: {order.delivery_address.landmark}</Text>
            )}
            <Text style={styles.infoSubtext}>Phone: {order.delivery_address?.phone}</Text>
          </View>
        </View>

        {/* Vendor Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Vendor details</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Feather name="home" size={16} color="#f97316" />
              <Text style={styles.infoText}>{vendor?.name || 'N/A'}</Text>
              {vendor?.phone && (
                <TouchableOpacity onPress={callVendor} style={styles.infoAction}>
                  <Feather name="phone-call" size={16} color="#f97316" />
                </TouchableOpacity>
              )}
            </View>
            {vendor?.phone && (
              <View style={styles.infoRow}>
                <Feather name="phone" size={16} color="#f97316" />
                <Text style={styles.infoText}>{vendor.phone}</Text>
              </View>
            )}
            <Text style={styles.infoSubtext}>{vendor?.address}</Text>
          </View>
        </View>

        {/* Rider Info - Only show if assigned */}
        {rider && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Rider details</Text>
            <View style={styles.riderCard}>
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
                </View>
                <View style={styles.riderActions}>
                  <TouchableOpacity onPress={callRider} style={styles.riderAction}>
                    <Feather name="phone" size={20} color="#f97316" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={messageRider} style={styles.riderAction}>
                    <Feather name="message-square" size={20} color="#f97316" />
                  </TouchableOpacity>
                </View>
              </View>
              {order.picked_up_at && (
                <Text style={styles.riderMeta}>
                  Picked up at: {new Date(order.picked_up_at).toLocaleString()}
                </Text>
              )}
            </View>
          </View>
        )}

        {/* Payment Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Payment information</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Feather name="credit-card" size={16} color="#f97316" />
              <Text style={styles.infoText}>Method: {order.payment_method}</Text>
            </View>
            <View style={styles.infoRow}>
              <Feather name="check-circle" size={16} color="#f97316" />
              <Text style={styles.infoText}>
                Status: {order.payment_status === 'paid' ? 'Paid' : 'Pending'}
              </Text>
            </View>
          </View>
        </View>

        {/* Order Timeline */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Order timeline</Text>
          <View style={styles.timelineCard}>
            {order.created_at && (
              <View style={styles.timelineItem}>
                <View style={[styles.timelineDot, { backgroundColor: '#ea580c' }]} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineTitle}>Order placed</Text>
                  <Text style={styles.timelineTime}>{new Date(order.created_at).toLocaleString()}</Text>
                </View>
              </View>
            )}
            {order.accepted_at && (
              <View style={styles.timelineItem}>
                <View style={[styles.timelineDot, { backgroundColor: '#3b82f6' }]} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineTitle}>Order accepted</Text>
                  <Text style={styles.timelineTime}>{new Date(order.accepted_at).toLocaleString()}</Text>
                </View>
              </View>
            )}
            {order.prepared_at && (
              <View style={styles.timelineItem}>
                <View style={[styles.timelineDot, { backgroundColor: '#ea580c' }]} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineTitle}>Prepared</Text>
                  <Text style={styles.timelineTime}>{new Date(order.prepared_at).toLocaleString()}</Text>
                </View>
              </View>
            )}
            {order.picked_up_at && (
              <View style={styles.timelineItem}>
                <View style={[styles.timelineDot, { backgroundColor: '#8b5cf6' }]} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineTitle}>Picked up by rider</Text>
                  <Text style={styles.timelineTime}>{new Date(order.picked_up_at).toLocaleString()}</Text>
                </View>
              </View>
            )}
            {order.delivered_at && (
              <View style={styles.timelineItem}>
                <View style={[styles.timelineDot, { backgroundColor: '#10b981' }]} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineTitle}>Delivered</Text>
                  <Text style={styles.timelineTime}>{new Date(order.delivered_at).toLocaleString()}</Text>
                </View>
              </View>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: TC.bg,
    paddingBottom:60,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: TC.bg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    backgroundColor: TC.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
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
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
  },
  statusBanner: {
    margin: 16,
    padding: 16,
    borderRadius: 12,
  },
  statusBannerContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  statusBannerLabel: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.8)',
  },
  statusBannerBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 4,
  },
  statusBannerText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  statusBannerDate: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.6)',
  },
  section: {
    padding: 16,
    paddingTop: 0,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 12,
  },
  accordionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  itemCard: {
    flexDirection: 'row',
    backgroundColor: TC.surface,
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    gap: 12,
  },
  itemImageContainer: {
    width: 48,
    height: 48,
    borderRadius: 6,
    overflow: 'hidden',
  },
  itemImage: {
    width: '100%',
    height: '100%',
  },
  itemImagePlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemDetails: {
    flex: 1,
  },
  itemName: {
    fontSize: 13,
    fontWeight: '500',
    color: TC.text,
    marginBottom: 4,
  },
  itemPrice: {
    fontSize: 11,
    color: TC.muted,
  },
  itemTotal: {
    fontSize: 13,
    fontWeight: '600',
    color: '#f97316',
  },
  summaryContainer: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  summaryLabel: {
    fontSize: 12,
    color: TC.muted,
  },
  summaryValue: {
    fontSize: 12,
    color: TC.text,
  },
  totalRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: TC.text,
  },
  totalValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#f97316',
  },
  // Discount Section Styles
  discountSection: {
    marginTop: 8,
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
    alignSelf: 'flex-start',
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
  // Financial styles
  financialCard: {
    backgroundColor: TC.surface,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(249,115,22,0.2)',
  },
  financialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  financialLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  financialLabel: {
    fontSize: 13,
    color: TC.text,
  },
  financialValue: {
    fontSize: 13,
    fontWeight: '500',
    color: TC.text,
  },
  financialSubtext: {
    fontSize: 11,
    color: TC.muted,
    marginBottom: 12,
    marginLeft: 22,
  },
  feeText: {
    color: '#ef4444',
  },
  deductionText: {
    color: '#f43f5e',
  },
  financialTotalRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  financialTotalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#f97316',
  },
  financialTotalValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#f97316',
  },
  financialDivider: {
    height: 1,
    backgroundColor: TC.hairline,
    marginVertical: 12,
  },
  discountImpactInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    padding: 8,
    backgroundColor: 'rgba(245,158,11,0.1)',
    borderRadius: 6,
  },
  discountImpactText: {
    flex: 1,
    fontSize: 11,
    color: '#f59e0b',
  },
  paymentReference: {
    marginTop: 12,
    padding: 8,
    backgroundColor: 'rgba(249,115,22,0.1)',
    borderRadius: 6,
  },
  paymentReferenceLabel: {
    fontSize: 11,
    color: TC.muted,
    marginBottom: 2,
  },
  paymentReferenceValue: {
    fontSize: 12,
    color: '#f97316',
  },
  viewResponseButton: {
    marginTop: 12,
    padding: 8,
    backgroundColor: TC.raised,
    borderRadius: 6,
    alignItems: 'center',
  },
  viewResponseText: {
    color: '#f97316',
    fontSize: 12,
  },
  infoCard: {
    backgroundColor: TC.surface,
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
    flex: 1,
    fontSize: 13,
    color: TC.text,
  },
  infoSubtext: {
    fontSize: 12,
    color: TC.muted,
    marginLeft: 28,
    marginBottom: 4,
  },
  infoAction: {
    padding: 4,
  },
  riderCard: {
    backgroundColor: TC.surface,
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
  riderActions: {
    flexDirection: 'row',
    gap: 12,
  },
  riderAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(249,115,22,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  riderMeta: {
    fontSize: 11,
    color: TC.muted,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  timelineCard: {
    backgroundColor: TC.surface,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TC.hairline,
  },
  timelineItem: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 4,
    marginRight: 12,
  },
  timelineContent: {
    flex: 1,
  },
  timelineTitle: {
    fontSize: 13,
    fontWeight: '500',
    color: TC.text,
    marginBottom: 2,
  },
  timelineTime: {
    fontSize: 11,
    color: TC.muted,
  },
});