// app/components/vendor/OrderDetailsModal.tsx
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { addOrderToCalendar } from '../../utils/calendar';
import { Linking } from 'react-native';
import { supabase } from '../../lib/supabase';
import { humanize } from '../../utils/text';
import { TC } from '../../theme/palette';
import { PackHeader } from '../PackHeader';

interface OrderDetailsModalProps {
  visible: boolean;
  order: any;
  onClose: () => void;
  onAccept?: (orderId: string) => void;
  onReject?: (orderId: string) => void;
  onPrepare?: (orderId: string) => void;
  onReady?: (orderId: string) => void;
}

const statusColors: Record<string, string> = {
  pending: '#f59e0b',
  confirmed: '#3b82f6',
  preparing: '#f97316',
  ready: '#10b981',
  picked_up: '#8b5cf6',
  in_transit: '#f97316',
  delivered: '#10b981',
  cancelled: '#ef4444',
};

const statusLabels: Record<string, string> = {
  pending: 'New Order',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready for Pickup',
  picked_up: 'Picked Up',
  in_transit: 'On the Way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export function OrderDetailsModal({
  visible,
  order,
  onClose,
  onAccept,
  onReject,
  onPrepare,
  onReady,
}: OrderDetailsModalProps) {
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const [discountDetails, setDiscountDetails] = useState<any>(null);
  const [loadingDiscount, setLoadingDiscount] = useState(false);

  
 // Fetch discount details when order has discount
  // useEffect(() => {
  //   if (visible && order?.discount > 0) {
  //     fetchDiscountDetails();
  //   }
  // }, [visible, order?.id]);
  
 

  // const fetchDiscountDetails = async () => {
  //   setLoadingDiscount(true);
  //   try {
  //     // Check if discount came from promo code
  //     const { data: promoUsage, error: promoError } = await supabase
  //       .from('promo_code_usage')
  //       .select(`
  //         *,
  //         promo_code:promo_code_id (*)
  //       `)
  //       .eq('order_id', order.id)
  //       .maybeSingle();

  //     if (promoError) throw promoError;

  //     if (promoUsage?.promo_code) {
  //       const promo = promoUsage.promo_code;
  //       setDiscountDetails({
  //         type: 'promo_code',
  //         code: promo.code,
  //         discount_type: promo.discount_type,
  //         discount_value: promo.discount_value,
  //         description: promo.description,
  //         applies_to: promo.applies_to,
  //       });
  //     } else {
  //       // Check if it's a platform promotion
  //       const { data: promotion, error: promError } = await supabase
  //         .from('promotions')
  //         .select('*')
  //         .eq('id', order.promotion_id)
  //         .maybeSingle();

  //       if (!promError && promotion) {
  //         setDiscountDetails({
  //           type: 'promotion',
  //           title: promotion.title,
  //           description: promotion.description,
  //           discount_type: promotion.discount_type,
  //           discount_value: promotion.discount_value,
  //         });
  //       } else {
  //         // Default discount info from order
  //         setDiscountDetails({
  //           type: 'general',
  //           amount: order.discount,
  //         });
  //       }
  //     }
  //   } catch (error) {
  //     console.error('Error fetching discount details:', error);
  //     setDiscountDetails({
  //       type: 'general',
  //       amount: order.discount,
  //     });
  //   } finally {
  //     setLoadingDiscount(false);
  //   }
  // };

if (!order) return null;
 const isScheduled = order.is_scheduled === true;
  const scheduledDateTime = order.scheduled_datetime ? new Date(order.scheduled_datetime) : null;
 
  const handleAction = (action: string) => {
    switch (action) {
      case 'accept':
        onAccept?.(order.id);
        break;
        
      case 'reject':
        if (order.is_scheduled) {
          Alert.alert(
            'Cancel scheduled order',
            'This is a scheduled order. Are you sure you want to cancel it?',
            [
              { text: 'No', style: 'cancel' },
              { text: 'Yes, Cancel', onPress: () => onReject?.(order.id), style: 'destructive' }
            ]
          );
        } else if (order.payment_method === 'card' && order.payment_status === 'paid') {
          Alert.alert(
            'Refund warning',
            'This order was already paid. A refund will be processed to the customer. Continue?',
            [
              { text: 'Cancel', style: 'cancel' },
              { 
                text: 'Yes, Reject & Refund', 
                onPress: () => onReject?.(order.id),
                style: 'destructive'
              }
            ]
          );
        } else {
          onReject?.(order.id);
        }
        break;
        
      case 'prepare':
        onPrepare?.(order.id);
        break;
        
      case 'ready':
        onReady?.(order.id);
        break;
    }
  };

  const handleAddToCalendar = async () => {
    await addOrderToCalendar(order);
  };

  // Render discount details section
// Replace your entire renderDiscountDetails function with this:

const renderDiscountDetails = () => {
  if (!order.discount || order.discount === 0) return null;

  // ✅ READ DIRECTLY FROM ORDER FIELDS (not fetching from other tables)
  const discountCode = order.discount_code;
  const discountType = order.discount_type;
  const discountPercentage = order.discount_percentage;
  const discountMeta = order.discount_metadata || {};
  
  // Check if it's a first order discount
  const isFirstOrder = discountCode === 'FIRST_ORDER' || discountMeta?.type === 'first_order';
  
  // Check if it's a promo code discount
  const isPromoCode = discountCode && discountCode !== 'FIRST_ORDER' && discountCode !== 'UNKNOWN_DISCOUNT';
  
  // Check if it's unknown
  const isUnknown = discountCode === 'UNKNOWN_DISCOUNT' || !discountCode;

  // First Order Discount
  if (isFirstOrder) {
    return (
      <View style={styles.discountSection}>
        <View style={styles.discountHeader}>
          <Feather name="star" size={16} color="#f59e0b" />
          <Text style={[styles.discountTitle, { color: '#f59e0b' }]}>First order discount</Text>
        </View>
        <View style={styles.promoCodeCard}>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Code:</Text>
            <Text style={styles.promoCodeValue}>{discountCode || 'FIRST_ORDER'}</Text>
          </View>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Discount:</Text>
            <Text style={styles.promoCodeDiscount}>
              {discountPercentage ? `${discountPercentage}% OFF` : `₦${order.discount.toLocaleString()} OFF`}
            </Text>
          </View>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Description:</Text>
            <Text style={styles.promoCodeDesc}>
              {discountMeta?.description || 'First order discount - 10% off'}
            </Text>
          </View>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Type:</Text>
            <Text style={[styles.promoCodeType, styles.platformType]}>
              Platform promotion
            </Text>
          </View>
        </View>
        <View style={styles.savingsRow}>
          <Text style={styles.savingsLabel}>Total Savings:</Text>
          <Text style={styles.savingsValue}>-₦{order.discount.toLocaleString()}</Text>
        </View>
      </View>
    );
  }

  // Promo Code Discount
  if (isPromoCode) {
    const isVendorPromo = discountMeta?.applied_by === 'vendor' || discountMeta?.vendor_id;
    const vendorName = discountMeta?.vendor_name;
    const promoCodeValue = discountMeta?.code || discountCode;
    const promoDiscountValue = discountMeta?.discount_value || discountPercentage;
    const promoDiscountType = discountMeta?.discount_type || discountType;
    
    return (
      <View style={styles.discountSection}>
        <View style={styles.discountHeader}>
          <Feather name="tag" size={16} color="#f43f5e" />
          <Text style={styles.discountTitle}>Promo code applied</Text>
        </View>
        <View style={styles.promoCodeCard}>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Code:</Text>
            <Text style={styles.promoCodeValue}>{promoCodeValue}</Text>
          </View>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Discount:</Text>
            <Text style={styles.promoCodeDiscount}>
              {promoDiscountType === 'percentage' 
                ? `${promoDiscountValue || discountPercentage}% OFF`
                : `₦${(discountMeta?.discount_value || order.discount).toLocaleString()} OFF`}
            </Text>
          </View>
          <View style={styles.promoCodeRow}>
            <Text style={styles.promoCodeLabel}>Type:</Text>
            <Text style={[
              styles.promoCodeType,
              isVendorPromo ? styles.vendorType : styles.platformType
            ]}>
              {isVendorPromo ? 'Store Promo Code' : 'Platform Promo Code'}
            </Text>
          </View>
          {discountMeta?.description && (
            <View style={styles.promoCodeRow}>
              <Text style={styles.promoCodeLabel}>Description:</Text>
              <Text style={styles.promoCodeDesc}>{discountMeta.description}</Text>
            </View>
          )}
        </View>
        <View style={styles.savingsRow}>
          <Text style={styles.savingsLabel}>Total Savings:</Text>
          <Text style={styles.savingsValue}>-₦{order.discount.toLocaleString()}</Text>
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
      <View style={styles.generalDiscountCard}>
        <Text style={styles.generalDiscountAmount}>
          -₦{order.discount.toLocaleString()}
        </Text>
        <Text style={styles.generalDiscountNote}>
          {discountPercentage ? `${discountPercentage}% off` : 'Special offer applied'}
        </Text>
      </View>
      <View style={styles.savingsRow}>
        <Text style={styles.savingsLabel}>Total Savings:</Text>
        <Text style={styles.savingsValue}>-₦{order.discount.toLocaleString()}</Text>
      </View>
    </View>
  );
};

  const getActionButtons = () => {
    if (isScheduled && order.status === 'pending') {
      return (
        <View style={styles.actionButtonsContainer}>
          <View style={[styles.scheduledInfo, styles.warningInfo]}>
            <Feather name="calendar" size={16} color="#8b5cf6" />
            <Text style={styles.scheduledText}>
              This order is scheduled for {scheduledDateTime?.toLocaleString()}
            </Text>
          </View>
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => handleAction('reject')}
              style={[styles.actionButton, styles.rejectButton]}
            >
              <Feather name="x-circle" size={18} color="#fff" />
              <Text style={styles.actionButtonText}>Decline</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleAction('accept')}
              style={[styles.actionButton, styles.acceptButton]}
            >
              <Feather name="check-circle" size={18} color="#fff" />
              <Text style={styles.actionButtonText}>Accept order</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    switch (order.status) {
      case 'pending':
        return (
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => handleAction('reject')}
              style={[styles.actionButton, styles.rejectButton]}
            >
              <Feather name="x-circle" size={18} color="#fff" />
              <Text style={styles.actionButtonText}>Decline</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleAction('accept')}
              style={[styles.actionButton, styles.acceptButton]}
            >
              <Feather name="check-circle" size={18} color="#fff" />
              <Text style={styles.actionButtonText}>Accept order</Text>
            </TouchableOpacity>
          </View>
        );

      case 'confirmed':
        return (
          <TouchableOpacity
            onPress={() => handleAction('prepare')}
            style={[styles.actionButton, styles.prepareButton]}
          >
            <Feather name="coffee" size={18} color="#fff" />
            <Text style={styles.actionButtonText}>Start preparing</Text>
          </TouchableOpacity>
        );

      case 'preparing':
        return (
          <TouchableOpacity
            onPress={() => handleAction('ready')}
            style={[styles.actionButton, styles.readyButton]}
          >
            <Feather name="check-circle" size={18} color="#fff" />
            <Text style={styles.actionButtonText}>Mark as Ready</Text>
          </TouchableOpacity>
        );

      default:
        return null;
    }
  };

  // Render promotion details if order contains promotion items
  const renderPromotionDetails = () => {
    if (!order?.items) return null;
    
    const hasPromotion = order.items.some((item: any) => item.is_promotion || item.promotion_id);
    
    if (!hasPromotion) return null;
    
    return (
      <View style={styles.promotionSection}>
        <View style={styles.promotionHeader}>
          <Feather name="gift" size={16} color="#f97316" />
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
                  <Text style={styles.promotionItemName}>{item.name || item.product?.name}</Text>
                  {item.is_free_item && (
                    <View style={styles.freeBadge}>
                      <Text style={styles.freeBadgeText}>Free</Text>
                    </View>
                  )}
                  {item.is_combo_main && !item.is_free_item && (
                    <View style={styles.comboBadge}>
                      <Text style={styles.comboBadgeText}>Combo main</Text>
                    </View>
                  )}
                </View>
                
                {item.combo_details && (
                  <Text style={styles.comboDetailText}>
                    Buy {item.combo_details.buy_quantity} get {item.combo_details.get_quantity} {item.combo_details.free_product_name} FREE
                  </Text>
                )}
                
                {item.is_combo_main && !item.combo_details && (
                  <Text style={styles.comboMainText}>
                    Main item in combo promotion
                  </Text>
                )}
                
                {item.is_free_item && (
                  <Text style={styles.comboFreeText}>
                    Free gift with combo purchase
                  </Text>
                )}
                
                {item.promotion_price && !item.is_free_item && (
                  <Text style={styles.promotionPriceText}>
                    Promotion price: ₦{item.promotion_price.toLocaleString()}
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

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View style={styles.headerLeft}>
              <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                <Feather name="x" size={20} color={TC.text} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>Order details</Text>
            </View>
            <View style={[styles.statusBadge, { backgroundColor: `${statusColors[order.status]}20` }]}>
              <Text style={[styles.statusText, { color: statusColors[order.status] }]}>
                {statusLabels[order.status] || humanize(order.status)}
              </Text>
            </View>
          </View>

          <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
            {/* Order Info */}
            <View style={styles.section}>
              <View style={styles.orderInfoRow}>
                <Text style={styles.orderNumber}>{order.order_number}</Text>
                <Text style={styles.orderTime}>
                  {new Date(order.created_at).toLocaleString()}
                </Text>
              </View>
            </View>

            {/* Scheduled Order Details */}
            {order?.is_scheduled && order?.scheduled_datetime && (
              <View style={[styles.section, styles.scheduledSection]}>
                <Text style={styles.sectionTitle}>
                  <Feather name="calendar" size={14} color="#8b5cf6" /> Scheduled order
                </Text>
                <View style={styles.scheduledDetail}>
                  <View style={styles.infoRow}>
                    <Feather name="calendar" size={14} color="#f97316" />
                    <Text style={styles.scheduledDetailText}>
                      Date: {new Date(order.scheduled_datetime).toLocaleDateString()}
                    </Text>
                  </View>
                  
                  <View style={styles.infoRow}>
                    <Feather name="clock" size={14} color="#f97316" />
                    <Text style={styles.scheduledDetailText}>
                      Time: {new Date(order.scheduled_datetime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  
                  {order.event_type && order.event_type !== 'other' && (
                    <View style={styles.infoRow}>
                      <Feather name="tag" size={14} color="#f97316" />
                      <Text style={styles.scheduledDetailText}>
                        Event: {order.event_type.charAt(0).toUpperCase() + order.event_type.slice(1)}
                      </Text>
                    </View>
                  )}
                  
                  {order.special_request_category && (
                    <View style={styles.infoRow}>
                      <Feather name="alert-circle" size={14} color="#f97316" />
                      <Text style={styles.scheduledDetailText}>
                        Category: {order.special_request_category}
                      </Text>
                    </View>
                  )}
                  
                  {order.special_request_text && (
                    <View style={styles.instructionsBox}>
                      <Text style={styles.instructionsLabel}>Special Request:</Text>
                      <Text style={styles.instructionsText}>{order.special_request_text}</Text>
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* Customer Info */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Customer details</Text>
              <View style={styles.customerInfo}>
                <View style={styles.infoRow}>
                  <Feather name="user" size={14} color={TC.muted} />
                  <Text style={styles.infoText}>{order.customer_name}</Text>
                </View>
                {order.customer_phone && (
                  <View style={styles.infoRow}>
                    <Feather name="phone" size={14} color={TC.muted} />
                    <Text style={styles.infoText}>{order.customer_phone}</Text>
                  </View>
                )}
              </View>
            </View>

            {/* Delivery Address */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Delivery location</Text>
              
              <View style={styles.addressCard}>
                <View style={styles.addressDetails}>
                  <Feather name="map-pin" size={18} color="#f97316" style={styles.addressIcon} />
                  <View style={styles.addressTextContainer}>
                    <Text style={styles.addressStreet}>{order.delivery_address?.street}</Text>
                    <Text style={styles.addressArea}>{order.delivery_address?.area}</Text>
                    {order.delivery_address?.landmark && (
                      <Text style={styles.addressLandmark}>
                        Landmark: {order.delivery_address.landmark}
                      </Text>
                    )}
                    {order.delivery_address?.phone && (
                      <Text style={styles.addressPhone}>Phone: {order.delivery_address.phone}</Text>
                    )}
                  </View>
                </View>
              </View>

              {order.delivery_address?.latitude && order.delivery_address?.longitude && (
                <TouchableOpacity
                  style={styles.directionsButton}
                  onPress={() => {
                    const url = `https://www.google.com/maps/dir/?api=1&destination=${order.delivery_address.latitude},${order.delivery_address.longitude}`;
                    Linking.openURL(url);
                  }}
                >
                  <Feather name="navigation" size={16} color="#f97316" />
                  <Text style={styles.directionsButtonText}>Get directions</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Order Items */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Order items</Text>
              {order.items?.map((item: any, idx: number) => (
                <React.Fragment key={idx}>
                <PackHeader order={order} items={order.items || []} index={idx} />
                <View key={idx} style={styles.itemCard}>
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
                    <Text style={styles.itemName}>{item.name || item.product?.name}</Text>
                    <Text style={styles.itemPrice}>
                      {item.quantity} x ₦{(item.price || item.product?.price).toLocaleString()}
                    </Text>
                  </View>
                  <Text style={styles.itemTotal}>
                    ₦{(item.quantity * (item.price || item.product?.price)).toLocaleString()}
                  </Text>
                </View>
                </React.Fragment>
              ))}
              {renderPromotionDetails()}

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
                  <Text style={styles.summaryValue}>₦{(order.delivery_fee || 0).toLocaleString()}</Text>
                </View>
                {(order.service_fee || 0) > 0 && (
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Service fee</Text>
                    <Text style={styles.summaryValue}>₦{(order.service_fee || 0).toLocaleString()}</Text>
                  </View>
                )}

  
                
                {/* Render the discount details section */}
                {renderDiscountDetails()}
                
                <View style={[styles.summaryRow, styles.totalRow]}>
                  <Text style={styles.totalLabel}>Total</Text>
                  <Text style={styles.totalValue}>₦{(order.total || 0).toLocaleString()}</Text>
                </View>
              </View>
            </View>

            {/* Payment Info */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Payment method</Text>
              <View style={styles.paymentInfo}>
                <Text style={styles.paymentMethod}>{order.payment_method}</Text>
                {order.payment_status && (
                  <View style={[
                    styles.paymentStatus,
                    order.payment_status === 'paid' ? styles.paidStatus : styles.pendingStatus
                  ]}>
                    <Text style={styles.paymentStatusText}>
                      {order.payment_status === 'paid' ? 'Paid' : 'Pending'}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            {/* Notes */}
            {(order.notes || order.special_request_text) && !isScheduled && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Order notes</Text>
                <Text style={styles.notesText}>{order.notes || order.special_request_text}</Text>
              </View>
            )}
          </ScrollView>

          {/* Action Buttons */}
          <View style={styles.modalFooter}>
            {getActionButtons()}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: TC.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: TC.hairline,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  closeButton: {
    padding: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: TC.text,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '500',
  },
  modalBody: {
    flex: 1,
    padding: 16,
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: TC.text,
    marginBottom: 12,
  },
  orderInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderNumber: {
    fontSize: 16,
    fontWeight: '600',
    color: TC.text,
  },
  orderTime: {
    fontSize: 12,
    color: TC.muted,
  },
  scheduledSection: {
    backgroundColor: 'rgba(139,92,246,0.1)',
    padding: 12,
    borderRadius: 8,
  },
  scheduledDetail: {
    gap: 6,
  },
  scheduledDetailText: {
    fontSize: 13,
    color: TC.text,
  },
  instructionsBox: {
    marginTop: 8,
    padding: 8,
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: 6,
  },
  instructionsLabel: {
    fontSize: 12,
    color: '#8b5cf6',
    marginBottom: 4,
  },
  instructionsText: {
    fontSize: 12,
    color: TC.muted,
  },
  customerInfo: {
    gap: 8,
  },
  addressCard: {
    backgroundColor: TC.raised,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  addressDetails: {
    flexDirection: 'row',
    gap: 12,
  },
  addressIcon: {
    marginTop: 2,
  },
  addressTextContainer: {
    flex: 1,
  },
  addressStreet: {
    fontSize: 14,
    color: TC.text,
    marginBottom: 4,
  },
  addressArea: {
    fontSize: 13,
    color: TC.muted,
    marginBottom: 4,
  },
  addressLandmark: {
    fontSize: 12,
    color: '#f97316',
    marginBottom: 4,
  },
  addressPhone: {
    fontSize: 12,
    color: TC.muted,
  },
  directionsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(249,115,22,0.1)',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 4,
  },
  directionsButtonText: {
    color: '#f97316',
    fontSize: 14,
    fontWeight: '500',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    fontSize: 13,
    color: TC.muted,
  },
  itemCard: {
    flexDirection: 'row',
    backgroundColor: TC.raised,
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
  promoCodeCard: {
    backgroundColor: TC.raised,
    borderRadius: 8,
    padding: 10,
    gap: 6,
  },
  promoCodeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  promoCodeLabel: {
    width: 80,
    fontSize: 11,
    color: TC.muted,
  },
  promoCodeValue: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#f97316',
    fontFamily: 'monospace',
  },
  promoCodeDiscount: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#10b981',
  },
  promoCodeDesc: {
    flex: 1,
    fontSize: 11,
    color: TC.muted,
  },
  promoCodeType: {
    flex: 1,
    fontSize: 11,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  platformType: {
    backgroundColor: 'rgba(139,92,246,0.1)',
    color: '#8b5cf6',
  },
  vendorType: {
    backgroundColor: 'rgba(249,115,22,0.1)',
    color: '#f97316',
  },
  promotionCard: {
    backgroundColor: TC.raised,
    borderRadius: 8,
    padding: 10,
    gap: 6,
  },
  promotionName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
  promotionDesc: {
    fontSize: 11,
    color: TC.muted,
  },
  promotionDiscount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  promotionDiscountText: {
    fontSize: 12,
    color: '#f97316',
    fontWeight: '500',
  },
  generalDiscountCard: {
    alignItems: 'center',
    padding: 8,
  },
  generalDiscountAmount: {
    fontSize: 18,
    fontWeight: '600',
    color: '#f43f5e',
  },
  generalDiscountNote: {
    fontSize: 11,
    color: TC.muted,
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
  savingsValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#f43f5e',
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
  paymentInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  paymentMethod: {
    fontSize: 13,
    color: TC.text,
    textTransform: 'capitalize',
  },
  paymentStatus: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  paidStatus: {
    backgroundColor: 'rgba(16,185,129,0.1)',
  },
  pendingStatus: {
    backgroundColor: 'rgba(245,158,11,0.1)',
  },
  paymentStatusText: {
    fontSize: 10,
    color: '#10b981',
  },
  notesText: {
    fontSize: 13,
    color: TC.muted,
    lineHeight: 18,
  },
  modalFooter: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: TC.hairline,
  },
  actionButtonsContainer: {
    gap: 12,
  },
  actionRow: {
    flexDirection: 'row',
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
  acceptButton: {
    backgroundColor: '#10b981',
  },
  rejectButton: {
    backgroundColor: '#ef4444',
  },
  prepareButton: {
    backgroundColor: '#ea580c',
  },
  readyButton: {
    backgroundColor: '#10b981',
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  scheduledInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    backgroundColor: 'rgba(139,92,246,0.1)',
    borderRadius: 8,
  },
  warningInfo: {
    backgroundColor: 'rgba(139,92,246,0.1)',
  },
  scheduledText: {
    flex: 1,
    fontSize: 13,
    color: '#8b5cf6',
  },
  promotionSection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(249,115,22,0.3)',
  },
  promotionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  promotionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#f97316',
  },
  promotionItem: {
    backgroundColor: 'rgba(249,115,22,0.08)',
    padding: 10,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(249,115,22,0.2)',
  },
  promotionItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  promotionItemName: {
    fontSize: 13,
    fontWeight: '500',
    color: '#fff',
    flex: 1,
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
  comboBadge: {
    backgroundColor: 'rgba(249,115,22,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  comboBadgeText: {
    fontSize: 10,
    color: '#f97316',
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
  promotionPriceText: {
    fontSize: 10,
    color: '#f97316',
    marginTop: 2,
    fontWeight: '500',
  },
});