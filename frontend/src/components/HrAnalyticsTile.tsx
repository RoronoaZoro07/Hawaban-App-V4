import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { api } from '@/src/api';

interface Analytics {
  month_start: string;
  month_end: string;
  leaves_by_type: { leave_type_name: string; days: number }[];
  top_late: { salesman_id: string; name: string; late_count: number }[];
  total_leave_days: number;
  total_pending: number;
}

export default function HrAnalyticsTile({ cityId }: { cityId?: string | null }) {
  const router = useRouter();
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.hrAnalyticsSummary(cityId || undefined);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [cityId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) return null;

  const monthLabel = new Date(data.month_start + 'T00:00:00Z').toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const maxDays = Math.max(1, ...data.leaves_by_type.map((r) => r.days));
  const maxLate = Math.max(1, ...data.top_late.map((r) => r.late_count));

  return (
    <View style={styles.card} testID="hr-analytics-tile">
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Feather name="trending-up" size={16} color={theme.colors.brandPrimary} />
            <Text style={styles.title}>HR Insights</Text>
          </View>
          <Text style={styles.subtitle}>{monthLabel}</Text>
        </View>
        {data.total_pending > 0 ? (
          <TouchableOpacity
            style={styles.pendingBadge}
            onPress={() => router.push('/hr/pending-approvals')}
            testID="hr-analytics-pending"
          >
            <Feather name="clock" size={12} color="#FFFFFF" />
            <Text style={styles.pendingText}>{data.total_pending} pending</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.statsRow}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{data.total_leave_days}</Text>
          <Text style={styles.statLabel}>Leave days</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.stat}>
          <Text style={styles.statValue}>{data.leaves_by_type.length}</Text>
          <Text style={styles.statLabel}>Leave types used</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.stat}>
          <Text style={[styles.statValue, styles.statLate]}>
            {data.top_late.reduce((a, b) => a + b.late_count, 0)}
          </Text>
          <Text style={styles.statLabel}>Late arrivals</Text>
        </View>
      </View>

      {data.leaves_by_type.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Leaves by type</Text>
          {data.leaves_by_type.slice(0, 4).map((row) => {
            const pct = Math.max(6, Math.round((row.days / maxDays) * 100));
            return (
              <View key={row.leave_type_name} style={styles.chartRow}>
                <Text style={styles.chartLabel} numberOfLines={1}>
                  {row.leave_type_name}
                </Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${pct}%` }]} />
                </View>
                <Text style={styles.chartValue}>{row.days}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {data.top_late.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Top late arrivals</Text>
          {data.top_late.slice(0, 3).map((row) => {
            const pct = Math.max(6, Math.round((row.late_count / maxLate) * 100));
            return (
              <View key={row.salesman_id} style={styles.chartRow}>
                <Text style={styles.chartLabel} numberOfLines={1}>
                  {row.name || 'Unknown'}
                </Text>
                <View style={styles.barTrack}>
                  <View
                    style={[styles.barFill, styles.barFillLate, { width: `${pct}%` }]}
                  />
                </View>
                <Text style={styles.chartValue}>{row.late_count}×</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {data.leaves_by_type.length === 0 && data.top_late.length === 0 ? (
        <Text style={styles.emptyNote}>
          No leave activity or late arrivals recorded this month.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: theme.colors.onSurface,
    letterSpacing: 0.2,
  },
  subtitle: {
    color: theme.colors.muted,
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.warning,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  pendingText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    padding: 12,
    marginBottom: 14,
  },
  stat: { flex: 1, alignItems: 'center' },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },
  statLate: { color: theme.colors.warning },
  statLabel: { fontSize: 11, color: theme.colors.muted, marginTop: 2, fontWeight: '600' },
  divider: { width: 1, backgroundColor: theme.colors.divider },
  section: { marginTop: 4 },
  sectionTitle: {
    fontSize: 12,
    color: theme.colors.muted,
    fontWeight: '800',
    letterSpacing: 0.4,
    marginBottom: 8,
    marginTop: 4,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  chartLabel: {
    width: 96,
    fontSize: 13,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.divider,
    overflow: 'hidden',
  },
  barFill: { height: '100%', backgroundColor: theme.colors.brandPrimary },
  barFillLate: { backgroundColor: theme.colors.warning },
  chartValue: {
    width: 36,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  emptyNote: {
    color: theme.colors.muted,
    fontSize: 13,
    marginTop: 4,
  },
});
