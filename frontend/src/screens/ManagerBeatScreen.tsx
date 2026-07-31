import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  ScrollView,
  Modal,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import BottomSheet from '@/src/components/BottomSheet';
import { showToast } from '@/src/components/Toast';

interface BeatRow {
  visit_id: string;
  salesman: { id: string; name: string; email: string };
  dealer_id: string;
  dealer_name: string;
  date: string;
  status: string;
  is_future?: boolean;
  check_in_at?: string | null;
  check_in_lat?: number | null;
  check_in_lng?: number | null;
  check_out_at?: string | null;
  check_out_lat?: number | null;
  check_out_lng?: number | null;
  photo_count: number;
  first_photo?: string | null;
  order_count: number;
  order_total: number;
  paid_total: number;
  payment_status: 'paid' | 'partial' | 'unpaid' | 'no_order';
}

interface Salesman {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
}

type StatusFilter = 'all' | 'pending' | 'in_progress' | 'visited';
type PaymentFilter = 'all' | 'paid' | 'partial' | 'unpaid' | 'no_order';
type RangePreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: 'All statuses',
  pending: 'Pending',
  in_progress: 'In progress',
  visited: 'Visited',
};
const PAYMENT_LABEL: Record<PaymentFilter, string> = {
  all: 'All payments',
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
  no_order: 'No order booked',
};
const RANGE_LABEL: Record<RangePreset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This week',
  month: 'This month',
  custom: 'Custom',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseISO(s: string): Date {
  return new Date(s + 'T00:00:00');
}
function formatDate(iso: string): string {
  const d = parseISO(iso);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function formatCoord(lat?: number | null, lng?: number | null): string {
  if (lat == null || lng == null) return '—';
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}
function sameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

function buildMonthGrid(monthDate: Date): { iso: string; day: number; inMonth: boolean }[] {
  const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const startWeekday = first.getDay(); // 0 = Sunday
  const startDate = new Date(first);
  startDate.setDate(first.getDate() - startWeekday);
  const cells: { iso: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    cells.push({
      iso: toISO(d),
      day: d.getDate(),
      inMonth: sameMonth(d, monthDate),
    });
  }
  return cells;
}

export default function ManagerBeatScreen() {
  const router = useRouter();
  const [salesmen, setSalesmen] = useState<Salesman[]>([]);
  const [salesmanId, setSalesmanId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [preset, setPreset] = useState<RangePreset>('today');
  const [dateFrom, setDateFrom] = useState<string>(todayISO());
  const [dateTo, setDateTo] = useState<string>(todayISO());

  const [rows, setRows] = useState<BeatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [monthCursor, setMonthCursor] = useState<Date>(new Date());
  const [rangePickStep, setRangePickStep] = useState<'from' | 'to'>('from');

  const [statusSheet, setStatusSheet] = useState(false);
  const [paymentSheet, setPaymentSheet] = useState(false);
  const [salesmanSheet, setSalesmanSheet] = useState(false);

  const loadStatics = useCallback(async () => {
    try {
      const users = await api.listUsers();
      const active = (users as Salesman[]).filter((u) => u.role === 'salesman' && u.active);
      setSalesmen(active);
    } catch (e: any) {
      showToast(e.message || 'Failed to load salesmen', 'error');
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const params: any = {};
      if (dateFrom === dateTo) {
        params.date = dateFrom;
      } else {
        params.date_from = dateFrom;
        params.date_to = dateTo;
      }
      if (salesmanId) params.salesman_id = salesmanId;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (paymentFilter !== 'all') params.payment_status = paymentFilter;
      const res = await api.managerBeat(params);
      setRows(res.rows as BeatRow[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load beat', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dateFrom, dateTo, salesmanId, statusFilter, paymentFilter]);

  useEffect(() => {
    loadStatics();
  }, [loadStatics]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const applyPreset = (p: RangePreset) => {
    setPreset(p);
    const now = new Date();
    if (p === 'today') {
      const t = todayISO();
      setDateFrom(t);
      setDateTo(t);
    } else if (p === 'yesterday') {
      const y = new Date(now);
      y.setDate(now.getDate() - 1);
      const s = toISO(y);
      setDateFrom(s);
      setDateTo(s);
    } else if (p === 'week') {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay()); // Sunday
      setDateFrom(toISO(start));
      setDateTo(todayISO());
    } else if (p === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setDateFrom(toISO(start));
      setDateTo(todayISO());
    } else if (p === 'custom') {
      setCalendarOpen(true);
      setRangePickStep('from');
    }
  };

  const shiftDate = (days: number) => {
    if (dateFrom === dateTo) {
      const d = parseISO(dateFrom);
      d.setDate(d.getDate() + days);
      const s = toISO(d);
      setDateFrom(s);
      setDateTo(s);
      setPreset('custom');
    }
  };

  const openCalendarForCustom = () => {
    setPreset('custom');
    setRangePickStep('from');
    setMonthCursor(parseISO(dateFrom));
    setCalendarOpen(true);
  };

  const onPickCalendarDay = (iso: string) => {
    if (rangePickStep === 'from') {
      setDateFrom(iso);
      setDateTo(iso); // reset to single-day until user picks 'to'
      setRangePickStep('to');
    } else {
      // Ensure order
      if (iso < dateFrom) {
        setDateTo(dateFrom);
        setDateFrom(iso);
      } else {
        setDateTo(iso);
      }
      setPreset('custom');
      setCalendarOpen(false);
    }
  };

  const totalOrders = rows.reduce((s, r) => s + r.order_total, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paid_total, 0);
  const doneCount = rows.filter((r) => r.status === 'visited').length;
  const upcomingCount = rows.filter((r) => r.is_future).length;

  const statusColor = (s: string) =>
    s === 'visited' ? theme.colors.success : s === 'in_progress' ? theme.colors.warning : theme.colors.info;
  const statusLabel = (s: string) => (s === 'visited' ? 'Visited' : s === 'in_progress' ? 'In progress' : 'Pending');

  const payColor = (s: string) =>
    s === 'paid' ? theme.colors.success : s === 'partial' ? theme.colors.warning : s === 'unpaid' ? theme.colors.error : theme.colors.muted;
  const payLabel = (s: string) => (s === 'paid' ? 'Paid' : s === 'partial' ? 'Partial' : s === 'unpaid' ? 'Unpaid' : 'No order');

  const dateLabel = useMemo(() => {
    if (dateFrom === dateTo) {
      return dateFrom === todayISO() ? 'Today' : formatDate(dateFrom);
    }
    return `${formatDate(dateFrom)} → ${formatDate(dateTo)}`;
  }, [dateFrom, dateTo]);

  const salesmanLabel = salesmanId
    ? salesmen.find((s) => s.id === salesmanId)?.name || 'Salesman'
    : 'All salesmen';

  const renderRow = ({ item }: { item: BeatRow }) => {
    const sColor = statusColor(item.status);
    const pColor = payColor(item.payment_status);
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.9}
        onPress={() => router.push(`/visit/${item.visit_id}`)}
        testID={`beat-row-${item.dealer_name}`}
      >
        <View style={styles.cardTop}>
          {item.first_photo ? (
            <Image source={{ uri: item.first_photo }} style={styles.thumb} resizeMode="cover" />
          ) : (
            <View style={[styles.thumb, styles.thumbPlaceholder]}>
              <Feather name="camera" size={18} color={theme.colors.muted} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <View style={styles.dealerRow}>
              <Text style={styles.dealer} numberOfLines={1}>{item.dealer_name}</Text>
              {item.is_future ? (
                <View style={styles.futureBadge}>
                  <Feather name="lock" size={10} color={theme.colors.accent} />
                  <Text style={styles.futureBadgeText}>Upcoming</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.salesman} numberOfLines={1}>
              <Feather name="user" size={11} color={theme.colors.muted} /> {item.salesman?.name || 'Unassigned'} · {formatDate(item.date)}
            </Text>
            <View style={styles.pillRow}>
              <View style={[styles.pill, { backgroundColor: `${sColor}18` }]} testID={`beat-status-${item.dealer_name}`}>
                <View style={[styles.dot, { backgroundColor: sColor }]} />
                <Text style={[styles.pillText, { color: sColor }]}>{statusLabel(item.status)}</Text>
              </View>
              {item.order_count > 0 ? (
                <View style={[styles.pill, { backgroundColor: `${pColor}18` }]} testID={`beat-pay-${item.dealer_name}`}>
                  <View style={[styles.dot, { backgroundColor: pColor }]} />
                  <Text style={[styles.pillText, { color: pColor }]}>{payLabel(item.payment_status)}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.detailsGrid}>
          <Detail icon="log-in" label="Check-in" value={formatTime(item.check_in_at)} />
          <Detail icon="log-out" label="Check-out" value={formatTime(item.check_out_at)} />
          <Detail
            icon="map-pin"
            label="GPS"
            value={formatCoord(item.check_in_lat, item.check_in_lng)}
          />
          <Detail
            icon="shopping-cart"
            label="Order total"
            value={item.order_count ? `₹${item.order_total.toFixed(0)}` : '—'}
          />
        </View>
      </TouchableOpacity>
    );
  };

  // Calendar grid
  const gridCells = useMemo(() => buildMonthGrid(monthCursor), [monthCursor]);
  const monthLabel = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader title="Team beat" subtitle="Filter, calendar, and drill in" showBell />

      <View style={styles.controlBar}>
        {/* Top row: date navigator + calendar button */}
        <View style={styles.dateNav}>
          <TouchableOpacity
            onPress={() => shiftDate(-1)}
            style={styles.dateBtn}
            testID="beat-date-prev"
            activeOpacity={0.85}
            disabled={dateFrom !== dateTo}
          >
            <Feather name="chevron-left" size={18} color={dateFrom === dateTo ? theme.colors.onSurface : theme.colors.muted} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={openCalendarForCustom}
            style={styles.datePill}
            testID="beat-date-picker-btn"
            activeOpacity={0.85}
          >
            <Feather name="calendar" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.dateText} numberOfLines={1}>{dateLabel}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => shiftDate(1)}
            style={styles.dateBtn}
            testID="beat-date-next"
            activeOpacity={0.85}
            disabled={dateFrom !== dateTo}
          >
            <Feather name="chevron-right" size={18} color={dateFrom === dateTo ? theme.colors.onSurface : theme.colors.muted} />
          </TouchableOpacity>
        </View>

        {/* Preset chip row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.presetRow}
        >
          {(Object.keys(RANGE_LABEL) as RangePreset[]).map((p) => {
            const active = preset === p;
            return (
              <TouchableOpacity
                key={p}
                onPress={() => applyPreset(p)}
                style={[styles.presetChip, active && styles.presetChipActive]}
                testID={`beat-preset-${p}`}
                activeOpacity={0.85}
              >
                {p === 'custom' ? (
                  <Feather name="calendar" size={12} color={active ? theme.colors.onBrandPrimary : theme.colors.muted} />
                ) : null}
                <Text style={[styles.presetText, active && styles.presetTextActive]}>{RANGE_LABEL[p]}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Dropdown filter row */}
        <View style={styles.dropdownRow}>
          <TouchableOpacity
            onPress={() => setSalesmanSheet(true)}
            style={styles.dropdown}
            testID="beat-salesman-dropdown"
            activeOpacity={0.85}
          >
            <Feather name="user" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.dropdownText} numberOfLines={1}>{salesmanLabel}</Text>
            <Feather name="chevron-down" size={14} color={theme.colors.muted} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setStatusSheet(true)}
            style={styles.dropdown}
            testID="beat-status-dropdown"
            activeOpacity={0.85}
          >
            <Feather name="check-square" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.dropdownText} numberOfLines={1}>{STATUS_LABEL[statusFilter]}</Text>
            <Feather name="chevron-down" size={14} color={theme.colors.muted} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setPaymentSheet(true)}
            style={styles.dropdown}
            testID="beat-payment-dropdown"
            activeOpacity={0.85}
          >
            <Feather name="credit-card" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.dropdownText} numberOfLines={1}>{PAYMENT_LABEL[paymentFilter]}</Text>
            <Feather name="chevron-down" size={14} color={theme.colors.muted} />
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <>
          {rows.length > 0 ? (
            <View style={styles.summary}>
              <Summary label="Visits" value={String(rows.length)} />
              <Summary label="Done" value={`${doneCount}/${rows.length}`} color={theme.colors.success} />
              <Summary label="Orders" value={`₹${totalOrders.toFixed(0)}`} />
              <Summary label="Collected" value={`₹${totalPaid.toFixed(0)}`} color={theme.colors.brandPrimary} />
            </View>
          ) : null}
          {upcomingCount > 0 ? (
            <View style={styles.futureNote} testID="beat-future-note">
              <Feather name="info" size={12} color={theme.colors.accent} />
              <Text style={styles.futureNoteText}>
                {upcomingCount} visit{upcomingCount === 1 ? '' : 's'} in the future — salesmen can view details but can't check in yet.
              </Text>
            </View>
          ) : null}
          <FlatList
            data={rows}
            keyExtractor={(r) => r.visit_id}
            renderItem={renderRow}
            contentContainerStyle={styles.listContent}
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
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <View style={styles.iconRing}>
                  <Feather name="map" size={40} color={theme.colors.brandPrimary} />
                </View>
                <Text style={styles.emptyTitle} testID="beat-empty">No visits match these filters</Text>
                <Text style={styles.emptySub}>
                  Try clearing a filter or picking a different date range.
                </Text>
              </View>
            }
          />
        </>
      )}

      {/* Calendar modal */}
      <Modal
        visible={calendarOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCalendarOpen(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setCalendarOpen(false)}>
          <Pressable style={styles.calendarCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.calendarHeader}>
              <View>
                <Text style={styles.calendarTitle}>
                  {rangePickStep === 'from' ? 'Pick start date' : 'Pick end date'}
                </Text>
                <Text style={styles.calendarSub}>
                  {dateFrom === dateTo ? formatDate(dateFrom) : `${formatDate(dateFrom)} → ${formatDate(dateTo)}`}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCalendarOpen(false)} testID="beat-calendar-close">
                <Feather name="x" size={20} color={theme.colors.onSurface} />
              </TouchableOpacity>
            </View>

            <View style={styles.calendarNav}>
              <TouchableOpacity
                onPress={() => {
                  const d = new Date(monthCursor);
                  d.setMonth(d.getMonth() - 1);
                  setMonthCursor(d);
                }}
                style={styles.calNavBtn}
                testID="beat-cal-prev"
              >
                <Feather name="chevron-left" size={18} color={theme.colors.onSurface} />
              </TouchableOpacity>
              <Text style={styles.calMonth}>{monthLabel}</Text>
              <TouchableOpacity
                onPress={() => {
                  const d = new Date(monthCursor);
                  d.setMonth(d.getMonth() + 1);
                  setMonthCursor(d);
                }}
                style={styles.calNavBtn}
                testID="beat-cal-next"
              >
                <Feather name="chevron-right" size={18} color={theme.colors.onSurface} />
              </TouchableOpacity>
            </View>

            <View style={styles.weekRow}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => (
                <Text key={i} style={styles.weekLabel}>{w}</Text>
              ))}
            </View>
            <View style={styles.calGrid}>
              {gridCells.map((c) => {
                const inRange = c.iso >= dateFrom && c.iso <= dateTo;
                const isStart = c.iso === dateFrom;
                const isEnd = c.iso === dateTo;
                const isToday = c.iso === todayISO();
                return (
                  <TouchableOpacity
                    key={c.iso}
                    onPress={() => onPickCalendarDay(c.iso)}
                    style={[
                      styles.calCell,
                      inRange && styles.calCellInRange,
                      (isStart || isEnd) && styles.calCellSelected,
                      !c.inMonth && { opacity: 0.35 },
                    ]}
                    testID={`beat-cal-day-${c.iso}`}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        styles.calCellText,
                        (isStart || isEnd) && styles.calCellTextSelected,
                        isToday && !isStart && !isEnd && styles.calCellTextToday,
                      ]}
                    >
                      {c.day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.calFooter}>
              <TouchableOpacity
                onPress={() => {
                  const t = todayISO();
                  setDateFrom(t);
                  setDateTo(t);
                  setPreset('today');
                  setCalendarOpen(false);
                }}
                style={styles.calFooterBtn}
                testID="beat-cal-today"
              >
                <Text style={styles.calFooterBtnText}>Jump to today</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setCalendarOpen(false)}
                style={[styles.calFooterBtn, styles.calFooterBtnPrimary]}
                testID="beat-cal-done"
              >
                <Text style={[styles.calFooterBtnText, { color: theme.colors.onBrandPrimary }]}>Done</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Salesman filter sheet */}
      <BottomSheet
        visible={salesmanSheet}
        onClose={() => setSalesmanSheet(false)}
        title="Filter by salesman"
        testID="beat-salesman-sheet"
      >
        <TouchableOpacity
          style={styles.sheetRow}
          onPress={() => {
            setSalesmanId(null);
            setSalesmanSheet(false);
          }}
          testID="beat-salesman-all"
        >
          <Feather name={!salesmanId ? 'check-circle' : 'circle'} size={18} color={!salesmanId ? theme.colors.brandPrimary : theme.colors.muted} />
          <Text style={styles.sheetRowText}>All salesmen</Text>
        </TouchableOpacity>
        {salesmen.map((s) => (
          <TouchableOpacity
            key={s.id}
            style={styles.sheetRow}
            onPress={() => {
              setSalesmanId(s.id);
              setSalesmanSheet(false);
            }}
            testID={`beat-salesman-${s.email}`}
          >
            <Feather name={salesmanId === s.id ? 'check-circle' : 'circle'} size={18} color={salesmanId === s.id ? theme.colors.brandPrimary : theme.colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetRowText}>{s.name}</Text>
              <Text style={styles.sheetRowSub}>{s.email}</Text>
            </View>
          </TouchableOpacity>
        ))}
      </BottomSheet>

      {/* Status sheet */}
      <BottomSheet
        visible={statusSheet}
        onClose={() => setStatusSheet(false)}
        title="Filter by status"
        testID="beat-status-sheet"
      >
        {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((s) => (
          <TouchableOpacity
            key={s}
            style={styles.sheetRow}
            onPress={() => {
              setStatusFilter(s);
              setStatusSheet(false);
            }}
            testID={`beat-status-opt-${s}`}
          >
            <Feather name={statusFilter === s ? 'check-circle' : 'circle'} size={18} color={statusFilter === s ? theme.colors.brandPrimary : theme.colors.muted} />
            <Text style={styles.sheetRowText}>{STATUS_LABEL[s]}</Text>
          </TouchableOpacity>
        ))}
      </BottomSheet>

      {/* Payment sheet */}
      <BottomSheet
        visible={paymentSheet}
        onClose={() => setPaymentSheet(false)}
        title="Filter by payment"
        testID="beat-payment-sheet"
      >
        {(Object.keys(PAYMENT_LABEL) as PaymentFilter[]).map((p) => (
          <TouchableOpacity
            key={p}
            style={styles.sheetRow}
            onPress={() => {
              setPaymentFilter(p);
              setPaymentSheet(false);
            }}
            testID={`beat-payment-opt-${p}`}
          >
            <Feather name={paymentFilter === p ? 'check-circle' : 'circle'} size={18} color={paymentFilter === p ? theme.colors.brandPrimary : theme.colors.muted} />
            <Text style={styles.sheetRowText}>{PAYMENT_LABEL[p]}</Text>
          </TouchableOpacity>
        ))}
      </BottomSheet>
    </SafeAreaView>
  );
}

