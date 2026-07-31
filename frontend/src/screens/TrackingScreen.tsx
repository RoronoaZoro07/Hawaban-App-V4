import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import LeafletMap, { MapPoint } from '@/src/components/LeafletMap';
import { EmptyState } from '@/src/components/EmptyState';

interface Shift {
  id: string;
  salesman_id: string;
  salesman_name: string;
  salesman_email: string;
  status: 'active' | 'ended';
  clock_in_at?: string;
  last_lat?: number;
  last_lng?: number;
  last_ping_at?: string;
  total_pings?: number;
  distance_m?: number;
}

function elapsedSince(iso?: string | null): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const sec = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  return `${hh}h ${String(mm).padStart(2, '0')}m`;
}

export default function TrackingScreen() {
  const router = useRouter();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await api.trackingActive();
      setShifts(r.rows || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(() => {
        load();
        setTick((x) => x + 1);
      }, 15_000);
      return () => clearInterval(t);
    }, [load])
  );

  // separate 1s tick so elapsed times feel live
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const markers: MapPoint[] = shifts
    .filter((s) => s.last_lat != null && s.last_lng != null)
    .map((s) => ({
      lat: s.last_lat as number,
      lng: s.last_lng as number,
      label: `${s.salesman_name} · ${elapsedSince(s.clock_in_at)}`,
      color: '#2F5233',
    }));

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader title="Live Tracking" subtitle="Salesmen currently on the clock" />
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
        <View style={styles.mapWrap} testID="tracking-live-map">
          <LeafletMap markers={markers} height={280} />
        </View>

        <TouchableOpacity
          style={styles.historyBtn}
          activeOpacity={0.85}
          onPress={() => router.push('/tracking/history' as any)}
          testID="tracking-view-history"
        >
          <Feather name="clock" size={16} color={theme.colors.brandPrimary} />
          <Text style={styles.historyBtnLabel}>View any salesman&apos;s timeline</Text>
          <Feather name="chevron-right" size={16} color={theme.colors.brandPrimary} />
        </TouchableOpacity>

        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>Active now</Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText} testID="tracking-active-count">{shifts.length}</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={theme.colors.brandPrimary} style={{ marginTop: 24 }} />
        ) : shifts.length === 0 ? (
          <View style={{ marginTop: 12 }}>
            <EmptyState
              icon="map-pin"
              title="No one clocked in"
              body="When a salesman starts their shift, they'll show up on the map here."
            />
          </View>
        ) : (
          shifts.map((s) => (
            <TouchableOpacity
              key={s.id}
              testID={`tracking-row-${s.id}`}
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => router.push(`/tracking/${s.id}` as any)}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{(s.salesman_name || '?').slice(0, 1).toUpperCase()}</Text>
                <View style={styles.pulseDot} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName} numberOfLines={1}>{s.salesman_name || s.salesman_email}</Text>
                <Text style={styles.rowSub}>
                  On clock {elapsedSince(s.clock_in_at)} · {((s.distance_m || 0) / 1000).toFixed(2)} km
                </Text>
              </View>
              <Feather name="chevron-right" size={20} color={theme.colors.muted} />
            </TouchableOpacity>
          ))
        )}

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  scroll: { paddingBottom: 32 },
  mapWrap: { paddingHorizontal: 16, paddingTop: 8 },
  headerRow: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16,
    paddingTop: 20, paddingBottom: 8, gap: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.onSurface },
  countPill: {
    minWidth: 24, paddingHorizontal: 8, height: 22, borderRadius: 11,
    backgroundColor: theme.colors.brandTertiary, alignItems: 'center', justifyContent: 'center',
  },
  countPillText: { color: theme.colors.brandPrimary, fontSize: 12, fontWeight: '800' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginHorizontal: 16, marginTop: 8, padding: 14, borderRadius: 14,
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.divider,
  },
  avatar: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: theme.colors.brandTertiary, alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: theme.colors.brandPrimary, fontSize: 16, fontWeight: '800' },
  pulseDot: {
    position: 'absolute', top: 0, right: 0,
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: '#4ADE80', borderWidth: 2, borderColor: theme.colors.surface,
  },
  rowName: { fontSize: 14, fontWeight: '700', color: theme.colors.onSurface },
  rowSub: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  historyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: 16, marginTop: 12, paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 12, backgroundColor: theme.colors.brandTertiary,
  },
  historyBtnLabel: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.brandPrimary },
});
