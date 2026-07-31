import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { PrimaryButton } from '@/src/components/Form';
import { showToast } from '@/src/components/Toast';

interface Product {
  id: string;
  name: string;
  unit_price: number;
}

interface VisitLite {
  id: string;
  dealer_name: string;
  status: string;
}

function formatMoney(n: number): string {
  return `₹${n.toFixed(2)}`;
}

export default function OrderBookScreen() {
  const { visitId } = useLocalSearchParams<{ visitId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [visit, setVisit] = useState<VisitLite | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!visitId) return;
    try {
      const [v, prods] = await Promise.all([api.getVisit(visitId), api.listProducts()]);
      setVisit(v as VisitLite);
      setProducts(prods as Product[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load', 'error');
      router.back();
    } finally {
      setLoading(false);
    }
  }, [visitId, router]);

  useEffect(() => {
    load();
  }, [load]);

  const setQuantity = (pid: string, val: string) => {
    const clean = val.replace(/\D/g, '').slice(0, 5);
    setQty((q) => ({ ...q, [pid]: clean }));
  };
  const bump = (pid: string, delta: number) => {
    setQty((q) => {
      const cur = parseInt(q[pid] || '0', 10) || 0;
      const next = Math.max(0, Math.min(99999, cur + delta));
      return { ...q, [pid]: next === 0 ? '' : String(next) };
    });
  };

  const lines = useMemo(() => {
    return products
      .map((p) => {
        const q = parseInt(qty[p.id] || '0', 10) || 0;
        return { product: p, quantity: q, line_total: +(p.unit_price * q).toFixed(2) };
      })
      .filter((l) => l.quantity > 0);
  }, [products, qty]);

  const total = useMemo(() => +lines.reduce((s, l) => s + l.line_total, 0).toFixed(2), [lines]);

  const submit = async () => {
    if (lines.length === 0) {
      showToast('Add at least one product', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await api.createOrder({
        visit_id: visitId as string,
        items: lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity })),
      });
      showToast('Order booked', 'success');
      router.back();
    } catch (e: any) {
      showToast(e.message || 'Failed to book order', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !visit) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={theme.colors.brandPrimary} />
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.headerBar}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="order-back">
            <Feather name="arrow-left" size={20} color={theme.colors.onSurface} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>Book order</Text>
            <Text style={styles.headerSub} numberOfLines={1}>{visit.dealer_name}</Text>
          </View>
          <View style={{ width: 40 }} />
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: 160 + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
        >
          {products.length === 0 ? (
            <View style={styles.emptyWrap}>
              <View style={styles.iconRing}>
                <Feather name="package" size={32} color={theme.colors.brandPrimary} />
              </View>
              <Text style={styles.emptyTitle}>No products available</Text>
              <Text style={styles.emptySub}>
                Ask your manager to add products to the catalogue.
              </Text>
            </View>
          ) : (
            products.map((p) => {
              const q = parseInt(qty[p.id] || '0', 10) || 0;
              const lineTotal = +(p.unit_price * q).toFixed(2);
              const active = q > 0;
              return (
                <View key={p.id} style={[styles.row, active && styles.rowActive]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pName} numberOfLines={2}>{p.name}</Text>
                    <Text style={styles.pPrice}>{formatMoney(p.unit_price)} · unit</Text>
                    {active ? (
                      <Text style={styles.pLine} testID={`order-line-total-${p.id}`}>
                        Line total {formatMoney(lineTotal)}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.stepper}>
                    <TouchableOpacity
                      style={styles.stepBtn}
                      onPress={() => bump(p.id, -1)}
                      testID={`order-qty-dec-${p.id}`}
                    >
                      <Feather name="minus" size={14} color={theme.colors.onSurface} />
                    </TouchableOpacity>
                    <TextInput
                      style={styles.qtyInput}
                      value={qty[p.id] || ''}
                      onChangeText={(v) => setQuantity(p.id, v)}
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor={theme.colors.muted}
                      maxLength={5}
                      testID={`order-qty-input-${p.id}`}
                    />
                    <TouchableOpacity
                      style={styles.stepBtn}
                      onPress={() => bump(p.id, 1)}
                      testID={`order-qty-inc-${p.id}`}
                    >
                      <Feather name="plus" size={14} color={theme.colors.onSurface} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue} testID="order-total">
              {formatMoney(total)}
            </Text>
          </View>
          <PrimaryButton
            label={lines.length ? `Book order · ${lines.length} item${lines.length === 1 ? '' : 's'}` : 'Book order'}
            onPress={submit}
            loading={submitting}
            disabled={lines.length === 0}
            testID="order-submit-button"
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface },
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
    gap: theme.spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rowActive: {
    borderColor: theme.colors.brandPrimary,
    backgroundColor: theme.colors.brandTertiary,
  },
  pName: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  pPrice: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  pLine: {
    fontSize: theme.font.sm,
    color: theme.colors.brandPrimary,
    fontWeight: '700',
    marginTop: 4,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  qtyInput: {
    width: 46,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    textAlign: 'center',
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
    paddingVertical: 0,
  },
  emptyWrap: {
    alignItems: 'center',
    padding: theme.spacing.xxl,
    gap: theme.spacing.md,
  },
  iconRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
    maxWidth: 300,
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
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLabel: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  totalValue: {
    fontSize: theme.font.xxl,
    color: theme.colors.brandPrimary,
    fontWeight: '700',
  },
});
