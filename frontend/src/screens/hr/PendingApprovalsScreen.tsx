import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
  RefreshControl,
  Animated,
  LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';

interface Row {
  id: string;
  salesman_id: string;
  salesman_name: string;
  request_type: 'leave' | 'partial_day';
  leave_type_name: string;
  date_from: string;
  date_to: string;
  partial_period?: string | null;
  days_count: number;
  reason?: string | null;
  status: string;
}

export default function PendingApprovalsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ highlight?: string }>();
  const highlightId = typeof params.highlight === 'string' ? params.highlight : null;
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const rowOffsets = useRef<Record<string, number>>({});
  const highlightAnim = useRef(new Animated.Value(0)).current;
  const [hasScrolled, setHasScrolled] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.hrListRequests({ status: 'pending' });
      setRows(r || []);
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

  // When opened from a notification, scroll to and pulse-highlight the request.
  useEffect(() => {
    if (!highlightId || loading || rows.length === 0 || hasScrolled) return;
    const target = rows.find((r) => r.id === highlightId);
    if (!target) return;
    // Wait one frame for layout callbacks to populate offsets.
    const t = setTimeout(() => {
      const y = rowOffsets.current[highlightId] ?? 0;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
      highlightAnim.setValue(0);
      Animated.sequence([
        Animated.timing(highlightAnim, { toValue: 1, duration: 300, useNativeDriver: false }),
        Animated.delay(600),
        Animated.timing(highlightAnim, { toValue: 0, duration: 500, useNativeDriver: false }),
      ]).start();
      setHasScrolled(true);
    }, 250);
    return () => clearTimeout(t);
  }, [highlightId, loading, rows, hasScrolled, highlightAnim]);

  const approve = async (id: string) => {
    setBusyId(id);
    try {
      await api.hrApproveRequest(id);
      showToast('Approved', 'success');
      setRows((prev) => prev.filter((r) => r.id !== id));
    } catch (e: any) {
      showToast(e?.message || 'Failed to approve', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const submitReject = async () => {
    if (!rejectId) return;
    setBusyId(rejectId);
    try {
      await api.hrRejectRequest(rejectId, rejectReason.trim() || undefined);
      showToast('Rejected', 'success');
      setRows((prev) => prev.filter((r) => r.id !== rejectId));
      setRejectId(null);
      setRejectReason('');
    } catch (e: any) {
      showToast(e?.message || 'Failed to reject', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="pa-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Pending Approvals</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator color="#FFFFFF" />
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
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
            <View style={styles.emptyBox}>
              <Feather name="check-circle" size={28} color="#10B981" />
              <Text style={styles.empty}>All caught up — no pending requests.</Text>
            </View>
          ) : (
            rows.map((r) => {
              const isHighlight = highlightId === r.id;
              const borderColor = isHighlight
                ? highlightAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['#334155', '#F59E0B'],
                  })
                : '#334155';
              const bgColor = isHighlight
                ? highlightAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['#0F172A', '#1F2E44'],
                  })
                : '#0F172A';
              return (
                <Animated.View
                  key={r.id}
                  onLayout={(e: LayoutChangeEvent) => {
                    rowOffsets.current[r.id] = e.nativeEvent.layout.y;
                  }}
                  style={[styles.card, { backgroundColor: bgColor, borderColor }]}
                  testID={`pa-row-${r.id}`}
                >
                <View style={styles.cardHead}>
                  <Text style={styles.type}>
                    {r.request_type === 'partial_day' ? 'PARTIAL DAY' : 'LEAVE'} · {r.leave_type_name?.toUpperCase()}
                  </Text>
                  <Text style={styles.dayCount}>
                    {r.days_count} day{r.days_count === 1 ? '' : 's'}
                  </Text>
                </View>
                <Text style={styles.name}>{r.salesman_name}</Text>
                <Text style={styles.when}>
                  {r.date_from}
                  {r.date_from !== r.date_to ? ` – ${r.date_to}` : ''}
                  {r.partial_period
                    ? ` (${r.partial_period === 'first_half' ? 'AM' : 'PM'})`
                    : ''}
                </Text>
                {r.reason ? <Text style={styles.reason}>Reason: {r.reason}</Text> : null}
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.reject]}
                    onPress={() => {
                      setRejectId(r.id);
                      setRejectReason('');
                    }}
                    disabled={busyId === r.id}
                    testID={`pa-reject-${r.id}`}
                  >
                    <Text style={styles.rejectText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.approve]}
                    onPress={() => approve(r.id)}
                    disabled={busyId === r.id}
                    testID={`pa-approve-${r.id}`}
                  >
                    {busyId === r.id ? (
                      <ActivityIndicator color="#0B1220" />
                    ) : (
                      <Text style={styles.approveText}>Approve</Text>
                    )}
                  </TouchableOpacity>
                </View>
                </Animated.View>
              );
            })
          )}
        </ScrollView>
      )}

      <Modal
        visible={!!rejectId}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectId(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Reject request</Text>
            <Text style={styles.modalHint}>Optional — share why so the salesman understands.</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Reason (optional)"
              placeholderTextColor="#64748B"
              value={rejectReason}
              onChangeText={setRejectReason}
              multiline
              testID="pa-reject-reason"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setRejectId(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirm}
                onPress={submitReject}
                testID="pa-reject-confirm"
              >
                <Text style={styles.modalConfirmText}>Reject</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
  empty: { color: '#94A3B8', marginTop: 12 },
  emptyBox: { alignItems: 'center', marginTop: 60 },
  card: {
    borderRadius: theme.radius.md,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  type: { color: '#94A3B8', fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  dayCount: { color: '#F59E0B', fontSize: 13, fontWeight: '800' },
  name: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', marginTop: 6 },
  when: { color: '#E5E7EB', fontSize: 14, marginTop: 4 },
  reason: { color: '#94A3B8', fontSize: 12, marginTop: 8, fontStyle: 'italic' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  actionBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    alignItems: 'center',
  },
  approve: { backgroundColor: '#10B981' },
  approveText: { color: '#0B1220', fontWeight: '800' },
  reject: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#F87171',
  },
  rejectText: { color: '#F87171', fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: '#0F172A',
    borderRadius: theme.radius.md,
    padding: 20,
    width: '100%',
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  modalHint: { color: '#94A3B8', fontSize: 13, marginTop: 6 },
  modalInput: {
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#334155',
    color: '#FFFFFF',
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
    marginTop: 12,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  modalCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    backgroundColor: '#1E293B',
    alignItems: 'center',
  },
  modalCancelText: { color: '#E5E7EB', fontWeight: '700' },
  modalConfirm: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    backgroundColor: '#F87171',
    alignItems: 'center',
  },
  modalConfirmText: { color: '#0B1220', fontWeight: '800' },
});
