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
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/src/auth';
import { api } from '@/src/api';
import { theme } from '@/src/theme';

type IconName = keyof typeof Feather.glyphMap;

interface Card {
  icon: IconName;
  iconColor: string;
  label: string;
  hint: string;
  target: string;
  testID: string;
}

export default function HrHubScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [pending, setPending] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const role = user?.role;

  const load = useCallback(async () => {
    try {
      if (role === 'salesman') {
        const rows = await api.hrListRequests({ status: 'pending' });
        setPending(rows);
      } else {
        setPending([]);
      }
    } catch {
      setPending([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [role]);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const attendanceCards: Card[] = [];
  const leaveCards: Card[] = [];
  const adminCards: Card[] = [];
  const managerCards: Card[] = [];

  if (role === 'salesman') {
    attendanceCards.push({
      icon: 'edit',
      iconColor: '#10B981',
      label: 'Raise Request',
      hint: 'Request Leave or Partial day.',
      target: '/hr/raise-request',
      testID: 'hr-raise-request',
    });
    attendanceCards.push({
      icon: 'rotate-ccw',
      iconColor: '#38BDF8',
      label: 'Logs and shifts',
      hint: 'View all attendance logs here',
      target: '/hr/logs-shifts',
      testID: 'hr-logs-shifts',
    });
    attendanceCards.push({
      icon: 'file-text',
      iconColor: '#A78BFA',
      label: 'Requests History',
      hint: 'View history for attendance requests',
      target: '/hr/requests-history',
      testID: 'hr-requests-history',
    });
    leaveCards.push({
      icon: 'send',
      iconColor: '#F59E0B',
      label: 'Apply Leave',
      hint: 'Apply for your next leave here',
      target: '/hr/apply-leave',
      testID: 'hr-apply-leave',
    });
    leaveCards.push({
      icon: 'rotate-ccw',
      iconColor: '#A78BFA',
      label: 'Leave Balances',
      hint: 'View your leave balances, history and transactions',
      target: '/hr/leave-balances',
      testID: 'hr-leave-balances',
    });
  }

  if (role === 'sales_manager') {
    managerCards.push({
      icon: 'check-square',
      iconColor: '#F59E0B',
      label: 'Pending Approvals',
      hint: 'Review Leave and Partial day requests from your team',
      target: '/hr/pending-approvals',
      testID: 'hr-pending-approvals',
    });
    managerCards.push({
      icon: 'file-text',
      iconColor: '#A78BFA',
      label: 'All Requests',
      hint: 'History of team leave/partial-day requests',
      target: '/hr/requests-history',
      testID: 'hr-all-requests',
    });
  }

  if (role === 'super_admin') {
    adminCards.push({
      icon: 'settings',
      iconColor: '#38BDF8',
      label: 'HR Settings',
      hint: 'Shift schedule, leave types, week off days',
      target: '/hr/settings',
      testID: 'hr-settings',
    });
    adminCards.push({
      icon: 'check-square',
      iconColor: '#F59E0B',
      label: 'Pending Approvals',
      hint: 'Approve any pending leave requests',
      target: '/hr/pending-approvals',
      testID: 'hr-pending-approvals',
    });
    adminCards.push({
      icon: 'file-text',
      iconColor: '#A78BFA',
      label: 'All Requests',
      hint: 'Cross-city history of every leave request',
      target: '/hr/requests-history',
      testID: 'hr-all-requests',
    });
  }

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color="#FFFFFF" />
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="hr-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Attendance & Leave</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor="#FFFFFF" />}
      >
        {role === 'salesman' && pending.length > 0 ? (
          <View style={styles.pendingSection}>
            <Text style={styles.sectionTitle}>Pending approval ({pending.length})</Text>
            {pending.slice(0, 3).map((r) => (
              <View key={r.id} style={styles.pendingCard} testID={`hr-pending-item-${r.id}`}>
                <View style={styles.pendingIcon}>
                  <Feather
                    name={r.request_type === 'partial_day' ? 'clock' : 'send'}
                    size={20}
                    color="#F59E0B"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingLabel}>
                    {r.request_type === 'partial_day' ? 'PARTIAL DAY' : 'LEAVE'} · {r.leave_type_name?.toUpperCase()}
                  </Text>
                  <Text style={styles.pendingWhen}>
                    {r.date_from}
                    {r.date_from !== r.date_to ? ` – ${r.date_to}` : ''} ({r.days_count} day{r.days_count === 1 ? '' : 's'})
                  </Text>
                </View>
                <Feather name="chevron-right" size={20} color="#94A3B8" />
              </View>
            ))}
          </View>
        ) : null}

        {managerCards.length > 0 ? (
          <>
            <Text style={styles.h1}>Approvals</Text>
            <View style={styles.grid}>
              {managerCards.map((c) => (
                <CardTile key={c.testID} card={c} onPress={() => router.push(c.target as any)} />
              ))}
            </View>
          </>
        ) : null}

        {adminCards.length > 0 ? (
          <>
            <Text style={styles.h1}>Administration</Text>
            <View style={styles.grid}>
              {adminCards.map((c) => (
                <CardTile key={c.testID} card={c} onPress={() => router.push(c.target as any)} />
              ))}
            </View>
          </>
        ) : null}

        {attendanceCards.length > 0 ? (
          <>
            <Text style={styles.h1}>Attendance</Text>
            <View style={styles.grid}>
              {attendanceCards.map((c) => (
                <CardTile key={c.testID} card={c} onPress={() => router.push(c.target as any)} />
              ))}
            </View>
          </>
        ) : null}

        {leaveCards.length > 0 ? (
          <>
            <Text style={styles.h1}>Leave</Text>
            <View style={styles.grid}>
              {leaveCards.map((c) => (
                <CardTile key={c.testID} card={c} onPress={() => router.push(c.target as any)} />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function CardTile({ card, onPress }: { card: Card; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.tile} onPress={onPress} activeOpacity={0.85} testID={card.testID}>
      <Feather name={card.icon} size={26} color={card.iconColor} />
      <Text style={styles.tileLabel}>{card.label}</Text>
      <Text style={styles.tileHint}>{card.hint}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1220' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B1220' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: theme.font.xl,
    fontWeight: '700',
    textAlign: 'center',
  },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  pendingSection: { marginBottom: 24 },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 10,
  },
  pendingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    padding: 14,
    marginBottom: 8,
    gap: 12,
  },
  pendingIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(245,158,11,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  pendingWhen: { color: '#FFFFFF', fontSize: 15, fontWeight: '700', marginTop: 2 },
  h1: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 8,
    marginBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  tile: {
    width: '48%',
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    padding: 14,
    marginBottom: 12,
    minHeight: 140,
  },
  tileLabel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 24,
  },
  tileHint: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 4,
    lineHeight: 16,
  },
});
