// app/screens/customer/OrderTrackingScreen.tsx

import React, { useState, useEffect } from "react";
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
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useNavigation, useRoute } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { WebView } from "react-native-webview";
import { processRefund } from '../../utils/refund';
import { useOrders } from "../../hooks/customer/useOrders";
import { supabase } from "../../lib/supabase";
import { RootStackParamList } from "../../navigation/types";
import { useTracking } from "../../contexts/TrackingContext";
import type { Order, OrderStatus } from "../../types";
import { useOrderTimer } from "../../hooks/useOrderTimer";
import GoogleTrackingMap from '../../components/GoogleTrackingMap';


import Toast from "react-native-toast-message";
import { TC } from '../../theme/palette';
import { PackHeader } from '../../components/PackHeader';

const { width } = Dimensions.get("window");

type OrderTrackingScreenNavigationProp =
  NativeStackNavigationProp<RootStackParamList>;

const trackingSteps: {
  status: OrderStatus;
  icon: keyof typeof Feather.glyphMap;
  label: string;
}[] = [
  { status: "confirmed", label: "Order Confirmed", icon: "check-circle" },
  { status: "preparing", label: "Preparing Food", icon: "coffee" },
  { status: "ready", label: "Ready for Pickup", icon: "package" },
  { status: "picked_up", label: "Rider Picked Up", icon: "truck" },
  { status: "in_transit", label: "On the Way", icon: "truck" },
  { status: "delivered", label: "Delivered", icon: "home" },
];

