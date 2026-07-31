import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Linking,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { api, API_URL, getToken } from '@/src/api';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import ScreenHeader from '@/src/components/ScreenHeader';
import OnLeaveTodayBoard from '@/src/components/OnLeaveTodayBoard';
import HrAnalyticsTile from '@/src/components/HrAnalyticsTile';
import { showToast } from '@/src/components/Toast';

interface DashboardData {
  today: string;
  range_days: number;
  kpis: {
    today_visits: number;
    today_completed: number;
    today_in_progress: number;
    today_pending: number;
    revenue_today: number;
    collected_today: number;
    total_users: number;
    total_salesmen: number;
    total_managers: number;
    total_dealers: number;
    total_products: number;
    retailers_added_period: number;
    total_revenue: number;
    total_orders: number;
    paid_orders: number;
    unpaid_orders: number;
    paid_amount: number;
    outstanding_amount: number;
  };
  revenue_series: { date: string; revenue: number; orders: number }[];
  visits_series: { date: string; visits: number; completed: number }[];
  top_salesmen: {
    id: string;
    name: string;
    email: string;
    revenue: number;
    orders: number;
    visits: number;
  }[];
  visit_status_breakdown: { completed: number; in_progress: number; pending: number };
}

const RANGES = [
  { days: 7, label: '7D' },
  { days: 14, label: '14D' },
  { days: 30, label: '30D' },
];

