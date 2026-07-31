import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  RefreshControl,
  TextInput,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';
import BottomSheet from '@/src/components/BottomSheet';
import { PrimaryButton } from '@/src/components/Form';

interface PendingRow {
  id: string;
  dealer_name: string;
  date: string;
  check_in_at?: string | null;
  check_in_lat?: number | null;
  check_in_lng?: number | null;
  salesman: { id: string; name: string; email: string };
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const REJECT_REASONS = [
  'Location does not match retailer address',
  'Photo does not show retailer premises',
  'Suspected fraudulent check-in',
];

export default function ApprovalsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<PendingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [rejectFor, setRejectFor] = useState<PendingRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listPendingApprovals();
      setRows((res as any).rows || []);
    } catch (e: any) {
      showToast(e.message || 'Failed to load approvals', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const approve = async (row: PendingRow, acceptLocation: boolean) => {
    setBusy(row.id);
    try {
      await api.approveCheckin(row.id, acceptLocation);
      showToast(
        acceptLocation ? "Approved · Retailer's GPS saved" : 'Approved',
        'success',
      );
      await load();
    } catch (e: any) {
      showToast(e.message || 'Approval failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const openReject = (row: PendingRow) => {
    setRejectFor(row);
    setRejectReason('');
  };

  const submitReject = async () => {
    if (!rejectFor) return;
    setRejecting(true);
    try {
      await api.rejectCheckin(rejectFor.id, rejectReason.trim() || undefined);
      showToast('Check-in rejected · salesman was notified', 'success');
      setRejectFor(null);
      setRejectReason('');
      await load();
    } catch (e: any) {
      showToast(e.message || 'Reject failed', 'error');
    } finally {
      setRejecting(false);
    }
  };

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.headerBar}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="approvals-back">
            <Feather name="arrow-left" size={20} color={theme.colors.onSurface} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Check-in approvals</Text>
            <Text style={styles.headerSub}>{rows.length} pending</Text>
          </View>
        </View>
      </SafeAreaView>

      {loading ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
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
          {rows.length === 0 ? (
            <View style={styles.emptyWrap} testID="approvals-empty">
              <View style={styles.iconRing}>
                <Feather name="check-circle" size={36} color={theme.colors.success} />
              </View>
              <Text style={styles.emptyTitle}>All caught up</Text>
              <Text style={styles.emptySub}>
                No off-site check-ins waiting for review.
              </Text>
            </View>
          ) : (
            rows.map((row) => (
              <View key={row.id} style={styles.card} testID={`approval-card-${row.id}`}>
                <View style={styles.cardTop}>
                  <View style={styles.iconBubble}>
                    <Feather name="map-pin" size={18} color={theme.colors.warning} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dealerName}>{row.dealer_name}</Text>
                    <Text style={styles.dealerSub}>
                      by {row.salesman?.name || 'Unknown'} · {formatDateTime(row.check_in_at)}
                    </Text>
                    {row.check_in_lat != null && row.check_in_lng != null ? (
                      <Text style={styles.coords}>
                        GPS: {row.check_in_lat.toFixed(5)}, {row.check_in_lng.toFixed(5)}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <Text style={styles.note}>
                  This retailer had no saved location. Approve to record the salesman&apos;s GPS
                  as the retailer's location, "Approve only" to accept without saving GPS,
                  or reject if this looks incorrect.
                </Text>

                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.approveBtn]}
                    onPress={() => approve(row, true)}
                    disabled={busy === row.id}
                    testID={`approval-accept-${row.id}`}
                  >
                    {busy === row.id ? (
                      <ActivityIndicator size="small" color={theme.colors.onBrandPrimary} />
                    ) : (
                      <>
                        <Feather name="check" size={14} color={theme.colors.onBrandPrimary} />
                        <Text style={styles.approveText}>Approve & save GPS</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.approveOnlyBtn]}
                    onPress={() => approve(row, false)}
                    disabled={busy === row.id}
                    testID={`approval-approve-only-${row.id}`}
                  >
                    <Text style={styles.approveOnlyText}>Approve only</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.secondaryRow}>
                  <TouchableOpacity
                    onPress={() => openReject(row)}
                    style={styles.rejectBtn}
                    disabled={busy === row.id}
                    testID={`approval-reject-${row.id}`}
                  >
                    <Feather name="x" size={14} color={theme.colors.error} />
                    <Text style={styles.rejectText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => router.push(`/visit/${row.id}`)}
                    style={styles.viewBtn}
                    testID={`approval-view-${row.id}`}
                  >
                    <Feather name="external-link" size={12} color={theme.colors.brandPrimary} />
                    <Text style={styles.viewText}>View visit</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}

      <BottomSheet
        visible={!!rejectFor}
        onClose={() => (rejecting ? null : setRejectFor(null))}
        title="Reject check-in?"
        testID="approval-reject-sheet"
        footer={
          <PrimaryButton
            label="Reject check-in"
            onPress={submitReject}
            loading={rejecting}
            variant="danger"
            testID="approval-reject-submit"
          />
        }
      >
        <Text style={styles.rejectHelp}>
          The salesman's check-in, GPS and photos will be cleared. They will be notified with your reason so they can re-check-in from the retailer's location.
        </Text>
        {REJECT_REASONS.map((r) => (
          <TouchableOpacity
            key={r}
            style={styles.reasonRow}
            onPress={() => setRejectReason(r)}
            testID={`approval-reject-preset-${r.substring(0, 12)}`}
          >
            <Feather
              name={rejectReason === r ? 'check-circle' : 'circle'}
              size={16}
              color={rejectReason === r ? theme.colors.error : theme.colors.muted}
            />
            <Text style={styles.reasonText}>{r}</Text>
          </TouchableOpacity>
        ))}
        <Text style={styles.reasonLabel}>Reason (shared with salesman)</Text>
        <TextInput
          value={rejectReason}
          onChangeText={setRejectReason}
          placeholder="Optional — leave blank to reject without a note"
          placeholderTextColor={theme.colors.muted}
          multiline
          style={styles.reasonInput}
          testID="approval-reject-reason-input"
        />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  headerBar: {
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: theme.font.xl,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  headerSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  emptyWrap: {
    alignItems: 'center',
    padding: theme.spacing.xxl,
    gap: theme.spacing.md,
  },
  iconRing: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: theme.colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.sm,
  },
  emptyTitle: {
    fontSize: theme.font.xl,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  emptySub: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 20,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    ...theme.shadow.sm,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
  },
  iconBubble: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.warningSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dealerName: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  dealerSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  coords: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 4,
    fontFamily: 'monospace',
  },
  note: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurfaceSecondary,
    lineHeight: 18,
    backgroundColor: theme.colors.warningSoft,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
  },
  approveBtn: { backgroundColor: theme.colors.brandPrimary },
  approveText: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onBrandPrimary,
  },
  approveOnlyBtn: {
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  approveOnlyText: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: theme.spacing.sm,
  },
  rejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  rejectText: {
    color: theme.colors.error,
    fontWeight: '700',
    fontSize: theme.font.sm,
  },
  viewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
  },
  viewText: {
    fontSize: theme.font.sm,
    color: theme.colors.brandPrimary,
    fontWeight: '700',
  },
  rejectHelp: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurfaceSecondary,
    lineHeight: 20,
    marginBottom: theme.spacing.sm,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  reasonText: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    flex: 1,
  },
  reasonLabel: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    fontWeight: '700',
    marginTop: theme.spacing.md,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  reasonInput: {
    minHeight: 88,
    padding: 12,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    color: theme.colors.onSurface,
    fontSize: theme.font.base,
    textAlignVertical: 'top',
  },
});
