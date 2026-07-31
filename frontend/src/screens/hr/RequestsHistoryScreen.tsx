import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
  Animated,
  LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/src/auth';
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
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reason?: string | null;
  decided_by_name?: string | null;
  decision_reason?: string | null;
  refunded_days?: number | null;
}

const STATUS_TABS: { label: string; value?: string }[] = [
  { label: 'All' },
  { label: 'Pending', value: 'pending' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Cancelled', value: 'cancelled' },
];

type RefundChoice = 'full' | 'half' | 'none';

export default function RequestsHistoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ highlight?: string }>();
  const highlightId = typeof params.highlight === 'string' ? params.highlight : null;
  const [rows, setRows] = useState<Row[]>([]);
  const [tab, setTab] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Row | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [refundChoice, setRefundChoice] = useState<RefundChoice>('full');
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const rowOffsets = useRef<Record<string, number>>({});
  const highlightAnim = useRef(new Animated.Value(0)).current;
  const [hasScrolled, setHasScrolled] = useState(false);

  const load = useCallback(async () => {
    try {
      const params: any = {};
      if (tab) params.status = tab;
      const res = await api.hrListRequests(params);
      setRows(res || []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!highlightId || loading || rows.length === 0 || hasScrolled) return;
    const target = rows.find((r) => r.id === highlightId);
    if (!target) return;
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

  const isTeamView = user?.role !== 'salesman';
  // Managers/admins can cancel leaves in the team view. Salesmen can only
  // cancel their own pending requests via a separate flow (not covered here).
  const canCancel = isTeamView;

  const openCancel = (r: Row) => {
    setCancelTarget(r);
    setCancelReason('');
    setRefundChoice(r.status === 'approved' ? 'full' : 'none');
  };

  const submitCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      const refund: RefundChoice = cancelTarget.status === 'approved' ? refundChoice : 'none';
      await api.hrCancelRequest(cancelTarget.id, {
        refund,
        reason: cancelReason.trim() || undefined,
      });
      showToast('Leave cancelled', 'success');
      setCancelTarget(null);
      setCancelReason('');
      // Refetch to show updated status / refunded_days.
      setLoading(true);
      await load();
    } catch (e: any) {
      showToast(e?.message || 'Failed to cancel', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="rh-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {isTeamView ? 'All Requests' : 'Requests History'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabRow}
      >
        {STATUS_TABS.map((t) => {
          const active = tab === t.value;
          return (
            <TouchableOpacity
              key={t.label}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => setTab(t.value)}
              testID={`rh-tab-${t.label}`}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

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
            <Text style={styles.empty}>No requests found.</Text>
          ) : (
            rows.map((r) => {
              const isHighlight = highlightId === r.id;
              const bgColor = isHighlight
                ? highlightAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['#0F172A', '#1F2E44'],
                  })
                : '#0F172A';
              const borderColor = isHighlight
                ? highlightAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['#334155', '#F59E0B'],
                  })
                : '#334155';
              const canCancelThisRow =
                canCancel && (r.status === 'pending' || r.status === 'approved');
              return (
                <Animated.View
                  key={r.id}
                  onLayout={(e: LayoutChangeEvent) => {
                    rowOffsets.current[r.id] = e.nativeEvent.layout.y;
                  }}
                  style={[styles.card, { backgroundColor: bgColor, borderColor }]}
                  testID={`rh-row-${r.id}`}
                >
                  <View style={styles.cardHead}>
                    <Text style={styles.type}>
                      {r.request_type === 'partial_day' ? 'PARTIAL DAY' : 'LEAVE'} ·{' '}
                      {r.leave_type_name?.toUpperCase()}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        r.status === 'approved' && styles.statusApproved,
                        r.status === 'rejected' && styles.statusRejected,
                        r.status === 'pending' && styles.statusPending,
                        r.status === 'cancelled' && styles.statusCancelled,
                      ]}
                    >
                      <Text style={styles.statusText}>{r.status.toUpperCase()}</Text>
                    </View>
                  </View>
                  {isTeamView ? (
                    <Text style={styles.name}>{r.salesman_name}</Text>
                  ) : null}
                  <Text style={styles.when}>
                    {r.date_from}
                    {r.date_from !== r.date_to ? ` – ${r.date_to}` : ''} · {r.days_count}{' '}
                    day{r.days_count === 1 ? '' : 's'}
                    {r.partial_period
                      ? ` (${r.partial_period === 'first_half' ? 'AM' : 'PM'})`
                      : ''}
                  </Text>
                  {r.reason ? <Text style={styles.reason}>Reason: {r.reason}</Text> : null}
                  {r.status === 'rejected' && r.decision_reason ? (
                    <Text style={styles.reject}>Rejected: {r.decision_reason}</Text>
                  ) : null}
                  {r.status === 'cancelled' ? (
                    <Text style={styles.cancelled}>
                      Cancelled
                      {r.decision_reason ? `: ${r.decision_reason}` : ''}
                      {r.refunded_days && r.refunded_days > 0
                        ? ` · ${r.refunded_days} day${r.refunded_days === 1 ? '' : 's'} refunded`
                        : ''}
                    </Text>
                  ) : null}
                  {r.decided_by_name ? (
                    <Text style={styles.by}>Decided by {r.decided_by_name}</Text>
                  ) : null}

                  {canCancelThisRow ? (
                    <TouchableOpacity
                      style={styles.cancelBtn}
                      onPress={() => openCancel(r)}
                      testID={`rh-cancel-${r.id}`}
                      activeOpacity={0.85}
                    >
                      <Feather name="x-circle" size={14} color="#F87171" />
                      <Text style={styles.cancelBtnText}>Cancel leave</Text>
                    </TouchableOpacity>
                  ) : null}
                </Animated.View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Cancel-with-refund modal */}
      <Modal
        visible={!!cancelTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Cancel leave</Text>
            <Text style={styles.modalHint}>
              {cancelTarget?.salesman_name} · {cancelTarget?.date_from}
              {cancelTarget && cancelTarget.date_from !== cancelTarget.date_to
                ? ` – ${cancelTarget?.date_to}`
                : ''}{' '}
              · {cancelTarget?.days_count} day{cancelTarget?.days_count === 1 ? '' : 's'}
            </Text>

            {cancelTarget?.status === 'approved' ? (
              <>
                <Text style={styles.refundLabel}>Refund balance to salesman</Text>
                <View style={styles.refundRow}>
                  {(
                    [
                      { key: 'full', label: 'Full day', desc: 'Give back all days' },
                      { key: 'half', label: 'Half day', desc: 'Return 50%' },
                      { key: 'none', label: 'No refund', desc: 'Keep as used' },
                    ] as { key: RefundChoice; label: string; desc: string }[]
                  ).map((opt) => {
                    const active = refundChoice === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[styles.refundChip, active && styles.refundChipActive]}
                        onPress={() => setRefundChoice(opt.key)}
                        testID={`rh-cancel-refund-${opt.key}`}
                      >
                        <Text style={[styles.refundChipTitle, active && styles.refundChipTitleActive]}>
                          {opt.label}
                        </Text>
                        <Text style={[styles.refundChipDesc, active && styles.refundChipDescActive]}>
                          {opt.desc}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : (
              <View style={styles.pendingNote}>
                <Feather name="info" size={14} color="#94A3B8" />
                <Text style={styles.pendingNoteText}>
                  Pending requests don&apos;t affect balances — nothing to refund.
                </Text>
              </View>
            )}

            <Text style={styles.refundLabel}>Reason (optional)</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Share context so the salesman understands"
              placeholderTextColor="#64748B"
              value={cancelReason}
              onChangeText={setCancelReason}
              multiline
              testID="rh-cancel-reason"
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setCancelTarget(null)}
                disabled={busy}
              >
                <Text style={styles.modalCancelText}>Keep</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirm}
                onPress={submitCancel}
                disabled={busy}
                testID="rh-cancel-confirm"
              >
                {busy ? (
                  <ActivityIndicator color="#0B1220" />
                ) : (
                  <Text style={styles.modalConfirmText}>Cancel leave</Text>
                )}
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
  tabRow: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  tab: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: theme.radius.pill,
    backgroundColor: '#1E293B',
    justifyContent: 'center',
  },
  tabActive: { backgroundColor: 'rgba(139,92,246,0.15)', borderWidth: 1, borderColor: '#A78BFA' },
  tabText: { color: '#94A3B8', fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: '#A78BFA' },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  empty: { color: '#94A3B8', textAlign: 'center', marginTop: 40 },
  card: {
    borderRadius: theme.radius.md,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  type: { color: '#94A3B8', fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  name: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginTop: 6 },
  when: { color: '#E5E7EB', fontSize: 14, marginTop: 4 },
  reason: { color: '#94A3B8', fontSize: 12, marginTop: 6, fontStyle: 'italic' },
  reject: { color: '#F87171', fontSize: 12, marginTop: 6 },
  cancelled: { color: '#94A3B8', fontSize: 12, marginTop: 6 },
  by: { color: '#64748B', fontSize: 11, marginTop: 6 },
  statusBadge: {
    paddingHorizontal: 8,
    height: 22,
    borderRadius: theme.radius.pill,
    justifyContent: 'center',
  },
  statusText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, color: '#0B1220' },
  statusApproved: { backgroundColor: '#10B981' },
  statusRejected: { backgroundColor: '#F87171' },
  statusPending: { backgroundColor: '#F59E0B' },
  statusCancelled: { backgroundColor: '#64748B' },
  cancelBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#F87171',
    backgroundColor: 'rgba(248,113,113,0.08)',
  },
  cancelBtnText: { color: '#F87171', fontWeight: '800', fontSize: 13 },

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
  refundLabel: {
    color: '#F1F5F9',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 16,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  refundRow: { flexDirection: 'row', gap: 8 },
  refundChip: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: theme.radius.md,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    alignItems: 'flex-start',
  },
  refundChipActive: {
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderColor: '#10B981',
  },
  refundChipTitle: { color: '#E5E7EB', fontSize: 13, fontWeight: '800' },
  refundChipTitleActive: { color: '#10B981' },
  refundChipDesc: { color: '#94A3B8', fontSize: 10, marginTop: 3, fontWeight: '600' },
  refundChipDescActive: { color: '#A7F3D0' },
  pendingNote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    padding: 10,
    borderRadius: theme.radius.md,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    marginTop: 12,
  },
  pendingNoteText: { color: '#94A3B8', fontSize: 12, flex: 1 },
  modalInput: {
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#334155',
    color: '#FFFFFF',
    padding: 12,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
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
