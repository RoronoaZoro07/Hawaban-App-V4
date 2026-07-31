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

interface Balance {
  id: string;
  leave_type_id: string;
  leave_type_name: string;
  year: number;
  allocated: number;
  used: number;
  remaining: number;
}

export default function LeaveBalancesScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<Balance[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const b = await api.hrListLeaveBalances({});
      setRows(b || []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="lb-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Leave Balances</Text>
        <View style={{ width: 40 }} />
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
            <Text style={styles.empty}>
              No leave types configured yet. Ask a Super Admin to add them.
            </Text>
          ) : (
            rows.map((b) => {
              const pctUsed =
                b.allocated > 0 ? Math.min(100, Math.round((b.used / b.allocated) * 100)) : 0;
              return (
                <View key={b.id} style={styles.card} testID={`lb-row-${b.leave_type_id}`}>
                  <View style={styles.cardHead}>
                    <Text style={styles.name}>{b.leave_type_name}</Text>
                    <Text style={styles.year}>{b.year}</Text>
                  </View>
                  <View style={styles.numbers}>
                    <View style={styles.num}>
                      <Text style={styles.numLabel}>Allocated</Text>
                      <Text style={styles.numVal}>{b.allocated}</Text>
                    </View>
                    <View style={styles.num}>
                      <Text style={styles.numLabel}>Used</Text>
                      <Text style={styles.numVal}>{b.used}</Text>
                    </View>
                    <View style={styles.num}>
                      <Text style={styles.numLabel}>Remaining</Text>
                      <Text style={[styles.numVal, styles.remain]}>{b.remaining}</Text>
                    </View>
                  </View>
                  <View style={styles.barBg}>
                    <View style={[styles.barFill, { width: `${pctUsed}%` }]} />
                  </View>
                </View>
              );
            })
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
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  empty: { color: '#94A3B8', textAlign: 'center', marginTop: 40 },
  card: {
    backgroundColor: '#0F172A',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 14,
    marginBottom: 12,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  year: { color: '#64748B', fontSize: 12, fontWeight: '700' },
  numbers: { flexDirection: 'row', marginTop: 14, marginBottom: 12 },
  num: { flex: 1 },
  numLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  numVal: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 4 },
  remain: { color: '#10B981' },
  barBg: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#1E293B',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: '#F59E0B',
  },
});
