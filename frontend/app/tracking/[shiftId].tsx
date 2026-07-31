import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import LeafletMap, { MapPoint } from '@/src/components/LeafletMap';

interface TrackPoint { lat: number; lng: number; ts: string; accuracy?: number | null }
interface ShiftDetail {
  id: string;
  salesman_name: string;
  salesman_email: string;
  status: 'active' | 'ended';
  clock_in_at?: string;
  clock_in_lat?: number;
  clock_in_lng?: number;
  clock_out_at?: string;
  clock_out_lat?: number;
  clock_out_lng?: number;
  last_ping_at?: string;
  last_lat?: number;
  last_lng?: number;
  total_pings?: number;
  distance_m?: number;
  track?: TrackPoint[];
}

function fmtTime(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch { return iso; }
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

export default function ShiftDetailScreen() {
  const params = useLocalSearchParams<{ shiftId: string }>();
  const router = useRouter();
  const [data, setData] = useState<ShiftDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!params.shiftId) return;
    try {
      const r = await api.trackingShift(String(params.shiftId));
      setData(r);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [params.shiftId]);

  useEffect(() => {
    load();
  }, [load]);

  // Live refresh while shift is active
  useEffect(() => {
    if (!data || data.status !== 'active') return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [data, load]);

  const markers: MapPoint[] = useMemo(() => {
    if (!data) return [];
    const out: MapPoint[] = [];
    if (data.clock_in_lat != null && data.clock_in_lng != null) {
      out.push({ lat: data.clock_in_lat, lng: data.clock_in_lng, label: `Clock in · ${fmtTime(data.clock_in_at)}`, color: '#059669' });
    }
    if (data.clock_out_lat != null && data.clock_out_lng != null) {
      out.push({ lat: data.clock_out_lat, lng: data.clock_out_lng, label: `Clock out · ${fmtTime(data.clock_out_at)}`, color: '#DC2626' });
    } else if (data.status === 'active' && data.last_lat != null && data.last_lng != null) {
      out.push({ lat: data.last_lat, lng: data.last_lng, label: `Now · ${fmtTime(data.last_ping_at)}`, color: '#F59E0B' });
    }
    return out;
  }, [data]);

  const path = useMemo(
    () => (data?.track || []).map((p) => ({ lat: p.lat, lng: p.lng })),
    [data]
  );

  const timeline = useMemo(() => {
    if (!data?.track || data.track.length === 0) return [];
    // Show up to ~20 evenly spaced timestamps so the log is readable
    const step = Math.max(1, Math.floor(data.track.length / 20));
    return data.track.filter((_, i) => i % step === 0);
  }, [data]);

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="shift-back">
          <Feather name="arrow-left" size={22} color={theme.colors.onSurface} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {data?.salesman_name || 'Shift'}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {data?.status === 'active' ? 'Live · on the clock' : 'Ended'}
            {data?.clock_in_at ? ` · ${fmtDuration(data.clock_in_at, data.clock_out_at)}` : ''}
          </Text>
        </View>
      </View>

      {loading || !data ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={theme.colors.brandPrimary}
            />
          }
        >
          <View style={styles.mapWrap} testID="shift-map">
            <LeafletMap markers={markers} path={path} height={340} />
          </View>

          <View style={styles.statsRow}>
            <Stat label="Started" value={fmtTime(data.clock_in_at)} />
            <Stat label={data.status === 'active' ? 'Now' : 'Ended'} value={fmtTime(data.clock_out_at || data.last_ping_at)} />
            <Stat label="Distance" value={`${((data.distance_m || 0) / 1000).toFixed(2)} km`} />
            <Stat label="Points" value={String(data.total_pings || 0)} />
          </View>

          <Text style={styles.sectionTitle}>Route timeline</Text>
          {timeline.length === 0 ? (
            <Text style={styles.emptyText}>No location samples yet.</Text>
          ) : (
            <View style={styles.timeline} testID="shift-timeline">
              {timeline.map((p, i) => (
                <View key={i} style={styles.tRow}>
                  <View style={styles.tDot} />
                  <Text style={styles.tTime}>{fmtTime(p.ts)}</Text>
                  <Text style={styles.tCoord} numberOfLines={1}>
                    {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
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
  mapWrap: { paddingHorizontal: 16, paddingTop: 12 },
  statsRow: {
    flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, paddingTop: 16, gap: 8,
  },
  stat: {
    flex: 1, minWidth: '45%',
    backgroundColor: theme.colors.surface, borderRadius: 12,
    borderWidth: 1, borderColor: theme.colors.divider,
    paddingVertical: 12, paddingHorizontal: 14,
  },
  statLabel: { fontSize: 11, color: theme.colors.muted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  statValue: { fontSize: 18, fontWeight: '800', color: theme.colors.onSurface, marginTop: 2 },
  sectionTitle: {
    fontSize: 15, fontWeight: '800', color: theme.colors.onSurface,
    marginTop: 20, paddingHorizontal: 16, marginBottom: 8,
  },
  emptyText: { color: theme.colors.muted, fontSize: 13, paddingHorizontal: 16 },
  timeline: {
    marginHorizontal: 16, backgroundColor: theme.colors.surface,
    borderRadius: 12, borderWidth: 1, borderColor: theme.colors.divider,
    paddingVertical: 8,
  },
  tRow: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 10,
  },
  tDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.brandPrimary },
  tTime: { fontSize: 13, fontWeight: '700', color: theme.colors.onSurface, width: 62 },
  tCoord: { flex: 1, fontSize: 12, color: theme.colors.muted },
});
