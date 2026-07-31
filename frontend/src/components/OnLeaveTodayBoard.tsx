import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { api } from '@/src/api';

interface OnLeaveRow {
  request_id: string;
  salesman_id: string;
  name: string;
  city?: string | null;
  request_type: 'leave' | 'partial_day';
  partial_period?: 'first_half' | 'second_half' | null;
  leave_type_name: string;
  date_from: string;
  date_to: string;
}

const AVATAR_HUES = [
  { bg: '#DDF4E4', fg: '#1D6B3A' },
  { bg: '#FEE4C6', fg: '#8B4A0F' },
  { bg: '#DCEBFA', fg: '#1E4E8F' },
  { bg: '#FADBE1', fg: '#8B1D3B' },
  { bg: '#E9E1F7', fg: '#4C2E8F' },
  { bg: '#FEF3C7', fg: '#8A5A0B' },
];

function hueFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h + id.charCodeAt(i)) % AVATAR_HUES.length;
  return AVATAR_HUES[h];
}

function initials(name: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] || '';
  const second = parts[1]?.[0] || '';
  return (first + second).toUpperCase() || '?';
}

function AvatarBubble({ row, size = 40, showBadge = true }: { row: OnLeaveRow; size?: number; showBadge?: boolean }) {
  const isPartial = row.request_type === 'partial_day';
  const period = row.partial_period;
  const hue = hueFor(row.salesman_id);
  return (
    <View style={{ alignItems: 'center', width: size + 8 }} testID={`on-leave-avatar-${row.salesman_id}`}>
      <View
        style={[
          styles.avatar,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: hue.bg },
        ]}
      >
        <Text style={[styles.avatarText, { color: hue.fg, fontSize: size * 0.34 }]}>
          {initials(row.name)}
        </Text>
        {isPartial && showBadge ? (
          <View style={[styles.halfBadge, { backgroundColor: period === 'first_half' ? '#F59E0B' : '#8B5CF6' }]}>
            <Text style={styles.halfBadgeText}>{period === 'first_half' ? 'AM' : 'PM'}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.avatarName} numberOfLines={1}>
        {row.name?.split(' ')[0] || row.name}
      </Text>
    </View>
  );
}

