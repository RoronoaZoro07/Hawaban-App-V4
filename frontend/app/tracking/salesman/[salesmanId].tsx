import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { EmptyState } from '@/src/components/EmptyState';
import LeafletMap from '@/src/components/LeafletMap';

interface Shift {
  id: string;
  salesman_id: string;
  salesman_name: string;
  status: 'active' | 'ended';
  date: string;
  clock_in_at?: string;
  clock_in_lat?: number;
  clock_in_lng?: number;
  clock_out_at?: string;
  clock_out_lat?: number;
  clock_out_lng?: number;
  last_lat?: number;
  last_lng?: number;
  total_pings?: number;
  distance_m?: number;
}

function fmtTime(iso?: string | null): string {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
}

function fmtDate(iso?: string | null): string {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }); } catch { return iso; }
}

function fmtDuration(fromIso?: string, toIso?: string): string {
  if (!fromIso) return '—';
  const from = new Date(fromIso).getTime();
  const to = toIso ? new Date(toIso).getTime() : Date.now();
  const sec = Math.max(0, Math.floor((to - from) / 1000));
  const hh = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  return `${hh}h ${String(mm).padStart(2, '0')}m`;
}

export default function SalesmanShiftHistoryScreen() {
  const params = useLocalSearchParams<{ salesmanId: string }>();
  const router = useRouter();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [name, setName] = useState('');

  const load = useCallback(async () => {
    if (!params.salesmanId) return;
    try {
      const r = await api.trackingListShifts(String(params.salesmanId), { limit: 60 });
      const rows = r.rows || [];
      setShifts(rows);
      if (rows.length > 0) setName(rows[0].salesman_name || '');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [params.salesmanId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = shifts.find((s) => s.status === 'active');
  const ended = shifts.filter((s) => s.status !== 'active');

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="history-detail-back">
          <Feather name="arrow-left" size={22} color={theme.colors.onSurface} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{name || 'Salesman timeline'}</Text>
          <Text style={styles.subtitle}>{shifts.length} shift{shifts.length === 1 ? '' : 's'} on record</Text>
        </View>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={theme.colors.brandPrimary} />}
        >
          {active && (
            <View style={styles.activeCard} testID="history-active-shift">
              <View style={styles.activeRow}>
                <View style={styles.livePulse} />
                <Text style={styles.activeLabel}>ON THE CLOCK NOW</Text>
              </View>
              <Text style={styles.activeTitle}>Started at {fmtTime(active.clock_in_at)} · {fmtDuration(active.clock_in_at, undefined)}</Text>
              <TouchableOpacity
                style={styles.viewBtn}
                activeOpacity={0.85}
                onPress={() => router.push(`/tracking/${active.id}` as any)}
                testID={`history-open-active-${active.id}`}
              >
                <Feather name="map" size={16} color="#fff" />
                <Text style={styles.viewBtnLabel}>View live map</Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={styles.sectionTitle}>Past shifts</Text>
          {ended.length === 0 ? (
            <EmptyState icon="clock" title="No past shifts" body="This salesman hasn&apos;t clocked out on any completed day yet." />
          ) : (
            ended.map((s) => (
              <TouchableOpacity
                key={s.id}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() => router.push(`/tracking/${s.id}` as any)}
                testID={`history-shift-${s.id}`}
              >
                <View style={styles.cardHead}>
                  <Text style={styles.cardDate}>{fmtDate(s.clock_in_at)}</Text>
                  <Text style={styles.cardDuration}>{fmtDuration(s.clock_in_at, s.clock_out_at)}</Text>
                </View>
                <View style={styles.miniMap}>
                  <LeafletMap
                    height={140}
                    markers={[
                      ...(s.clock_in_lat != null && s.clock_in_lng != null
                        ? [{ lat: s.clock_in_lat, lng: s.clock_in_lng, color: '#059669' }]
                        : []),
                      ...(s.clock_out_lat != null && s.clock_out_lng != null
                        ? [{ lat: s.clock_out_lat, lng: s.clock_out_lng, color: '#DC2626' }]
                        : []),
                    ]}
                    path={
                      s.clock_in_lat != null && s.clock_out_lat != null
                        ? [
                          { lat: s.clock_in_lat, lng: s.clock_in_lng as number },
                          { lat: s.clock_out_lat, lng: s.clock_out_lng as number },
                        ]
                        : []
                    }
                  />
                </View>
                <View style={styles.cardFoot}>
                  <View style={styles.footItem}><Feather name="clock" size={12} color={theme.colors.muted} /><Text style={styles.footText}>{fmtTime(s.clock_in_at)} → {fmtTime(s.clock_out_at)}</Text></View>
                  <View style={styles.footItem}><Feather name="navigation" size={12} color={theme.colors.muted} /><Text style={styles.footText}>{((s.distance_m || 0) / 1000).toFixed(2)} km</Text></View>
                  <View style={styles.footItem}><Feather name="map-pin" size={12} color={theme.colors.muted} /><Text style={styles.footText}>{s.total_pings || 0} pings</Text></View>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.divider,
  },
  backBtn: { padding: 8, marginRight: 4 },
  title: { fontSize: 16, fontWeight: '800', color: theme.colors.onSurface },
  subtitle: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  activeCard: {
    backgroundColor: theme.colors.brandPrimary, borderRadius: 16, padding: 14, marginBottom: 12,
  },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  livePulse: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#4ADE80' },
  activeLabel: { color: '#E4EDE7', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  activeTitle: { color: '#fff', fontSize: 15, fontWeight: '700', marginBottom: 10 },
  viewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: '#0F2412', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 14,
  },
  viewBtnLabel: { color: '#fff', fontSize: 13, fontWeight: '800' },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.muted, marginTop: 8, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: {
    backgroundColor: theme.colors.surface, borderRadius: 16,
    borderWidth: 1, borderColor: theme.colors.divider, marginBottom: 12, overflow: 'hidden',
  },
  cardHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 12,
  },
  cardDate: { fontSize: 15, fontWeight: '800', color: theme.colors.onSurface },
  cardDuration: { fontSize: 13, fontWeight: '700', color: theme.colors.brandPrimary },
  miniMap: { paddingHorizontal: 14 },
  cardFoot: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 12,
    borderTopWidth: 1, borderTopColor: theme.colors.divider, marginTop: 12,
    flexWrap: 'wrap',
  },
  footItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footText: { fontSize: 12, color: theme.colors.onSurface, fontWeight: '600' },
});