function inr(n: number): string {
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${Math.round(n)}`;
}
function shortDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(undefined, { weekday: 'short' })[0];
}

export default function DashboardScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin';
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [days, setDays] = useState<number>(7);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [exporting, setExporting] = useState(false);
  const [cityFilter, setCityFilter] = useState<string | null>(null);
  const [cities, setCities] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const [res, pending, citiesRes] = await Promise.all([
        api.dashboardOverviewFiltered({ days, city: isAdmin ? cityFilter : null }),
        api.listPendingApprovals().catch(() => ({ rows: [] })),
        isAdmin ? api.listUserCities().catch(() => ({ cities: [] })) : Promise.resolve({ cities: [] }),
      ]);
      setData(res as DashboardData);
      setPendingCount((pending as any).rows?.length || 0);
      setCities(((citiesRes as any).cities || []) as string[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load dashboard', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days, isAdmin, cityFilter]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  if (loading || !data) {
    return (
      <SafeAreaView edges={['top']} style={styles.root}>
        <ScreenHeader title="Dashboard" subtitle="Loading your insights…" showBell />
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      </SafeAreaView>
    );
  }

  const k = data.kpis;
  const maxRev = Math.max(1, ...data.revenue_series.map((d) => d.revenue));
  const maxVisit = Math.max(1, ...data.visits_series.map((d) => d.visits));
  const totalStatus = Math.max(
    1,
    data.visit_status_breakdown.completed +
      data.visit_status_breakdown.in_progress +
      data.visit_status_breakdown.pending
  );

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  })();

  const exportCsv = async () => {
    setExporting(true);
    try {
      const token = await getToken();
      if (!token) {
        showToast('Not signed in', 'error');
        return;
      }
      if (Platform.OS === 'web') {
        // Browser: fetch as blob with auth header then trigger download
        const res = await fetch(`${API_URL}/dashboard/export.csv?days=${days}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          showToast('Export failed', 'error');
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `salesbeat-orders-${days}d.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('CSV downloaded', 'success');
      } else {
        // Native: open in browser (which can save via share sheet)
        const url = `${API_URL}/dashboard/export.csv?days=${days}&token=${encodeURIComponent(token)}`;
        Linking.openURL(url).catch(() => showToast('Could not open export', 'error'));
      }
    } catch (e: any) {
      showToast(e.message || 'Export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title={`${greeting}${user?.name ? ',' : ''}`}
        subtitle={user?.name ? user.name : 'Here is what is happening today'}
        showBell
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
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
        {/* On Leave Today (city-scoped for manager, all cities for admin) */}
        <OnLeaveTodayBoard
          cityId={user?.role === 'sales_manager' ? user?.city_id || null : null}
        />

        {/* HR Insights — this month's leaves + top late arrivals */}
        <HrAnalyticsTile
          cityId={user?.role === 'sales_manager' ? user?.city_id || null : null}
        />

        {/* Today snapshot */}
        <View style={styles.heroCard} testID="dashboard-today-card">
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLabel}>Today's revenue</Text>
              <Text style={styles.heroValue}>₹{k.revenue_today.toFixed(2)}</Text>
              <Text style={styles.heroSub}>
                Collected ₹{k.collected_today.toFixed(0)} · {k.today_visits} visits
              </Text>
            </View>
            <View style={styles.heroIcon}>
              <Feather name="trending-up" size={22} color={theme.colors.onBrandPrimary} />
            </View>
          </View>
          <View style={styles.heroRow}>
            <HeroStat label="Completed" value={k.today_completed} tone="success" />
            <HeroStat label="In progress" value={k.today_in_progress} tone="warning" />
            <HeroStat label="Pending" value={k.today_pending} tone="muted" />
          </View>
        </View>

        {/* Quick actions */}
        <View style={styles.actionsGrid}>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => router.push('/approvals')}
            testID="dashboard-approvals-button"
            activeOpacity={0.85}
          >
            <View style={[styles.actionIcon, { backgroundColor: theme.colors.warningSoft }]}>
              <Feather name="user-check" size={16} color={theme.colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>Approvals</Text>
              <Text style={styles.actionValue}>
                {pendingCount === 0 ? 'All clear' : `${pendingCount} pending`}
              </Text>
            </View>
            {pendingCount > 0 ? (
              <View style={styles.badgeDot}>
                <Text style={styles.badgeDotText}>{pendingCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={exportCsv}
            testID="dashboard-export-csv-button"
            activeOpacity={0.85}
            disabled={exporting}
          >
            <View style={[styles.actionIcon, { backgroundColor: theme.colors.brandTertiary }]}>
              {exporting ? (
                <ActivityIndicator size="small" color={theme.colors.brandPrimary} />
              ) : (
                <Feather name="download" size={16} color={theme.colors.brandPrimary} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>Export</Text>
              <Text style={styles.actionValue}>{days}D orders CSV</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => {
              const target = user?.role === 'super_admin' ? '/(admin)/beat' : '/(manager)/beat';
              router.push(target as any);
            }}
            testID="dashboard-beat-button"
            activeOpacity={0.85}
          >
            <View style={[styles.actionIcon, { backgroundColor: theme.colors.infoSoft }]}>
              <Feather name="map" size={16} color={theme.colors.info} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>Team beat</Text>
              <Text style={styles.actionValue}>Live field view</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => {
              const target = user?.role === 'super_admin' ? '/(admin)/visits' : '/(manager)/visits';
              router.push(target as any);
            }}
            testID="dashboard-assign-button"
            activeOpacity={0.85}
          >
            <View style={[styles.actionIcon, { backgroundColor: theme.colors.successSoft }]}>
              <Feather name="plus-circle" size={16} color={theme.colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>Assign</Text>
              <Text style={styles.actionValue}>Plan new visits</Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Range chips */}
        <View style={styles.rangeRow}>
          <Text style={styles.sectionTitle}>Performance</Text>
          <View style={styles.rangeChips} testID="dashboard-range-picker">
            {RANGES.map((r) => (
              <TouchableOpacity
                key={r.days}
                onPress={() => setDays(r.days)}
                style={[styles.rangeChip, days === r.days && styles.rangeChipActive]}
                testID={`dashboard-range-${r.days}d`}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.rangeChipText,
                    days === r.days && styles.rangeChipTextActive,
                  ]}
                >
                  {r.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {isAdmin && cities.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cityChipsRow}
            testID="dashboard-city-chips"
          >
            <TouchableOpacity
              style={[styles.cityChip, cityFilter === null && styles.cityChipActive]}
              onPress={() => setCityFilter(null)}
              testID="dashboard-city-all"
            >
              <Feather name="globe" size={12} color={cityFilter === null ? theme.colors.onBrandPrimary : theme.colors.muted} />
              <Text style={[styles.cityChipText, cityFilter === null && styles.cityChipTextActive]}>All cities</Text>
            </TouchableOpacity>
            {cities.map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.cityChip, cityFilter === c && styles.cityChipActive]}
                onPress={() => setCityFilter(c)}
                testID={`dashboard-city-${c}`}
              >
                <Feather name="map-pin" size={12} color={cityFilter === c ? theme.colors.onBrandPrimary : theme.colors.muted} />
                <Text style={[styles.cityChipText, cityFilter === c && styles.cityChipTextActive]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}

        {/* KPI grid */}
        <View style={styles.kpiGrid}>
          <KpiCard
            icon="dollar-sign"
            label={`Revenue · ${data.range_days}D`}
            value={inr(k.total_revenue)}
            tone="brand"
            testID="dashboard-kpi-revenue"
          />
          <KpiCard
            icon="shopping-bag"
            label="Orders"
            value={String(k.total_orders)}
            tone="accent"
            testID="dashboard-kpi-orders"
          />
          <KpiCard
            icon="check-circle"
            label="Paid"
            value={inr(k.paid_amount)}
            tone="success"
            testID="dashboard-kpi-paid"
          />
          <KpiCard
            icon="alert-circle"
            label="Outstanding"
            value={inr(k.outstanding_amount)}
            tone="warning"
            testID="dashboard-kpi-outstanding"
          />
          <KpiCard
            icon="user-plus"
            label={`Retailers added · ${data.range_days}D`}
            value={String(k.retailers_added_period)}
            tone="success"
            testID="dashboard-kpi-retailers-added"
          />
        </View>

        {/* Revenue chart */}
        <View style={styles.chartCard} testID="dashboard-revenue-chart">
          <View style={styles.chartHeader}>
            <View>
              <Text style={styles.chartTitle}>Revenue trend</Text>
              <Text style={styles.chartSub}>Last {data.range_days} days</Text>
            </View>
            <View style={[styles.softBadge, { backgroundColor: theme.colors.brandTertiary }]}>
              <Feather name="bar-chart-2" size={12} color={theme.colors.brandPrimary} />
              <Text style={[styles.softBadgeText, { color: theme.colors.brandPrimary }]}>
                {inr(k.total_revenue)}
              </Text>
            </View>
          </View>
          <View style={styles.chartArea}>
            {data.revenue_series.map((d, i) => {
              const h = Math.max(6, (d.revenue / maxRev) * 120);
              return (
                <View key={i} style={styles.barCol}>
                  <View style={styles.barTrack}>
                    <View style={[styles.bar, { height: h }]} />
                  </View>
                  <Text style={styles.barLabel}>{shortDay(d.date)}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Visits vs Completed chart */}
        <View style={styles.chartCard} testID="dashboard-visits-chart">
          <View style={styles.chartHeader}>
            <View>
              <Text style={styles.chartTitle}>Visits vs. completed</Text>
              <Text style={styles.chartSub}>Last {data.range_days} days</Text>
            </View>
            <View style={styles.legendRow}>
              <LegendDot color={theme.colors.chart2} label="Visits" />
              <LegendDot color={theme.colors.brandPrimary} label="Done" />
            </View>
          </View>
          <View style={styles.chartArea}>
            {data.visits_series.map((d, i) => {
              const hAll = Math.max(4, (d.visits / maxVisit) * 120);
              const hDone = Math.max(0, (d.completed / maxVisit) * 120);
              return (
                <View key={i} style={styles.barCol}>
                  <View style={styles.groupedBars}>
                    <View
                      style={[
                        styles.barGrouped,
                        { height: hAll, backgroundColor: theme.colors.chart2 },
                      ]}
                    />
                    <View
                      style={[
                        styles.barGrouped,
                        { height: hDone, backgroundColor: theme.colors.brandPrimary },
                      ]}
                    />
                  </View>
                  <Text style={styles.barLabel}>{shortDay(d.date)}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Visit status donut-lite */}
        <View style={styles.chartCard} testID="dashboard-status-breakdown">
          <View style={styles.chartHeader}>
            <View>
              <Text style={styles.chartTitle}>Today's visit status</Text>
              <Text style={styles.chartSub}>{k.today_visits} total</Text>
            </View>
          </View>
          <View style={styles.stackedBar}>
            <View
              style={{
                flex: data.visit_status_breakdown.completed / totalStatus,
                backgroundColor: theme.colors.success,
              }}
            />
            <View
              style={{
                flex: data.visit_status_breakdown.in_progress / totalStatus,
                backgroundColor: theme.colors.warning,
              }}
            />
            <View
              style={{
                flex: data.visit_status_breakdown.pending / totalStatus,
                backgroundColor: theme.colors.borderStrong,
              }}
            />
          </View>
          <View style={styles.legendCol}>
            <StatusLegend
              color={theme.colors.success}
              label="Completed"
              value={data.visit_status_breakdown.completed}
            />
            <StatusLegend
              color={theme.colors.warning}
              label="In progress"
              value={data.visit_status_breakdown.in_progress}
            />
            <StatusLegend
              color={theme.colors.borderStrong}
              label="Pending"
              value={data.visit_status_breakdown.pending}
            />
          </View>
        </View>

        {/* Top salesmen */}
        <View style={styles.chartCard} testID="dashboard-top-salesmen">
          <View style={styles.chartHeader}>
            <View>
              <Text style={styles.chartTitle}>Top salesmen</Text>
              <Text style={styles.chartSub}>By revenue · {data.range_days} days</Text>
            </View>
          </View>
          {data.top_salesmen.length === 0 ? (
            <View style={styles.emptyRow}>
              <Feather name="users" size={22} color={theme.colors.muted} />
              <Text style={styles.emptyText}>No sales activity yet.</Text>
            </View>
          ) : (
            data.top_salesmen.map((s, i) => (
              <View key={s.id} style={styles.leaderRow} testID={`dashboard-salesman-${i}`}>
                <View style={styles.rankBadge}>
                  <Text style={styles.rankText}>{i + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.leaderName} numberOfLines={1}>
                    {s.name}
                  </Text>
                  <Text style={styles.leaderSub} numberOfLines={1}>
                    {s.orders} orders · {s.visits} visits
                  </Text>
                </View>
                <Text style={styles.leaderValue}>{inr(s.revenue)}</Text>
              </View>
            ))
          )}
        </View>

        {/* Team footprint */}
        <View style={styles.footprintGrid}>
          <MiniStat icon="users" label="Salesmen" value={k.total_salesmen} />
          <MiniStat icon="briefcase" label="Managers" value={k.total_managers} />
          <MiniStat icon="shopping-bag" label="Retailers" value={k.total_dealers} />
          <MiniStat icon="package" label="Products" value={k.total_products} />
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'success' | 'warning' | 'muted';
}) {
  const color =
    tone === 'success'
      ? theme.colors.success
      : tone === 'warning'
      ? theme.colors.warning
      : theme.colors.muted;
  return (
    <View style={styles.heroStat}>
      <View style={[styles.heroDot, { backgroundColor: color }]} />
      <View>
        <Text style={styles.heroStatValue}>{value}</Text>
        <Text style={styles.heroStatLabel}>{label}</Text>
      </View>
    </View>
  );
}

function KpiCard({
  icon,
  label,
  value,
  tone,
  testID,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
  tone: 'brand' | 'accent' | 'success' | 'warning';
  testID?: string;
}) {
  const bg =
    tone === 'brand'
      ? theme.colors.brandTertiary
      : tone === 'accent'
      ? theme.colors.accentSoft
      : tone === 'success'
      ? theme.colors.successSoft
      : theme.colors.warningSoft;
  const fg =
    tone === 'brand'
      ? theme.colors.brandPrimary
      : tone === 'accent'
      ? theme.colors.accent
      : tone === 'success'
      ? theme.colors.success
      : theme.colors.warning;
  return (
    <View style={styles.kpiCard} testID={testID}>
      <View style={[styles.kpiIcon, { backgroundColor: bg }]}>
        <Feather name={icon} size={16} color={fg} />
      </View>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDotSm, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function StatusLegend({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: number;
}) {
  return (
    <View style={styles.statusLegend}>
      <View style={[styles.legendDotSm, { backgroundColor: color }]} />
      <Text style={styles.statusLabel}>{label}</Text>
      <Text style={styles.statusValue}>{value}</Text>
    </View>
  );
}

function MiniStat({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: number;
}) {
  return (
    <View style={styles.miniStat}>
      <Feather name={icon} size={16} color={theme.colors.brandPrimary} />
      <Text style={styles.miniValue}>{value}</Text>
      <Text style={styles.miniLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: 120,
  },
  heroCard: {
    backgroundColor: theme.colors.brandPrimary,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    gap: theme.spacing.lg,
    ...theme.shadow.md,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  heroLabel: {
    fontSize: theme.font.sm,
    color: '#C5D5C7',
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  heroValue: {
    fontSize: 32,
    fontWeight: '800',
    color: theme.colors.onBrandPrimary,
    marginTop: 4,
  },
  heroSub: { fontSize: theme.font.base, color: '#DFE9E1', marginTop: 4 },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
    paddingTop: theme.spacing.lg,
  },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroDot: { width: 10, height: 10, borderRadius: 5 },
  heroStatValue: {
    fontSize: theme.font.xl,
    fontWeight: '700',
    color: theme.colors.onBrandPrimary,
  },
  heroStatLabel: { fontSize: 11, color: '#C5D5C7', fontWeight: '600' },

  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  actionCard: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    ...theme.shadow.sm,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  actionValue: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '700',
    marginTop: 2,
  },
  badgeDot: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: theme.colors.warning,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDotText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  sectionTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  rangeChips: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.pill,
    padding: 4,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rangeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    flexShrink: 0,
  },
  rangeChipActive: { backgroundColor: theme.colors.brandPrimary },
  rangeChipText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  rangeChipTextActive: { color: theme.colors.onBrandPrimary },
  cityChipsRow: {
    gap: 8,
    paddingHorizontal: 2,
    paddingVertical: 4,
  },
  cityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexShrink: 0,
  },
  cityChipActive: {
    backgroundColor: theme.colors.brandPrimary,
    borderColor: theme.colors.brandPrimary,
  },
  cityChipText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  cityChipTextActive: { color: theme.colors.onBrandPrimary },

  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  kpiCard: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    gap: 8,
    ...theme.shadow.sm,
  },
  kpiIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiValue: {
    fontSize: theme.font.xl,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  kpiLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },

  chartCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    ...theme.shadow.sm,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chartTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  chartSub: { fontSize: theme.font.sm, color: theme.colors.muted, marginTop: 2 },
  softBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  softBadgeText: { fontSize: 11, fontWeight: '700' },
  chartArea: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 150,
    paddingTop: theme.spacing.sm,
    gap: 4,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  barTrack: { justifyContent: 'flex-end', alignItems: 'center', height: 120 },
  bar: {
    width: 14,
    borderRadius: 8,
    backgroundColor: theme.colors.brandPrimary,
    minHeight: 6,
  },
  groupedBars: {
    height: 120,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
  },
  barGrouped: { width: 10, borderRadius: 6, minHeight: 4 },
  barLabel: { fontSize: 10, color: theme.colors.muted, fontWeight: '600' },
  legendRow: { flexDirection: 'row', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDotSm: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: theme.colors.muted, fontWeight: '600' },

  stackedBar: {
    flexDirection: 'row',
    height: 14,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: theme.colors.divider,
  },
  legendCol: { gap: 8 },
  statusLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusLabel: { flex: 1, fontSize: theme.font.base, color: theme.colors.onSurface, fontWeight: '600' },
  statusValue: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '700',
  },

  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    fontSize: theme.font.sm,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },
  leaderName: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  leaderSub: { fontSize: 11, color: theme.colors.muted, marginTop: 2 },
  leaderValue: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  emptyText: { color: theme.colors.muted, fontSize: theme.font.base },

  footprintGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  miniStat: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: 4,
    ...theme.shadow.sm,
  },
  miniValue: {
    fontSize: theme.font.xl,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  miniLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});