export function OrderTrackingScreen() {
  const navigation = useNavigation<OrderTrackingScreenNavigationProp>();
  const route = useRoute();

  const { orderId } = route.params as { orderId: string };

  const { getOrderById } = useOrders();
  const { riderLocation, startTracking, stopTracking } = useTracking();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  const showToast = (message: string) => {
    Toast.show({
      type: "success",
      text1: message,
      position: "bottom",
      visibilityTime: 2000,
    });
  };

  useEffect(() => {
    loadOrder();
    startTracking(orderId);

    return () => stopTracking();
  }, [orderId]);

const loadOrder = async () => {
  setLoading(true);
  let data = await getOrderById(orderId);

  // A card order can stay unpaid if verification failed right after checkout (e.g. a
  // network drop). Retry once; the server re-checks the transaction with Paystack.
  if (data && data.payment_method === 'card' && data.payment_status === 'pending' && data.payment_reference) {
    const { data: verified } = await supabase.functions.invoke('verify-payment', {
      body: { kind: 'order', id: data.id, reference: data.payment_reference },
    });
    if (verified?.status) {
      data = (await getOrderById(orderId)) || data;
    }
  }

  if (data) {
    setOrder({
      ...data,
      delivery_verification_code: (data as any).delivery_verification_code || null,
      delivery_verification_status: (data as any).delivery_verification_status || 'pending',
      verification_expires_at: (data as any).verification_expires_at || null,
    } as Order);
  } else {
    setOrder(null);
  }
  setLoading(false);
};



// Restore product stock when order is cancelled
const restoreProductStock = async (orderItems: any[]) => {
  try {
    for (const item of orderItems) {
      const { data: product, error: fetchError } = await supabase
        .from('products')
        .select('track_stock, stock_quantity')
        .eq('id', item.product_id)
        .single();

      if (fetchError) {
        console.error('Error fetching product stock:', fetchError);
        continue;
      }

      if (product?.track_stock) {
        const newStock = (product.stock_quantity || 0) + item.quantity;
        
        const { error: updateError } = await supabase
          .from('products')
          .update({ 
            stock_quantity: newStock,
            quantity_available: newStock
          })
          .eq('id', item.product_id);

        if (updateError) {
          console.error('Error restoring stock:', updateError);
        } else {
          console.log(`✅ Stock restored for product: +${item.quantity}, new stock: ${newStock}`);
        }
      }
    }
  } catch (error) {
    console.error('Error in restoreProductStock:', error);
  }
};




const handleCancelOrder = async () => {
  if (!order) return;

  if (order.status !== 'pending' && order.status !== 'confirmed') {
    showToast('Order cannot be cancelled at this stage');
    return;
  }

  Alert.alert(
    "Cancel Order",
    `Are you sure you want to cancel this order?${order.payment_method === 'card' && order.payment_status === 'paid' ? '\n\nA refund will be processed to your card. This may take 3-7 business days.' : ''}`,
    [
      { text: "No", style: "cancel" },
      {
        text: "Yes, Cancel",
        style: "destructive",
        onPress: async () => {
          setCancelling(true);
          
          try {
            const isPaidCard = order.payment_method === 'card' && order.payment_status === 'paid';

            if (isPaidCard) {
              // The refund function cancels the order and refunds the card in one step.
              const refundResult = await processRefund(order.id, 'Cancelled by customer');
              if (!refundResult.success) {
                showToast(refundResult.error || 'Could not cancel order. Please contact support.');
                return;
              }
            } else {
              const { error: cancelError } = await supabase
                .from("orders")
                .update({
                  status: "cancelled",
                  updated_at: new Date().toISOString(),
                  cancelled_by: 'customer',
                  cancelled_at: new Date().toISOString(),
                  rejection_reason: "Cancelled by customer"
                })
                .eq("id", order.id);

              if (cancelError) throw cancelError;
            }

            // Restore product stock
            const parsedItems = Array.isArray(order.items)
              ? order.items
              : typeof order.items === 'string'
                ? JSON.parse(order.items)
                : [];
            
            await restoreProductStock(parsedItems);
            console.log('✅ Stock restored for cancelled order');

            showToast(isPaidCard ? "Order cancelled. Refund initiated." : "Order cancelled successfully");
            await loadOrder(); // Refresh to show updated status
            
          } catch (error) {
            console.error('Cancel error:', error);
            showToast("Failed to cancel order");
          } finally {
            setCancelling(false);
          }
        },
      },
    ]
  );
};
  
  const handleCallRider = () => {
    if (order?.rider?.phone) {
      Linking.openURL(`tel:${order.rider.phone}`);
    } else {
      showToast("Rider phone number not available");
    }
  };

  const handleWhatsAppRider = () => {
    if (order?.rider?.phone) {
      const formatted = order.rider.phone.replace(/\+/g, "").replace(/\s/g, "");

      Linking.openURL(`https://wa.me/${formatted}`);
    } else {
      showToast("Rider WhatsApp number not available");
    }
  };

 
// Move this hook to the top with fallback values
const { timeRemaining, isExpired, formattedTime } = useOrderTimer(
  order?.created_at || new Date().toISOString(),  // Fallback if order is null
  order?.status || 'pending',                      // Fallback if order is null
  orderId                                          // orderId is always available
);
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

        <TouchableOpacity
          onPress={() => navigation.navigate('CustomerTabs', { screen: 'Orders' })}
          style={styles.errorButton}
        >
          <Text style={styles.errorButtonText}>Back to orders</Text>
        </TouchableOpacity>
      </View>
    );
  }
  const vendorLat = order.vendor?.latitude || 6.5244;
  const vendorLng = order.vendor?.longitude || 3.3792;

  const deliveryLat = order.delivery_address?.latitude;
  const deliveryLng = order.delivery_address?.longitude;

  const riderLat = riderLocation?.latitude;
  const riderLng = riderLocation?.longitude;



  const currentStepIndex = trackingSteps.findIndex(
    (s) => s.status === order.status,
  );

  const progress =
    currentStepIndex >= 0
      ? ((currentStepIndex + 1) / trackingSteps.length) * 100
      : 0;



  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <Feather name="arrow-left" size={24} color={TC.text} />
        </TouchableOpacity>

        <View>
          <Text style={styles.headerTitle}>Track order</Text>

          <Text style={styles.headerSubtitle}>
            {order.order_number || order.id.slice(0, 8)}
          </Text>
        </View>

        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
      <View style={styles.mapContainer}>
  <GoogleTrackingMap
    vendorLat={vendorLat}
    vendorLng={vendorLng}
    deliveryLat={deliveryLat}
    deliveryLng={deliveryLng}
    riderLat={riderLat}
    riderLng={riderLng}
    orderStatus={order.status}
  />
</View>


