import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { api, API_URL } from '@/src/api';
import { theme } from '@/src/theme';
import { PrimaryButton } from '@/src/components/Form';
import { showToast } from '@/src/components/Toast';
import ConfirmDialog from '@/src/components/ConfirmDialog';

interface OrderInfo {
  id: string;
  dealer_name: string;
  total: number;
  payment_status: string;
  amount_paid: number;
  paid_at?: string | null;
  payment_method?: string | null;
  payment_reference?: string | null;
  visit_id: string;
}

interface Session {
  session_id: string;
  mode: 'razorpay' | 'manual';
  checkout_url?: string;
  amount_paise: number;
  status: string;
  amount_paid?: number;
  paid_at?: string | null;
}

function formatMoney(n: number): string {
  return `₹${n.toFixed(2)}`;
}
function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function PayScreen() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [order, setOrder] = useState<OrderInfo | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [confirmManual, setConfirmManual] = useState(false);

  const returnUrl = useMemo(() => {
    return Platform.OS === 'web'
      ? (typeof window !== 'undefined' ? `${window.location.origin}/pay-return` : '/pay-return')
      : Linking.createURL('/pay-return');
  }, []);

  const isPaid = order?.payment_status === 'paid';

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    try {
      // Use the visits/orders endpoint to fetch the order details
      const list = await api.listOrders();
      const found = (list as OrderInfo[]).find((o) => o.id === orderId) || null;
      setOrder(found);
    } catch (e: any) {
      showToast(e.message || 'Failed to load order', 'error');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const startCheckout = async () => {
    if (!orderId) return;
    setStarting(true);
    try {
      const s = await api.createCheckoutSession(orderId, returnUrl);
      setSession(s as Session);
      if (s.mode === 'razorpay' && s.checkout_url) {
        // Prepend backend URL if the server returned a relative path (dev mode).
        const url = s.checkout_url.startsWith('http')
          ? s.checkout_url
          : `${API_URL.replace(/\/api$/, '')}${s.checkout_url}`;
        const result = await WebBrowser.openAuthSessionAsync(url, returnUrl);
        // After user comes back (or dismisses), poll session status
        if (result?.type === 'success' || result?.type === 'dismiss') {
          await pollUntilPaid(s.session_id);
        }
      } else {
        // Manual mode — prompt salesman to confirm they collected via UPI
        setConfirmManual(true);
      }
    } catch (e: any) {
      showToast(e.message || 'Could not start payment', 'error');
    } finally {
      setStarting(false);
    }
  };

  const pollUntilPaid = async (sessionId: string, tries = 10) => {
    for (let i = 0; i < tries; i++) {
      try {
        const r = await api.getPaymentSession(sessionId);
        if (r?.session?.status === 'paid' || r?.order?.payment_status === 'paid') {
          setOrder(r.order as OrderInfo);
          setSession(r.session as Session);
          showToast('Payment received', 'success');
          return;
        }
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    // Final refresh even if not yet confirmed
    await loadOrder();
  };

  const doManualCollect = async () => {
    if (!session) return;
    setCollecting(true);
    try {
      await api.manualCollectPayment(session.session_id, 'Marked as collected via UPI');
      showToast('Payment marked as collected', 'success');
      setConfirmManual(false);
      await loadOrder();
    } catch (e: any) {
      showToast(e.message || 'Failed to mark payment', 'error');
    } finally {
      setCollecting(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={theme.colors.brandPrimary} />
      </SafeAreaView>
    );
  }

  if (!order) {
    return (
      <SafeAreaView style={styles.center} edges={['top']}>
        <Feather name="alert-triangle" size={40} color={theme.colors.muted} />
        <Text style={styles.emptyTitle}>Order not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.linkBtn}>
          <Text style={styles.linkText}>Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.headerBar}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="pay-back">
            <Feather name="arrow-left" size={20} color={theme.colors.onSurface} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {isPaid ? 'Payment receipt' : 'Collect payment'}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>{order.dealer_name}</Text>
          </View>
          <View style={{ width: 40 }} />
        </View>
      </SafeAreaView>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 140 }]}>
        {isPaid ? (
          <View style={styles.receipt} testID="pay-receipt">
            <View style={styles.receiptIcon}>
              <Feather name="check-circle" size={32} color={theme.colors.success} />
            </View>
            <Text style={styles.receiptHeadline}>Payment collected</Text>
            <Text style={styles.receiptSub}>Receipt for this order</Text>
            <View style={styles.divider} />
            <Row label="Retailer" value={order.dealer_name} testID="receipt-dealer" />
            <Row label="Order total" value={formatMoney(order.total)} testID="receipt-total" />
            <Row label="Amount paid" value={formatMoney(order.amount_paid)} testID="receipt-amount-paid" />
            <Row label="Method" value={(order.payment_method || 'upi').toUpperCase()} testID="receipt-method" />
            <Row label="Date" value={formatDate(order.paid_at)} testID="receipt-date" />
            {order.payment_reference ? (
              <Row label="Reference" value={order.payment_reference} mono testID="receipt-reference" />
            ) : null}
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.label}>Amount due</Text>
              <Text style={styles.bigAmount} testID="pay-amount-due">{formatMoney(order.total)}</Text>
              <Text style={styles.dealerCaption}>for {order.dealer_name}</Text>
            </View>

            <View style={styles.card}>
              <View style={styles.methodRow}>
                <View style={styles.methodIcon}>
                  <Feather name="smartphone" size={18} color={theme.colors.brandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.methodTitle}>UPI</Text>
                  <Text style={styles.methodSub}>Razorpay sandbox · UPI-only</Text>
                </View>
                <Feather name="check-circle" size={18} color={theme.colors.brandPrimary} />
              </View>
              <Text style={styles.helper}>
                {"You'll be redirected to Razorpay to pay via UPI. Once paid, this order will be marked collected and a receipt will appear here."}
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      {!isPaid ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <PrimaryButton
            label={`Collect ${formatMoney(order.total)} via UPI`}
            onPress={startCheckout}
            loading={starting}
            testID="pay-collect-button"
          />
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmManual}
        title="Mark payment as collected?"
        message={`Razorpay is not configured in this environment. Confirm ${formatMoney(order.total)} was collected via UPI and record it against this order.`}
        confirmLabel="Mark collected"
        onCancel={() => setConfirmManual(false)}
        onConfirm={doManualCollect}
      />
    </View>
  );
}