export default function OnLeaveTodayBoard({
  cityId,
  date,
}: {
  cityId?: string | null;
  date?: string;
}) {
  const [rows, setRows] = useState<OnLeaveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (date) params.date = date;
      if (cityId) params.city_id = cityId;
      const res = await api.hrOnLeave(params);
      setRows(res.rows || []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [cityId, date]);

  useEffect(() => {
    load();
  }, [load]);

  const preview = rows.slice(0, 4);
  const overflow = Math.max(0, rows.length - preview.length);
  const today = date || new Date().toISOString().slice(0, 10);
  const todayLabel = new Date(today + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
  const isEmpty = !loading && rows.length === 0;

  const halfDayCount = rows.filter((r) => r.request_type === 'partial_day').length;
  const fullDayCount = rows.length - halfDayCount;

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => setExpanded(true)}
      activeOpacity={0.92}
      testID="on-leave-today-board"
    >
      {/* subtle decorative circles */}
      <View style={styles.decoCircle1} pointerEvents="none" />
      <View style={styles.decoCircle2} pointerEvents="none" />

      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.iconChip}>
            <Feather name="sun" size={16} color="#F59E0B" />
          </View>
          <View>
            <Text style={styles.title}>On leave today</Text>
            <Text style={styles.subtitle}>{todayLabel}</Text>
          </View>
        </View>
        <View style={styles.countPill}>
          {loading ? (
            <ActivityIndicator size="small" color="#F1F5F9" />
          ) : (
            <>
              <Text style={styles.countBig}>{rows.length}</Text>
              <Text style={styles.countSmall}>{rows.length === 1 ? 'person' : 'people'}</Text>
            </>
          )}
        </View>
      </View>

      {isEmpty ? (
        <View style={styles.emptyRow}>
          <View style={styles.emptyDot} />
          <View style={{ flex: 1 }}>
            <Text style={styles.emptyTitle}>No one on leave today</Text>
            <Text style={styles.emptySub}>Full team available · tap to review coverage</Text>
          </View>
          <Feather name="chevron-right" size={20} color="rgba(255,255,255,0.55)" />
        </View>
      ) : loading ? (
        <View style={styles.emptyRow}>
          <Text style={styles.emptySub}>Loading…</Text>
        </View>
      ) : (
        <>
          <View style={styles.row}>
            {preview.map((r) => (
              <AvatarBubble key={r.request_id} row={r} />
            ))}
            {overflow > 0 ? (
              <View style={{ alignItems: 'center', width: 48 }}>
                <View style={[styles.avatar, styles.avatarOverflow]}>
                  <Text style={styles.overflowText}>+{overflow}</Text>
                </View>
                <Text style={styles.avatarName}>More</Text>
              </View>
            ) : null}
            <View style={{ flex: 1 }} />
            <View style={styles.chevWrap}>
              <Feather name="arrow-right" size={16} color="#0F172A" />
            </View>
          </View>

          {(halfDayCount > 0 || fullDayCount > 0) ? (
            <View style={styles.footerRow}>
              {fullDayCount > 0 ? (
                <View style={styles.footerChip}>
                  <View style={[styles.footerDot, { backgroundColor: '#94B49F' }]} />
                  <Text style={styles.footerChipText}>{fullDayCount} full day</Text>
                </View>
              ) : null}
              {halfDayCount > 0 ? (
                <View style={styles.footerChip}>
                  <View style={[styles.footerDot, { backgroundColor: '#F59E0B' }]} />
                  <Text style={styles.footerChipText}>{halfDayCount} half day</Text>
                </View>
              ) : null}
              <View style={{ flex: 1 }} />
              <Text style={styles.footerHint}>Tap for details</Text>
            </View>
          ) : null}
        </>
      )}

      <Modal visible={expanded} transparent animationType="slide" onRequestClose={() => setExpanded(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalGrabber} />
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>On leave · {todayLabel}</Text>
                <Text style={styles.modalCount}>
                  {rows.length} {rows.length === 1 ? 'person' : 'people'}
                  {halfDayCount > 0 ? ` · ${halfDayCount} half day` : ''}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setExpanded(false)} style={styles.closeBtn} testID="on-leave-close">
                <Feather name="x" size={22} color={theme.colors.onSurface} />
              </TouchableOpacity>
            </View>

            {rows.length === 0 ? (
              <View style={styles.modalEmpty}>
                <View style={styles.modalEmptyIcon}>
                  <Feather name="users" size={26} color={theme.colors.brandPrimary} />
                </View>
                <Text style={styles.modalEmptyTitle}>No one on leave</Text>
                <Text style={styles.modalEmptySub}>The whole team is available today.</Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingVertical: 8 }}>
                {rows.map((r) => (
                  <View key={r.request_id} style={styles.modalRow}>
                    <AvatarBubble row={r} size={44} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={styles.modalName}>{r.name}</Text>
                      <Text style={styles.modalSub}>
                        {r.leave_type_name}
                        {r.request_type === 'partial_day'
                          ? ` · Half day (${r.partial_period === 'first_half' ? 'AM' : 'PM'})`
                          : r.date_from !== r.date_to
                          ? ` · ${r.date_from} → ${r.date_to}`
                          : ''}
                        {r.city ? ` · ${r.city}` : ''}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.typeBadge,
                        r.request_type === 'partial_day' ? styles.typeBadgeHalf : styles.typeBadgeFull,
                      ]}
                    >
                      <Text
                        style={[
                          styles.typeBadgeText,
                          r.request_type === 'partial_day'
                            ? styles.typeBadgeTextHalf
                            : styles.typeBadgeTextFull,
                        ]}
                      >
                        {r.request_type === 'partial_day' ? 'HALF' : 'FULL'}
                      </Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    // Deep charcoal — reads as premium, not "AI slop" purple gradient.
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    ...theme.shadow.md,
    overflow: 'hidden',
  },
  decoCircle1: {
    position: 'absolute',
    top: -30,
    right: -30,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(148,180,159,0.08)',
  },
  decoCircle2: {
    position: 'absolute',
    bottom: -50,
    left: -50,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: 'rgba(245,158,11,0.06)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(245,158,11,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
  },
  title: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: '#F8FAFC',
    letterSpacing: 0.15,
  },
  subtitle: {
    color: 'rgba(248,250,252,0.6)',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '600',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  countPill: {
    minWidth: 68,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    flexDirection: 'row',
    gap: 4,
  },
  countBig: { color: '#F8FAFC', fontWeight: '800', fontSize: 20, lineHeight: 22 },
  countSmall: { color: 'rgba(248,250,252,0.65)', fontSize: 11, fontWeight: '600', marginLeft: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  chevWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    marginLeft: 6,
    marginTop: 4,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  emptyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    marginRight: 2,
  },
  emptyTitle: {
    color: '#F8FAFC',
    fontWeight: '700',
    fontSize: 14,
  },
  emptySub: {
    color: 'rgba(248,250,252,0.6)',
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#1E293B',
    ...theme.shadow.sm,
  },
  avatarText: { fontWeight: '800' },
  avatarOverflow: {
    backgroundColor: '#0F172A',
    borderColor: '#475569',
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  overflowText: { fontSize: 13, fontWeight: '800', color: '#F1F5F9' },
  avatarName: {
    marginTop: 6,
    color: 'rgba(248,250,252,0.85)',
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  halfBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: theme.radius.pill,
    borderWidth: 1.5,
    borderColor: '#1E293B',
  },
  halfBadgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '800', letterSpacing: 0.3 },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },
  footerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  footerDot: { width: 6, height: 6, borderRadius: 3 },
  footerChipText: { color: '#F1F5F9', fontSize: 11, fontWeight: '700' },
  footerHint: { color: 'rgba(248,250,252,0.5)', fontSize: 11, fontWeight: '600', letterSpacing: 0.2 },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15,23,42,0.55)',
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.xl,
  },
  modalGrabber: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.borderStrong,
    marginBottom: theme.spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.sm,
  },
  modalTitle: {
    fontSize: theme.font.xl,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  modalCount: {
    color: theme.colors.muted,
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalEmpty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  modalEmptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  modalEmptyTitle: { fontSize: theme.font.lg, fontWeight: '800', color: theme.colors.onSurface },
  modalEmptySub: { color: theme.colors.muted, fontSize: 13 },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.divider,
  },
  modalName: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  modalSub: {
    fontSize: 12,
    color: theme.colors.muted,
    marginTop: 2,
    fontWeight: '500',
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    marginLeft: 8,
  },
  typeBadgeFull: { backgroundColor: theme.colors.brandTertiary },
  typeBadgeHalf: { backgroundColor: '#FEF3C7' },
  typeBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  typeBadgeTextFull: { color: theme.colors.brandPrimary },
  typeBadgeTextHalf: { color: '#92400E' },
});
