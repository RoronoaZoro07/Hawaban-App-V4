import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/src/auth';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import ClockCard from '@/src/components/ClockCard';
import OnLeaveTodayBoard from '@/src/components/OnLeaveTodayBoard';
import { showToast } from '@/src/components/Toast';

interface Visit {
  id: string;
  dealer_id: string;
  dealer_name: string;
  date: string;
  status: string;
  is_future?: boolean;
  check_in_at?: string | null;
  check_out_at?: string | null;
  photo_count: number;
}

interface TimelineItem {
  type: 'check_in' | 'check_out' | 'order' | 'payment';
  ts: string;
  title: string;
  sub?: string;
  visit_id?: string;
}

interface TargetProgress {
  monthly_visits_target?: number | null;
  monthly_visits_done: number;
  monthly_visits_pct?: number | null;
  monthly_revenue_target?: number | null;
  monthly_revenue_done: number;
  monthly_revenue_pct?: number | null;
  monthly_product_units_target?: number | null;
  monthly_product_units_done: number;
  monthly_product_units_pct?: number | null;
  monthly_retailers_added_target?: number | null;
  monthly_retailers_added_done: number;
  monthly_retailers_added_pct?: number | null;
  target_product_id?: string | null;
  target_product_name?: string | null;
}

interface Metrics {
  today: string;
  kpis: {
    today_assigned: number;
    today_done: number;
    today_pending: number;
    week_visits: number;
    week_done: number;
    week_pending: number;
    revenue_today: number;
    collected_today: number;
    revenue_week: number;
    collected_week: number;
    daily_target: number;
    completion_pct: number;
    upcoming_count: number;
  };
  targets?: TargetProgress;
  timeline: TimelineItem[];
  upcoming: Visit[];
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function formatTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function formatDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}
function inr(n: number): string {
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${Math.round(n)}`;
}
function relativeTime(iso: string): string {
  const now = Date.now();
  const t = new Date(iso).getTime();
  const diff = Math.max(0, now - t);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function SalesmanHomeScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [visits, setVisits] = useState<Visit[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, m] = await Promise.all([
        api.listVisits({ date: todayISO() }),
        api.salesmanMetrics(7).catch(() => null),
      ]);
      setVisits(list as Visit[]);
      if (m) setMetrics(m as Metrics);
    } catch (e: any) {
      showToast(e.message || 'Failed to load home', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const statusColor = (s: string) =>
    s === 'visited' ? theme.colors.success : s === 'in_progress' ? theme.colors.warning : theme.colors.info;
  const statusLabel = (s: string) => (s === 'visited' ? 'Visited' : s === 'in_progress' ? 'In progress' : 'Pending');

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  })();

  const timelineIcon = (t: TimelineItem['type']): keyof typeof Feather.glyphMap => {
    if (t === 'check_in') return 'log-in';
    if (t === 'check_out') return 'check-circle';
    if (t === 'order') return 'shopping-cart';
    return 'credit-card';
  };
  const timelineColor = (t: TimelineItem['type']): string => {
    if (t === 'check_in') return theme.colors.info;
    if (t === 'check_out') return theme.colors.success;
    if (t === 'order') return theme.colors.brandPrimary;
    return theme.colors.accent;
  };

  if (loading) {
    return (
      <SafeAreaView edges={['top']} style={styles.root}>
        <ScreenHeader title="Hi there" subtitle="Loading your day…" showBell />
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      </SafeAreaView>
    );
  }

  const k = metrics?.kpis;
  const completionPct = k?.completion_pct ?? 0;

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title={`${greeting}${user?.name ? ',' : ''}`}
        subtitle={user?.name ? user.name : "Here's your day at a glance"}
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
        {/* Clock in / out card */}
        <ClockCard />

        {/* On Leave Today */}
        <OnLeaveTodayBoard />

        {/* Performance hero */}
        <View style={styles.heroCard} testID="salesman-hero-card">
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLabel}>Today's target</Text>
              <Text style={styles.heroValue}>
                {k?.today_done ?? 0}
                <Text style={styles.heroValueDim}>/{k?.daily_target ?? 5}</Text>
              </Text>
              <Text style={styles.heroSub}>
                {completionPct >= 100
                  ? "You've smashed today's target!"
                  : `${completionPct}% of goal · ${k?.today_pending ?? 0} pending`}
              </Text>
            </View>
            <View style={styles.heroBadge}>
              <Feather name="target" size={22} color={theme.colors.onBrandPrimary} />
            </View>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.min(100, completionPct)}%` }]} />
          </View>
          <View style={styles.heroStatsRow}>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{k?.week_done ?? 0}</Text>
              <Text style={styles.heroStatLabel}>This week</Text>
            </View>
            <View style={styles.heroSeparator} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{inr(k?.revenue_today ?? 0)}</Text>
              <Text style={styles.heroStatLabel}>Booked today</Text>
            </View>
            <View style={styles.heroSeparator} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{inr(k?.collected_today ?? 0)}</Text>
              <Text style={styles.heroStatLabel}>Collected</Text>
            </View>
          </View>
        </View>

        {/* Weekly performance mini cards */}
        <View style={styles.miniGrid}>
          <MiniStat
            icon="trending-up"
            label="Revenue · 7D"
            value={inr(k?.revenue_week ?? 0)}
            tone="brand"
            testID="salesman-metric-revenue-week"
          />
          <MiniStat
            icon="check-circle"
            label="Visits done · 7D"
            value={String(k?.week_done ?? 0)}
            tone="success"
            testID="salesman-metric-visits-week"
          />
          <MiniStat
            icon="dollar-sign"
            label="Collected · 7D"
            value={inr(k?.collected_week ?? 0)}
            tone="accent"
            testID="salesman-metric-collected-week"
          />
          <MiniStat
            icon="calendar"
            label="Upcoming"
            value={String(k?.upcoming_count ?? 0)}
            tone="warning"
            testID="salesman-metric-upcoming"
          />
        </View>

        {/* Monthly targets */}
        {metrics && metrics.targets && (
          (metrics.targets.monthly_visits_target != null) ||
          (metrics.targets.monthly_revenue_target != null) ||
          (metrics.targets.monthly_product_units_target != null) ||
          (metrics.targets.monthly_retailers_added_target != null)
        ) ? (
          <View style={styles.targetCard} testID="salesman-targets-card">
            <View style={styles.targetHeader}>
              <View style={styles.targetIcon}>
                <Feather name="target" size={16} color={theme.colors.brandPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.targetTitle}>Month-to-date targets</Text>
                <Text style={styles.targetSub}>Progress vs. what your manager set</Text>
              </View>
            </View>
            {metrics.targets.monthly_visits_target != null ? (
              <TargetBar
                label="Visits"
                done={metrics.targets.monthly_visits_done}
                target={metrics.targets.monthly_visits_target}
                pct={metrics.targets.monthly_visits_pct ?? 0}
                color={theme.colors.brandPrimary}
                testID="target-visits-bar"
              />
            ) : null}
            {metrics.targets.monthly_revenue_target != null ? (
              <TargetBar
                label="Sales"
                done={metrics.targets.monthly_revenue_done}
                target={metrics.targets.monthly_revenue_target}
                pct={metrics.targets.monthly_revenue_pct ?? 0}
                color={theme.colors.accent}
                money
                testID="target-revenue-bar"
              />
            ) : null}
            {metrics.targets.monthly_product_units_target != null ? (
              <TargetBar
                label={metrics.targets.target_product_name || 'Product units'}
                done={metrics.targets.monthly_product_units_done}
                target={metrics.targets.monthly_product_units_target}
                pct={metrics.targets.monthly_product_units_pct ?? 0}
                color={theme.colors.warning}
                unitSuffix=" units"
                testID="target-product-bar"
              />
            ) : null}
            {metrics.targets.monthly_retailers_added_target != null ? (
              <TargetBar
                label="Retailers added"
                done={metrics.targets.monthly_retailers_added_done}
                target={metrics.targets.monthly_retailers_added_target}
                pct={metrics.targets.monthly_retailers_added_pct ?? 0}
                color={theme.colors.success}
                testID="target-retailers-bar"
              />
            ) : null}
          </View>
        ) : null}

        {/* Today's visits */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Today's plan</Text>
          <Text style={styles.sectionSub}>{visits.length} assigned</Text>
        </View>

        {visits.length === 0 ? (
          <View style={styles.emptyWrap} testID="salesman-today-empty">
            <View style={styles.iconRing}>
              <Feather name="map" size={30} color={theme.colors.brandPrimary} />
            </View>
            <Text style={styles.emptyTitle}>Nothing scheduled today</Text>
            <Text style={styles.emptySub}>
              When your manager assigns visits, they'll show up right here.
            </Text>
          </View>
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            {visits.map((item) => {
              const color = statusColor(item.status);
              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.card}
                  onPress={() => router.push(`/visit/${item.id}`)}
                  activeOpacity={0.9}
                  testID={`visit-open-${item.dealer_name}`}
                >
                  <View style={[styles.cardDot, { backgroundColor: color }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{item.dealer_name}</Text>
                    <View style={styles.metaRow}>
                      <View style={[styles.statusPill, { backgroundColor: `${color}18` }]}>
                        <Text style={[styles.statusText, { color }]}>{statusLabel(item.status)}</Text>
                      </View>
                      {item.check_in_at ? (
                        <View style={styles.meta}>
                          <Feather name="log-in" size={12} color={theme.colors.muted} />
                          <Text style={styles.metaText}>In {formatTime(item.check_in_at)}</Text>
                        </View>
                      ) : null}
                      {item.photo_count > 0 ? (
                        <View style={styles.meta}>
                          <Feather name="camera" size={12} color={theme.colors.muted} />
                          <Text style={styles.metaText}>{item.photo_count}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  <Feather name="chevron-right" size={20} color={theme.colors.muted} />
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Upcoming visits (future) */}
        {metrics && metrics.upcoming && metrics.upcoming.length > 0 ? (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Upcoming</Text>
              <Text style={styles.sectionSub}>Read-only until date</Text>
            </View>
            <View style={{ gap: theme.spacing.sm }}>
              {metrics.upcoming.map((v) => (
                <TouchableOpacity
                  key={v.id}
                  style={[styles.card, styles.cardLocked]}
                  onPress={() => router.push(`/visit/${v.id}`)}
                  activeOpacity={0.9}
                  testID={`upcoming-visit-${v.dealer_name}`}
                >
                  <View style={styles.lockIconWrap}>
                    <Feather name="lock" size={16} color={theme.colors.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{v.dealer_name}</Text>
                    <Text style={styles.lockedSub}>
                      {formatDate(v.date)} · Unlocks that day
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={20} color={theme.colors.muted} />
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}

        {/* Activity timeline */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent activity</Text>
          <Text style={styles.sectionSub}>Last 7 days</Text>
        </View>
        <View style={styles.timelineCard} testID="salesman-timeline">
          {metrics && metrics.timeline && metrics.timeline.length > 0 ? (
            metrics.timeline.map((t, i) => (
              <View key={i} style={styles.timelineRow}>
                <View style={styles.timelineIconCol}>
                  <View style={[styles.timelineDot, { backgroundColor: `${timelineColor(t.type)}22` }]}>
                    <Feather name={timelineIcon(t.type)} size={14} color={timelineColor(t.type)} />
                  </View>
                  {i < metrics.timeline.length - 1 ? <View style={styles.timelineLine} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: 12 }}>
                  <Text style={styles.timelineTitle}>{t.title}</Text>
                  <Text style={styles.timelineSub}>
                    {t.sub ? `${t.sub} · ` : ''}
                    {t.ts ? relativeTime(t.ts) : ''}
                  </Text>
                </View>
              </View>
            ))
          ) : (
            <View style={styles.emptyRow}>
              <Feather name="activity" size={18} color={theme.colors.muted} />
              <Text style={styles.emptyRowText}>No activity yet. Get out there!</Text>
            </View>
          )}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function TargetBar({
  label,
  done,
  target,
  pct,
  color,
  money,
  unitSuffix,
  testID,
}: {
  label: string;
  done: number;
  target: number;
  pct: number;
  color: string;
  money?: boolean;
  unitSuffix?: string;
  testID?: string;
}) {
  const fmt = (n: number) => (money ? inr(n) : `${Math.round(n)}${unitSuffix || ''}`);
  return (
    <View style={styles.targetBarRow} testID={testID}>
      <View style={styles.targetBarTop}>
        <Text style={styles.targetBarLabel} numberOfLines={1}>{label}</Text>
        <Text style={styles.targetBarValue}>
          {fmt(done)} <Text style={styles.targetBarValueDim}>/ {fmt(target)}</Text>
        </Text>
      </View>
      <View style={styles.targetTrack}>
        <View
          style={[
            styles.targetFill,
            { width: `${Math.min(100, Math.max(0, pct))}%`, backgroundColor: color },
          ]}
        />
      </View>
      <Text style={[styles.targetPct, { color }]}>{Math.min(100, Math.round(pct))}% of target</Text>
    </View>
  );
}

function MiniStat({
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
    <View style={styles.miniCard} testID={testID}>
      <View style={[styles.miniIcon, { backgroundColor: bg }]}>
        <Feather name={icon} size={16} color={fg} />
      </View>
      <Text style={styles.miniValue}>{value}</Text>
      <Text style={styles.miniLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: 140,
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
    fontSize: 40,
    fontWeight: '800',
    color: theme.colors.onBrandPrimary,
    marginTop: 4,
  },
  heroValueDim: {
    fontSize: 22,
    color: '#C5D5C7',
    fontWeight: '700',
  },
  heroSub: { fontSize: theme.font.base, color: '#DFE9E1', marginTop: 4 },
  heroBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: theme.colors.accent,
    borderRadius: 3,
  },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroStat: { flex: 1 },
  heroStatValue: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: theme.colors.onBrandPrimary,
  },
  heroStatLabel: {
    fontSize: 11,
    color: '#C5D5C7',
    fontWeight: '600',
    marginTop: 2,
  },
  heroSeparator: {
    width: 1,
    height: 32,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginHorizontal: 4,
  },

  miniGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  miniCard: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: 6,
    ...theme.shadow.sm,
  },
  miniIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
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

  targetCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow.sm,
  },
  targetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  targetIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  targetSub: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 2,
  },
  targetBarRow: {
    gap: 6,
  },
  targetBarTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  targetBarLabel: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.onSurface,
    flex: 1,
  },
  targetBarValue: {
    fontSize: theme.font.sm,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  targetBarValueDim: {
    color: theme.colors.muted,
    fontWeight: '600',
  },
  targetTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.divider,
    overflow: 'hidden',
  },
  targetFill: {
    height: '100%',
    borderRadius: 4,
  },
  targetPct: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: -6,
  },
  sectionTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  sectionSub: { fontSize: theme.font.sm, color: theme.colors.muted, fontWeight: '600' },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  cardDot: { width: 10, height: 10, borderRadius: 5 },
  cardTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  statusText: { fontSize: theme.font.sm, fontWeight: '700' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: theme.font.sm, color: theme.colors.muted },

  cardLocked: {
    backgroundColor: theme.colors.accentSoft,
    borderColor: theme.colors.accent,
    borderStyle: 'dashed',
  },
  lockIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedSub: {
    fontSize: theme.font.sm,
    color: theme.colors.accent,
    fontWeight: '600',
    marginTop: 2,
  },

  timelineCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  timelineIconCol: { alignItems: 'center', width: 28 },
  timelineDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineLine: {
    width: 2,
    flex: 1,
    backgroundColor: theme.colors.divider,
    marginTop: 4,
    minHeight: 12,
  },
  timelineTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  timelineSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  emptyRowText: { fontSize: theme.font.base, color: theme.colors.muted },

  emptyWrap: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
  },
  iconRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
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
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
    paddingHorizontal: theme.spacing.md,
  },
});