{/* Delivery Verification Code - Show when rider is on the way */}
{order.status === 'in_transit' && order.delivery_verification_code && (
  <View style={styles.verificationCard}>
    <View style={styles.verificationHeader}>
      <Feather name="shield" size={20} color="#f97316" />
      <Text style={styles.verificationTitle}>Delivery code</Text>
    </View>
    
    <View style={styles.codeContainer}>
      <Text style={styles.codeValue}>{order.delivery_verification_code}</Text>
      <Text style={styles.codeLabel}>Give this code to your rider</Text>
    </View>
    
    <View style={styles.verificationFooter}>
      <Feather name="info" size={12} color={TC.muted} />
      <Text style={styles.verificationFooterText}>
        Never share this code before receiving your order
      </Text>
    </View>
  </View>
)}
{/* Show when code has been verified */}
{order.status === 'delivered' && order.delivery_verification_status === 'verified' && (
  <View style={styles.verifiedCard}>
    <Feather name="check-circle" size={20} color="#10b981" />
    <Text style={styles.verifiedText}>Delivery confirmed with verification code</Text>
  </View>
)}

        {/* Cancel */}

      {(order.status === "pending" || order.status === "confirmed") && (
  <View style={styles.cancelContainer}>
    <TouchableOpacity
      onPress={handleCancelOrder}
      disabled={cancelling}
      style={styles.cancelButton}
    >
      {cancelling ? (
        <ActivityIndicator color="#ef4444" />
      ) : (
        <Text style={styles.cancelButtonText}>Cancel order</Text>
      )}
    </TouchableOpacity>
  </View>
)}

{order.status === 'cancelled' && order.payment_method === 'card' && (
  <View style={styles.refundStatusContainer}>
    {order.refund_status === 'processing' && (
      <Text style={styles.refundStatusText}>Refund processing...</Text>
    )}
    {order.refund_status === 'completed' && (
      <Text style={styles.refundStatusSuccess}>Refund completed</Text>
    )}
    {order.refund_status === 'failed' && (
      <Text style={styles.refundStatusFailed}>Refund failed - contact support</Text>
    )}
  </View>
)}