function Row({ label, value, mono, testID }: { label: string; value: string; mono?: boolean; testID?: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, mono && styles.rowValueMono]} testID={testID}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface, gap: 12 },
  headerBar: {
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  headerSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  card: {
    padding: theme.spacing.xl,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 4,
  },
  label: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  bigAmount: {
    fontSize: 40,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
    marginTop: 4,
  },
  dealerCaption: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    marginTop: 4,
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  methodIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  methodSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  helper: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: theme.spacing.md,
    lineHeight: 18,
  },
  receipt: {
    padding: theme.spacing.xl,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.sm,
    alignItems: 'stretch',
  },
  receiptIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  receiptHeadline: {
    fontSize: theme.font.xxl,
    fontWeight: '800',
    color: theme.colors.onSurface,
    textAlign: 'center',
    marginTop: 8,
  },
  receiptSub: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.divider,
    marginVertical: theme.spacing.md,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    gap: theme.spacing.md,
  },
  rowLabel: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    fontWeight: '500',
  },
  rowValue: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  rowValueMono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: theme.font.sm,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  emptyTitle: {
    fontSize: theme.font.lg,
    color: theme.colors.onSurface,
    fontWeight: '700',
  },
  linkBtn: { padding: 8 },
  linkText: {
    color: theme.colors.brandPrimary,
    fontSize: theme.font.base,
    fontWeight: '700',
  },
});
