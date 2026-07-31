import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  Image,
  Linking,
  RefreshControl,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';

interface DealerSummary {
  dealer: {
    id: string;
    name: string;
    address: string;
    phone: string;
    gst_no?: string;
    region?: string;
    photo_base64?: string | null;
    latitude: number | null;
    longitude: number | null;
    salesman: { id: string; name: string; email: string } | null;
    added_by_id?: string | null;
    added_by_name?: string | null;
    created_at: string;
  };
  stats: {
    total_visits: number;
    completed_visits: number;
    total_orders: number;
    total_revenue: number;
    total_paid: number;
    outstanding: number;
  };
  last_visit: any | null;
  recent_visits: any[];
  recent_orders: any[];
  recent_photos: { id: string; data: string; taken_at: string; visit_id: string }[];
}

function inr(n: number): string {
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n.toFixed(0)}`;
}
function formatDate(iso: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function Dealer360Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<DealerSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.dealerSummary(id);
      setData(res as DealerSummary);
    } catch (e: any) {
      showToast(e.message || 'Failed to load retailer', 'error');
      router.back();
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={theme.colors.brandPrimary} />
      </SafeAreaView>
    );
  }

  const d = data.dealer;
  const s = data.stats;
  const openMap = () => {
    if (d.latitude != null && d.longitude != null) {
      const url = `https://www.google.com/maps/search/?api=1&query=${d.latitude},${d.longitude}`;
      Linking.openURL(url).catch(() => showToast('Could not open map', 'error'));
    }
  };
  const callDealer = () => {
    if (d.phone) {
      Linking.openURL(`tel:${d.phone}`).catch(() => showToast('Could not open dialer', 'error'));
    }
  };

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.headerBar}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="dealer360-back">
            <Feather name="arrow-left" size={20} color={theme.colors.onSurface} />
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1}>Retailer 360</Text>
          <View style={{ width: 40 }} />
        </View>
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={theme.colors.brandPrimary}
          />
        }
      >
        {/* Hero */}
        <View style={styles.hero} testID="dealer360-hero">
          {d.photo_base64 ? (
            <Image source={{ uri: d.photo_base64 }} style={styles.heroDp} testID="dealer360-dp" />
          ) : (
            <View style={styles.iconBubble}>
              <Feather name="shopping-bag" size={22} color={theme.colors.brandPrimary} />
            </View>
          )}
          <Text style={styles.dealerName}>{d.name}</Text>
          {d.address ? <Text style={styles.dealerSub}>{d.address}</Text> : null}
          {d.salesman ? (
            <Text style={styles.assignedText}>Assigned to {d.salesman.name}</Text>
          ) : null}

          <View style={styles.quickRow}>
            <TouchableOpacity
              style={[styles.quickBtn, !d.phone && styles.quickBtnDisabled]}
              onPress={callDealer}
              disabled={!d.phone}
              testID="dealer360-call"
            >
              <Feather name="phone" size={14} color={d.phone ? theme.colors.brandPrimary : theme.colors.muted} />
              <Text style={[styles.quickText, !d.phone && { color: theme.colors.muted }]}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickBtn, d.latitude == null && styles.quickBtnDisabled]}
              onPress={openMap}
              disabled={d.latitude == null}
              testID="dealer360-map"
            >
              <Feather name="map-pin" size={14} color={d.latitude != null ? theme.colors.brandPrimary : theme.colors.muted} />
              <Text style={[styles.quickText, d.latitude == null && { color: theme.colors.muted }]}>Map</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Contact Info Card */}
        <View style={styles.card} testID="dealer360-contact-card">
          <Text style={styles.sectionTitle}>Contact information</Text>
          <ContactRow icon="phone" label="Phone" value={d.phone || 'Not set'} onPress={d.phone ? callDealer : undefined} />
          <ContactRow icon="home" label="Address" value={d.address || 'Not set'} />
          {d.gst_no ? (
            <ContactRow icon="file-text" label="GST No." value={d.gst_no} />
          ) : null}
          {d.region ? (
            <ContactRow icon="map" label="Region" value={d.region} />
          ) : null}
          <ContactRow
            icon="map-pin"
            label="GPS"
            value={d.latitude != null ? `${d.latitude.toFixed(5)}, ${d.longitude!.toFixed(5)}` : 'Not set'}
            onPress={d.latitude != null ? openMap : undefined}
          />
          {d.salesman ? (
            <ContactRow icon="user" label="Salesman" value={d.salesman.name} />
          ) : null}
          {d.added_by_name ? (
            <ContactRow icon="user-plus" label="Added by" value={d.added_by_name} />
          ) : null}
        </View>

        {/* Stats */}
        <View style={styles.statGrid}>
          <StatCell label="Visits" value={String(s.total_visits)} tone="brand" testID="dealer360-stat-visits" />
          <StatCell label="Completed" value={String(s.completed_visits)} tone="success" testID="dealer360-stat-completed" />
          <StatCell label="Orders" value={String(s.total_orders)} tone="brand" testID="dealer360-stat-orders" />
          <StatCell label="Revenue" value={inr(s.total_revenue)} tone="brand" testID="dealer360-stat-revenue" />
          <StatCell label="Collected" value={inr(s.total_paid)} tone="success" testID="dealer360-stat-paid" />
          <StatCell
            label="Outstanding"
            value={inr(s.outstanding)}
            tone={s.outstanding > 0 ? 'warning' : 'muted'}
            testID="dealer360-stat-outstanding"
          />
        </View>

        {/* Last Visit */}
        {data.last_visit ? (
          <View style={styles.card} testID="dealer360-last-visit">
            <View style={styles.sectionHeadRow}>
              <Text style={styles.sectionTitle}>Last visit</Text>
              <TouchableOpacity onPress={() => router.push(`/visit/${data.last_visit.id}`)}>
                <Text style={styles.linkText}>Open</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.visitRow}>
              <View style={styles.visitDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.visitTitle}>{formatDate(data.last_visit.date + 'T00:00:00')}</Text>
                <Text style={styles.visitSub}>
                  Status: {data.last_visit.status.replace('_', ' ')}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* Recent Orders */}
        <View style={styles.card} testID="dealer360-recent-orders">
          <View style={styles.sectionHeadRow}>
            <Text style={styles.sectionTitle}>Recent orders</Text>
            <Text style={styles.sectionCount}>{data.recent_orders.length}</Text>
          </View>
          {data.recent_orders.length === 0 ? (
            <Text style={styles.emptyText}>No orders yet.</Text>
          ) : (
            data.recent_orders.map((o) => (
              <View key={o.id} style={styles.orderRow} testID={`dealer360-order-${o.id}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.orderTitle}>₹{o.total.toFixed(2)}</Text>
                  <Text style={styles.orderSub} numberOfLines={1}>
                    {(o.items || [])
                      .map((it: any) => `${it.product_name} × ${it.quantity}`)
                      .join(' · ')}
                  </Text>
                </View>
                <View
                  style={[
                    styles.orderPill,
                    {
                      backgroundColor:
                        o.payment_status === 'paid'
                          ? theme.colors.successSoft
                          : theme.colors.warningSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.orderPillText,
                      {
                        color:
                          o.payment_status === 'paid'
                            ? theme.colors.success
                            : theme.colors.warning,
                      },
                    ]}
                  >
                    {o.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Recent Photos */}
        <View style={styles.card} testID="dealer360-photos">
          <Text style={styles.sectionTitle}>Recent photos</Text>
          {data.recent_photos.length === 0 ? (
            <Text style={styles.emptyText}>No photos captured yet.</Text>
          ) : (
            <View style={styles.photoGrid}>
              {data.recent_photos.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => router.push(`/visit/${p.visit_id}`)}
                  style={styles.photoTile}
                  testID={`dealer360-photo-${p.id}`}
                >
                  <Image source={{ uri: p.data }} style={styles.photoImg} resizeMode="cover" />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* Recent Visits */}
        <View style={styles.card} testID="dealer360-recent-visits">
          <Text style={styles.sectionTitle}>Visit history</Text>
          {data.recent_visits.length === 0 ? (
            <Text style={styles.emptyText}>No visits yet.</Text>
          ) : (
            data.recent_visits.map((v) => (
              <TouchableOpacity
                key={v.id}
                onPress={() => router.push(`/visit/${v.id}`)}
                style={styles.visitRow}
                testID={`dealer360-visit-${v.id}`}
              >
                <View
                  style={[
                    styles.visitDot,
                    {
                      backgroundColor:
                        v.status === 'visited'
                          ? theme.colors.success
                          : v.status === 'in_progress'
                          ? theme.colors.warning
                          : theme.colors.borderStrong,
                    },
                  ]}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.visitTitle}>{formatDate(v.date + 'T00:00:00')}</Text>
                  <Text style={styles.visitSub}>Status: {v.status.replace('_', ' ')}</Text>
                </View>
                <Feather name="chevron-right" size={16} color={theme.colors.muted} />
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function ContactRow({
  icon,
  label,
  value,
  onPress,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
  onPress?: () => void;
}) {
  const Wrap: any = onPress ? TouchableOpacity : View;
  return (
    <Wrap
      style={styles.contactRow}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
    >
      <View style={styles.contactIcon}>
        <Feather name={icon} size={14} color={theme.colors.brandPrimary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.contactLabel}>{label}</Text>
        <Text style={styles.contactValue}>{value}</Text>
      </View>
      {onPress ? <Feather name="external-link" size={14} color={theme.colors.muted} /> : null}
    </Wrap>
  );
}

function StatCell({
  label,
  value,
  tone,
  testID,
}: {
  label: string;
  value: string;
  tone: 'brand' | 'success' | 'warning' | 'muted';
  testID?: string;
}) {
  const color =
    tone === 'brand'
      ? theme.colors.brandPrimary
      : tone === 'success'
      ? theme.colors.success
      : tone === 'warning'
      ? theme.colors.warning
      : theme.colors.muted;
  return (
    <View style={styles.statCell} testID={testID}>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
  },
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
    flex: 1,
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
    textAlign: 'center',
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  hero: {
    backgroundColor: theme.colors.brandTertiary,
    padding: theme.spacing.xl,
    borderRadius: theme.radius.lg,
    alignItems: 'center',
    gap: theme.spacing.sm,
    ...theme.shadow.sm,
  },
  iconBubble: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.sm,
  },
  heroDp: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    marginBottom: theme.spacing.sm,
  },
  dealerName: {
    fontSize: theme.font.xxl,
    fontWeight: '800',
    color: theme.colors.onSurface,
    textAlign: 'center',
  },
  dealerSub: {
    fontSize: theme.font.base,
    color: theme.colors.onSurfaceSecondary,
    textAlign: 'center',
  },
  assignedText: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 4,
  },
  quickRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  quickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 10,
    borderRadius: theme.radius.pill,
  },
  quickBtnDisabled: { opacity: 0.5 },
  quickText: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    ...theme.shadow.sm,
  },
  sectionTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionCount: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  linkText: {
    fontSize: theme.font.sm,
    color: theme.colors.brandPrimary,
    fontWeight: '700',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 8,
  },
  contactIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  contactValue: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
    marginTop: 2,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  statCell: {
    flexBasis: '30%',
    flexGrow: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    alignItems: 'center',
    gap: 2,
    ...theme.shadow.sm,
  },
  statValue: {
    fontSize: theme.font.lg,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 10,
    color: theme.colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  visitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  visitDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.brandPrimary,
  },
  visitTitle: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '700',
  },
  visitSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
    textTransform: 'capitalize',
  },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  orderTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  orderSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  orderPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  orderPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  photoTile: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    backgroundColor: theme.colors.surfaceSecondary,
  },
  photoImg: { width: '100%', height: '100%' },
  emptyText: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    paddingVertical: 8,
  },
});