{order.status === 'pending' && timeRemaining !== null && (
  <View style={styles.vendorTimerCard}>
    <View style={styles.vendorTimerHeader}>
      <Feather name="clock" size={20} color="#f59e0b" />
      <Text style={styles.vendorTimerTitle}>Waiting for vendor</Text>
    </View>
    
    {!isExpired && timeRemaining > 0 ? (
      <>
        <Text style={styles.vendorTimerSubtitle}>
          The vendor has {formattedTime} to accept your order
        </Text>
        <View style={styles.progressBar}>
          <View 
            style={[
              styles.progressFill,
              { 
                width: `${(timeRemaining / (30 * 60)) * 100}%`,
                backgroundColor: timeRemaining < 300 ? '#ef4444' : '#f59e0b'
              }
            ]} 
          />
        </View>
      </>
    ) : isExpired ? (
      <View style={styles.expiredContainer}>
        <Feather name="alert-circle" size={20} color="#ef4444" />
        <View style={styles.expiredContent}>
          <Text style={styles.expiredTitle}>Order cancelled</Text>
          <Text style={styles.expiredMessage}>
            Vendor didn't accept your order within 30 minutes.
          </Text>
          
          {/* ONLY show refund message for PAID orders */}
          {order.payment_method === 'card' && order.payment_status === 'paid' && (
            <View style={styles.refundInfo}>
              <Feather name="info" size={14} color="#f59e0b" />
              <Text style={styles.refundText}>
                A refund will be processed to your card within 3-7 business days.
                You don't need to do anything.
              </Text>
            </View>
          )}
          
          {/* For cash orders - NO refund message, just cancellation notice */}
          {/* No additional UI needed here since the cancellation message already shows */}
          
        </View>
      </View>
    ) : null}
  </View>
)}


  {order.status === 'cancelled' && (
    <View style={styles.cancelledCard}>
      <Feather name="alert-circle" size={24} color="#ef4444" />
      <Text style={styles.cancelledTitle}>Order cancelled</Text>
      <Text style={styles.cancelledReason}>{order.rejection_reason}</Text>
      
      {order.payment_method === 'card' && order.payment_status === 'refunded' && (
        <View style={styles.refundSuccess}>
          <Feather name="check-circle" size={16} color="#10b981" />
          <Text style={styles.refundSuccessText}>
            Refund completed - check your bank account
          </Text>
        </View>
      )}
      
      {order.payment_method === 'card' && order.refund_status === 'processing' && (
        <View style={styles.refundPending}>
          <ActivityIndicator size="small" color="#f59e0b" />
          <Text style={styles.refundPendingText}>
            Refund processing (3-7 business days)
          </Text>
        </View>
      )}
      
      {order.payment_method === 'card' && order.refund_status === 'failed' && (
        <View style={styles.refundFailed}>
          <Feather name="alert-triangle" size={16} color="#ef4444" />
          <Text style={styles.refundFailedText}>
            Refund failed - please contact support
          </Text>
        </View>
      )}
    </View>
  )}




        {/* Progress */}

        <View style={styles.progressContainer}>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: `${progress}%` }]} />
          </View>
        </View>

        {/* Steps */}
        <View style={styles.stepsContainer}>
          {trackingSteps.map((step, index) => {
            const isCompleted = index <= currentStepIndex;
            const isCurrent = index === currentStepIndex;
            return (
              <View key={step.status} style={styles.stepRow}>
                <View style={styles.stepIconContainer}>
                  <View
                    style={[
                      styles.stepIcon,
                      isCompleted && styles.stepIconCompleted,
                    ]}
                  >
                    <Feather
                      name={step.icon}
                      size={20}
                      color={isCompleted ? TC.text : TC.muted}
                    />
                  </View>
                  {index < trackingSteps.length - 1 && (
                    <View
                      style={[
                        styles.stepLine,
                        index < currentStepIndex && styles.stepLineCompleted,
                      ]}
                    />
                  )}
                </View>
                <View style={styles.stepContent}>
                  <Text
                    style={[
                      styles.stepLabel,
                      isCompleted && styles.stepLabelCompleted,
                    ]}
                  >
                    {step.label}
                  </Text>

                  {isCurrent && !isCompleted && (
                    <Text style={styles.stepStatus}>
                      {order.status === "preparing"
                        ? "Chef is preparing your meal"
                        : "In progress..."}
                    </Text>
                  )}

                  {isCompleted && (
                    <Text style={styles.stepCompleted}>Completed</Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {/* Order Details */}

        <View style={styles.detailsCard}>
          <Text style={styles.detailsTitle}>Order details</Text>

          {order.items.map((item: any, i: number) => (
            <React.Fragment key={i}>
            <PackHeader order={order} items={order.items || []} index={i} />
            <View key={i} style={styles.itemRow}>
              <Text style={styles.itemName}>
                {item.quantity}x {item.name}
              </Text>
              <Text style={styles.itemPrice}>
                ₦{(item.price * item.quantity).toLocaleString()}
              </Text>
            </View>
            </React.Fragment>
          ))}

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>
              ₦{order.total.toLocaleString()}
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* Rider */}

      {order.rider && (
        <View style={styles.riderContainer}>
          <View style={styles.riderInfo}>
            <View style={styles.riderAvatar}>
              {order.rider.avatar_url ? (
                <Image
                  source={{ uri: order.rider.avatar_url }}
                  style={styles.riderAvatarImage}
                />
              ) : (
                <View style={[styles.riderAvatarPlaceholder, { backgroundColor: '#ea580c' }]}>
                  <Text style={styles.riderAvatarText}>
                    {order.rider.name?.charAt(0) || "R"}
                  </Text>
                </View>
              )}
            </View>

            <View>
              <Text style={styles.riderName}>{order.rider.name}</Text>

              <Text style={styles.riderType}>{order.rider.vehicle_type}</Text>
            </View>
          </View>

          <View style={styles.riderActions}>
            <TouchableOpacity
              onPress={handleCallRider}
              style={styles.riderAction}
            >
              <Feather name="phone" size={22} color="#f97316" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleWhatsAppRider}
              style={styles.riderAction}
            >
              <Feather name="message-circle" size={22} color="#25D366" />
            </TouchableOpacity>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: TC.bg, paddingBottom: 60 },

  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  errorTitle: { color: TC.text, marginTop: 10 },

  errorButton: {
    backgroundColor: "#f97316",
    padding: 10,
    marginTop: 10,
  },
  // Add to styles
verificationCard: {
  backgroundColor: TC.surface,
  marginHorizontal: 16,
  marginTop: 8,
  marginBottom: 16,
  borderRadius: 12,
  padding: 16,
  borderWidth: 1,
  borderColor: 'rgba(249,115,22,0.3)',
},
verificationHeader: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  marginBottom: 12,
},
verificationTitle: {
  fontSize: 14,
  fontWeight: '600',
  color: '#f97316',
},
codeContainer: {
  alignItems: 'center',
  backgroundColor: TC.bg,
  borderRadius: 12,
  paddingVertical: 16,
  marginBottom: 12,
},
refundStatusContainer: {
  marginTop: 8,
  paddingTop: 8,
  borderTopWidth: 1,
  borderTopColor: TC.hairline,
},
refundStatusText: {
  fontSize: 12,
  color: '#f59e0b',
},
refundStatusSuccess: {
  fontSize: 12,
  color: '#10b981',
},
refundStatusFailed: {
  fontSize: 12,
  color: '#ef4444',
},
codeValue: {
  fontSize: 32,
  fontWeight: '600',
  color: '#f97316',
  fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  letterSpacing: 4,
  marginBottom: 8,
},
codeLabel: {
  fontSize: 12,
  color: TC.muted,
},
verificationFooter: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 6,
  paddingTop: 8,
  borderTopWidth: 1,
  borderTopColor: TC.hairline,
},
verificationFooterText: {
  flex: 1,
  fontSize: 11,
  color: TC.muted,
},

verifiedCard: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 12,
  backgroundColor: 'rgba(16,185,129,0.1)',
  margin: 16,
  marginTop: 0,
  padding: 16,
  borderRadius: 12,
  borderWidth: 1,
  borderColor: 'rgba(16,185,129,0.3)',
},
verifiedText: {
  flex: 1,
  fontSize: 14,
  color: '#10b981',
},

  errorButtonText: { color: "#fff" },

  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
    alignItems: "center",
  },

  backButton: {
    width: 40,
    height: 40,
    backgroundColor: TC.surface,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },

  headerTitle: {
    color: TC.text,
    fontSize: 18,
    fontWeight: "600",
  },

  headerSubtitle: {
    color: TC.muted,
    fontSize: 12,
  },

  mapContainer: {
    height: 260,
    margin: 16,
    borderRadius: 16,
    overflow: "hidden",
  },

  mapStatus: {
    position: "absolute",
    bottom: 10,
    left: 10,
    right: 10,
    backgroundColor: "rgba(0,0,0,0.7)",
    padding: 8,
    borderRadius: 8,
  },

  mapStatusText: {
    color: TC.text,
    textAlign: "center",
  },

  cancelContainer: { paddingHorizontal: 16 },

  cancelButton: {
    borderWidth: 1,
    borderColor: "#ef4444",
    padding: 14,
    borderRadius: 8,
    alignItems: "center",
  },

  cancelButtonText: {
    color: "#ef4444",
    fontWeight: "600",
  },

  progressContainer: { padding: 16 },

  progressBar: {
    height: 4,
    backgroundColor: TC.surface,
    borderRadius: 2,
  },

  progressFill: {
    height: 4,
    backgroundColor: "#f97316",
  },
  vendorTimerCard: {
  backgroundColor: TC.surface,
  padding: 16,
  borderRadius: 12,
  marginBottom: 16,
},
vendorTimerHeader: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  marginBottom: 8,
},
vendorTimerTitle: {
  fontSize: 16,
  fontWeight: '600',
  color: TC.text,
},
vendorTimerSubtitle: {
  fontSize: 13,
  color: '#f59e0b',
  marginBottom: 12,
},
cancelledCard: {
  backgroundColor: TC.surface,
  margin: 16,
  marginTop: 0,
  padding: 20,
  borderRadius: 12,
  borderWidth: 1,
  borderColor: '#ef4444',
  alignItems: 'center',
},
cancelledTitle: {
  fontSize: 18,
  fontWeight: '600',
  color: '#ef4444',
  marginTop: 8,
  marginBottom: 4,
},
cancelledReason: {
  fontSize: 14,
  color: TC.muted,
  textAlign: 'center',
  marginBottom: 16,
},
refundSuccess: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  backgroundColor: 'rgba(16,185,129,0.1)',
  padding: 12,
  borderRadius: 8,
  width: '100%',
},
refundSuccessText: {
  fontSize: 13,
  color: '#10b981',
  flex: 1,
},
refundPending: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  backgroundColor: 'rgba(245,158,11,0.1)',
  padding: 12,
  borderRadius: 8,
  width: '100%',
},
refundPendingText: {
  fontSize: 13,
  color: '#f59e0b',
  flex: 1,
},
refundFailed: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  backgroundColor: 'rgba(239,68,68,0.1)',
  padding: 12,
  borderRadius: 8,
  width: '100%',
},
refundFailedText: {
  fontSize: 13,
  color: '#ef4444',
  flex: 1,
},

