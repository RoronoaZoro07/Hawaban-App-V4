import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';

interface Row {
  date: string;
  weekday?: number | null;
  status: string;
  schedule_start?: string;
  schedule_end?: string;
  shift_id?: string;
  clock_in_at?: string;
  clock_out_at?: string;
  late_by_hhmmss?: string | null;
  gross_seconds?: number;
  leave_type?: string;
  partial_period?: string | null;
}

const RANGES = [
  { label: 'Last 7 Days', days: 7 },
  { label: 'Last 30 Days', days: 30 },
  { label: 'Last 60 Days', days: 60 },
];

function fmtTime(iso?: string | null, tzOffsetMin: number = 330): string {
  if (!iso) return '--';
  try {
    const d = new Date(iso);
    const local = new Date(d.getTime() + tzOffsetMin * 60000);
    const h = local.getUTCHours();
    const m = local.getUTCMinutes();
    const ampm = h >= 12 ? 'PM' : 'AM';
    const hh = ((h + 11) % 12) + 1;
    return `${String(hh).padStart(2, '0')} : ${String(m).padStart(2, '0')} ${ampm}`;
  } catch {
    return '--';
  }
}

function fmtDateLong(iso: string): string {
  try {
    const d = new Date(iso + 'T00:00:00Z');
    const day = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const rest = d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return `${day}, ${rest}`;
  } catch {
    return iso;
  }
}

function fmtGross(s?: number): string {
  const secs = Math.max(0, s || 0);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h}h ${m}m`;
}

export default function LogsShiftsScreen() {
  const router = useRouter();
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<Row[]>([]);
  const [tzOffset, setTzOffset] = useState(330);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.hrShiftLogs({ days });
      setRows(res.rows || []);
      const tz = Number(res.schedule?.timezone_offset_minutes);
      if (!isNaN(tz)) setTzOffset(tz);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="logs-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Logs and shifts</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Text style={styles.rangeLabel}>
          {RANGES.find((r) => r.days === days)?.label || `Last ${days} Days`}
        </Text>
        <View style={styles.rangeRow}>
          {RANGES.map((r) => {
            const active = r.days === days;
            return (
              <TouchableOpacity
                key={r.days}
                style={[styles.rangeChip, active && styles.rangeChipActive]}
                onPress={() => setDays(r.days)}
                testID={`logs-range-${r.days}`}
              >
                <Text style={[styles.rangeChipText, active && styles.rangeChipTextActive]}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator color="#FFFFFF" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor="#FFFFFF"
            />
          }
        >
          {rows.length === 0 ? (
            <Text style={styles.empty}>No records yet for this range.</Text>
          ) : (
            rows.map((r) => (
              <View key={r.date} style={styles.card} testID={`logs-row-${r.date}`}>
                <Text style={styles.cardDate}>{fmtDateLong(r.date)}</Text>
                {r.status === 'SWIPES_MISSING' ? (
                  <View style={[styles.badge, styles.badgeError]}>
                    <Text style={styles.badgeErrText}>SWIPE(S) MISSING</Text>
                  </View>
                ) : null}

                {r.status === 'WEEK_OFF' ? (
                  <View style={styles.line}>
                    <View style={[styles.pill, styles.pillWeekOff]}>
                      <Text style={styles.pillWeekOffText}>Week Off</Text>
                    </View>
                  </View>
                ) : r.status === 'ON_LEAVE' ? (
                  <View style={styles.line}>
                    <View style={[styles.pill, styles.pillLeave]}>
                      <Text style={styles.pillLeaveText}>
                        On Leave
                        {r.partial_period ? ` (${r.partial_period === 'first_half' ? 'AM' : 'PM'})` : ''}
                      </Text>
                    </View>
                  </View>
                ) : r.status === 'NO_RECORD' ? (
                  <View style={styles.line}>
                    <Text style={styles.noRecord}>No shift record</Text>
                  </View>
                ) : (
                  <>
                    <View style={styles.shiftLine}>
                      <Text style={styles.shiftHead}>
                        {r.schedule_start} AM - {r.schedule_end} PM
                      </Text>
                      {r.status === 'LATE' ? (
                        <View style={[styles.pill, styles.pillLate]}>
                          <Text style={styles.pillLateText}>{r.late_by_hhmmss} LATE</Text>
                        </View>
                      ) : (
                        <View style={[styles.pill, styles.pillOntime]}>
                          <Text style={styles.pillOntimeText}>ON TIME</Text>
                        </View>
                      )}
                    </View>
                    <View style={styles.times}>
                      <View style={styles.timeLeft}>
                        <Feather name="arrow-down-left" size={14} color="#10B981" />
                        <Text style={styles.timeText}>{fmtTime(r.clock_in_at, tzOffset)}</Text>
                      </View>
                      <View style={styles.timeRight}>
                        <Feather name="arrow-up-right" size={14} color="#F87171" />
                        <Text style={styles.timeText}>
                          {r.clock_out_at ? fmtTime(r.clock_out_at, tzOffset) : 'MISSING'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.gross}>Gross hours: {fmtGross(r.gross_seconds)}</Text>
                  </>
                )}
              </View>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1220' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: theme.font.xl,
    fontWeight: '700',
    textAlign: 'center',
  },
  rangeLabel: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', marginBottom: 8 },
  rangeRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  rangeChip: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: theme.radius.pill,
    backgroundColor: '#1E293B',
    justifyContent: 'center',
  },
  rangeChipActive: { backgroundColor: 'rgba(139,92,246,0.15)', borderWidth: 1, borderColor: '#A78BFA' },
  rangeChipText: { color: '#94A3B8', fontSize: 12, fontWeight: '700' },
  rangeChipTextActive: { color: '#A78BFA' },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  empty: { color: '#94A3B8', textAlign: 'center', marginTop: 32 },
  card: {
    backgroundColor: '#0F172A',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 14,
    marginBottom: 12,
  },
  cardDate: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginBottom: 6 },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    marginTop: 4,
    marginBottom: 8,
  },
  badgeError: { backgroundColor: 'rgba(220,38,38,0.15)' },
  badgeErrText: { color: '#F87171', fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  line: { paddingTop: 4 },
  shiftLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  shiftHead: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  pill: {
    paddingHorizontal: 10,
    height: 24,
    borderRadius: theme.radius.pill,
    justifyContent: 'center',
  },
  pillOntime: { backgroundColor: 'rgba(16,185,129,0.15)' },
  pillOntimeText: { color: '#10B981', fontSize: 11, fontWeight: '800' },
  pillLate: { backgroundColor: 'rgba(245,158,11,0.15)' },
  pillLateText: { color: '#F59E0B', fontSize: 11, fontWeight: '800' },
  pillWeekOff: { backgroundColor: 'rgba(139,92,246,0.15)' },
  pillWeekOffText: { color: '#A78BFA', fontSize: 11, fontWeight: '800' },
  pillLeave: { backgroundColor: 'rgba(56,189,248,0.15)' },
  pillLeaveText: { color: '#38BDF8', fontSize: 11, fontWeight: '800' },
  times: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  timeLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timeRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timeText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  gross: { color: '#94A3B8', fontSize: 12, marginTop: 6 },
  noRecord: { color: '#64748B', fontSize: 13 },
});