function Detail({ icon, label, value }: { icon: keyof typeof Feather.glyphMap; label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <Feather name={icon} size={12} color={theme.colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue} numberOfLines={1}>{value}</Text>
      </View>
    </View>
  );
}

function Summary({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.summaryCard}>
      <Text style={[styles.summaryNum, color ? { color } : null]}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  controlBar: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    gap: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    paddingBottom: theme.spacing.md,
    backgroundColor: theme.colors.surface,
  },
  dateNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
  },
  dateBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.brandTertiary,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 10,
    borderRadius: theme.radius.pill,
    minWidth: 200,
    justifyContent: 'center',
    flex: 1,
  },
  dateText: {
    color: theme.colors.brandPrimary,
    fontSize: theme.font.base,
    fontWeight: '700',
  },

  presetRow: {
    gap: 8,
    alignItems: 'center',
    paddingRight: theme.spacing.md,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexShrink: 0,
  },
  presetChipActive: {
    backgroundColor: theme.colors.brandPrimary,
    borderColor: theme.colors.brandPrimary,
  },
  presetText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  presetTextActive: { color: theme.colors.onBrandPrimary },

  dropdownRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dropdown: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  dropdownText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },

  summary: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: theme.colors.brandTertiary,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    gap: 2,
  },
  summaryNum: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },
  summaryLabel: {
    fontSize: 11,
    color: theme.colors.onSurfaceSecondary,
    fontWeight: '600',
  },

  futureNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: theme.spacing.lg,
    marginTop: theme.spacing.md,
    padding: 10,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.accentSoft,
    borderWidth: 1,
    borderColor: theme.colors.accent,
  },
  futureNoteText: { fontSize: 11, color: theme.colors.accent, fontWeight: '700', flex: 1 },

  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    paddingBottom: 140,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceSecondary,
  },
  thumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dealerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dealer: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
    flexShrink: 1,
  },
  futureBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accentSoft,
  },
  futureBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.accent,
    textTransform: 'uppercase',
  },
  salesman: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  pillRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '700' },
  detailsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  detail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: '47%',
  },
  detailLabel: {
    fontSize: 10,
    color: theme.colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  detailValue: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },

  emptyWrap: {
    alignItems: 'center',
    padding: theme.spacing.xl,
    paddingTop: theme.spacing.xxxl,
    gap: theme.spacing.md,
  },
  iconRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  emptyTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },

  // Calendar modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  calendarCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarTitle: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  calendarSub: { fontSize: theme.font.sm, color: theme.colors.muted, marginTop: 2 },
  calendarNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonth: { fontSize: theme.font.lg, fontWeight: '700', color: theme.colors.onSurface },
  weekRow: {
    flexDirection: 'row',
  },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.muted,
    textTransform: 'uppercase',
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
  },
  calCellInRange: {
    backgroundColor: theme.colors.brandTertiary,
  },
  calCellSelected: {
    backgroundColor: theme.colors.brandPrimary,
  },
  calCellText: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },
  calCellTextSelected: {
    color: theme.colors.onBrandPrimary,
    fontWeight: '800',
  },
  calCellTextToday: {
    color: theme.colors.brandPrimary,
    fontWeight: '800',
  },
  calFooter: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  calFooterBtn: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceSecondary,
  },
  calFooterBtnPrimary: {
    backgroundColor: theme.colors.brandPrimary,
  },
  calFooterBtnText: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },

  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  sheetRowText: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },
  sheetRowSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
});
