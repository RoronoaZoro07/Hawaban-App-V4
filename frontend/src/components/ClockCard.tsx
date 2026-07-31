import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, AppState } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { api } from '@/src/api';
import { showToast } from '@/src/components/Toast';
import { getCurrentCoords } from '@/src/utils/location';
import { startTracking, stopTracking } from '@/src/tracking';

interface Shift {
  id: string;
  status: 'active' | 'ended';
  clock_in_at?: string | null;
  clock_out_at?: string | null;
  total_pings?: number;
  distance_m?: number;
  last_ping_at?: string | null;
}

export default function ClockCard() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<Shift | null>(null);
  const [now, setNow] = useState(Date.now());
  const clockTimerRef = useRef<any>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.trackingMe();
      setActive(r.active || null);
    } catch {
      // Silent — the card just shows the Clock-in button
      setActive(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live-updating elapsed time
  useEffect(() => {
    if (active) {
      clockTimerRef.current = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(clockTimerRef.current);
    }
  }, [active]);

  // Refresh when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => sub.remove();
  }, [load]);

  const handleClockIn = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const coords = await getCurrentCoords();
      const shift = await api.trackingClockIn(coords.latitude, coords.longitude);
      setActive(shift);
      await startTracking();
      showToast('Clocked in — tracking your route', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not clock in', 'error');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const handleClockOut = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const coords = await getCurrentCoords();
      await stopTracking();
      const shift = await api.trackingClockOut(coords.latitude, coords.longitude);
      setActive(null);
      showToast(`Clocked out · ${((shift.distance_m || 0) / 1000).toFixed(2)} km`, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not clock out', 'error');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  if (loading) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={theme.colors.brandPrimary} />
      </View>
    );
  }

  if (active) {
    const startedAt = active.clock_in_at ? new Date(active.clock_in_at).getTime() : now;
    const elapsedSec = Math.max(0, Math.floor((now - startedAt) / 1000));
    const hh = String(Math.floor(elapsedSec / 3600)).padStart(2, '0');
    const mm = String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0');
    const ss = String(elapsedSec % 60).padStart(2, '0');
    return (
      <View style={[styles.card, styles.cardActive]} testID="clock-card-active">
        <View style={styles.rowTop}>
          <View style={styles.dotWrap}>
            <View style={styles.dot} />
          </View>
          <Text style={styles.activeTitle}>You&apos;re on the clock</Text>
        </View>
        <Text style={styles.timer} testID="clock-elapsed">{hh}:{mm}:{ss}</Text>
        <Text style={styles.subLabel}>
          {active.total_pings ?? 0} pings · {((active.distance_m || 0) / 1000).toFixed(2)} km travelled
        </Text>
        <TouchableOpacity
          testID="clock-out-btn"
          style={[styles.btn, styles.btnStop]}
          activeOpacity={0.85}
          disabled={busy}
          onPress={handleClockOut}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Feather name="power" size={18} color="#fff" />
              <Text style={styles.btnStopLabel}>Clock out</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.card} testID="clock-card-inactive">
      <View style={styles.rowTop}>
        <Feather name="clock" size={18} color={theme.colors.brandPrimary} />
        <Text style={styles.title}>Start your day</Text>
      </View>
      <Text style={styles.body}>
        Clock in to record your route. Your manager can see your location while you&apos;re on the clock.
      </Text>
      <TouchableOpacity
        testID="clock-in-btn"
        style={[styles.btn, styles.btnStart]}
        activeOpacity={0.85}
        disabled={busy}
        onPress={handleClockIn}
      >
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <>
            <Feather name="play" size={18} color="#fff" />
            <Text style={styles.btnStartLabel}>Clock in</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: theme.colors.divider,
    ...theme.shadow.sm,
  },
  cardActive: {
    backgroundColor: theme.colors.brandPrimary,
    borderColor: theme.colors.brandPrimaryDark,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 },
  dotWrap: {
    width: 20, height: 20, alignItems: 'center', justifyContent: 'center',
  },
  dot: {
    width: 10, height: 10, borderRadius: 5, backgroundColor: '#4ADE80',
  },
  title: { color: theme.colors.onSurface, fontSize: 16, fontWeight: '700' },
  activeTitle: { color: '#fff', fontSize: 14, fontWeight: '700', opacity: 0.9 },
  body: { color: theme.colors.muted, fontSize: 13, marginBottom: 12, lineHeight: 18 },
  timer: {
    color: '#fff', fontSize: 40, fontWeight: '800', letterSpacing: 2, marginBottom: 4,
  },
  subLabel: { color: '#E4EDE7', fontSize: 12, marginBottom: 12 },
  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 999, paddingVertical: 12, paddingHorizontal: 16,
  },
  btnStart: { backgroundColor: theme.colors.brandPrimary },
  btnStartLabel: { color: '#fff', fontSize: 14, fontWeight: '700' },
  btnStop: { backgroundColor: '#0F2412' },
  btnStopLabel: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