expiredMessage: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  backgroundColor: 'rgba(239,68,68,0.1)',
  padding: 12,
  borderRadius: 8,
},
expiredMessageText: {
  fontSize: 13,
  color: '#ef4444',
  flex: 1,
},
  stepsContainer: { paddingHorizontal: 16, paddingVertical: 16 },
  stepRow: {
    flexDirection: "row",
    marginBottom: 8,
  },
  expiredContainer: {
  flexDirection: 'row',
  backgroundColor: 'rgba(239,68,68,0.1)',
  padding: 16,
  borderRadius: 12,
  gap: 12,
},
expiredContent: {
  flex: 1,
},
expiredTitle: {
  fontSize: 16,
  fontWeight: '600',
  color: '#ef4444',
  marginBottom: 4,
},

refundInfo: {
  flexDirection: 'row',
  gap: 8,
  backgroundColor: 'rgba(245,158,11,0.1)',
  padding: 10,
  borderRadius: 8,
  marginTop: 8,
},
refundText: {
  fontSize: 12,
  color: '#f59e0b',
  flex: 1,
  lineHeight: 18,
},
manualCancelButton: {
  backgroundColor: '#ef4444',
  padding: 12,
  borderRadius: 8,
  alignItems: 'center',
  marginTop: 12,
},
manualCancelText: {
  color: TC.text,
  fontSize: 14,
  fontWeight: '600',
},
  stepIconContainer: { alignItems: "center", width: 40, marginRight: 12 },
  stepIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: TC.surface,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 2,
  },
  stepIconCompleted: {
    backgroundColor: "#f97316",
  },

  stepLine: {
    width: 2,
    flex: 1,
    backgroundColor: TC.surface,
    marginVertical: 4,
  },

  stepLineCompleted: {
    backgroundColor: "#f97316",
  },

  stepContent: {
    flex: 1,
    paddingBottom: 24,
  },

  stepLabel: {
    fontSize: 15,
    fontWeight: "500",
    color: TC.muted,
    marginBottom: 4,
  },

  stepLabelCompleted: {
    color: TC.text,
  },

  stepStatus: {
    fontSize: 13,
    color: "#f97316",
  },
  stepCompleted: {
    fontSize: 12,
    color: TC.muted,
  },
  mapLegend: {
    position: "absolute",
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
    flexDirection: "row",
    alignItems: "center",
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

  detailsCard: {
    backgroundColor: TC.surface,
    margin: 16,
    padding: 16,
    borderRadius: 12,
  },

  detailsTitle: {
    color: TC.text,
    marginBottom: 12,
    fontWeight: "600",
  },

  itemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },

  itemName: { color: TC.text2 },

  itemPrice: { color: TC.text },

  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
  },

  totalLabel: {
    color: TC.text,
    fontWeight: "600",
  },

  totalValue: {
    color: "#f97316",
    fontWeight: '600',
  },

  riderContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
    backgroundColor: TC.surface,
  },

  riderInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },

  riderAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: "hidden",
  },

  riderAvatarImage: {
    width: "100%",
    height: "100%",
  },

  riderAvatarPlaceholder: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  riderAvatarText: {
    color: "#fff",
    fontWeight: '600',
  },

  riderName: { color: TC.text },

  riderType: {
    color: TC.muted,
    fontSize: 12,
  },

  riderActions: {
    flexDirection: "row",
    gap: 12,
  },

  riderAction: {
    width: 44,
    height: 44,
    backgroundColor: "rgba(249,115,22,0.1)",
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
});
