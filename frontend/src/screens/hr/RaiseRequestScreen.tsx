import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';

interface LeaveType {
  id: string;
  name: string;
  annual_days: number;
}

interface Balance {
  id: string;
  leave_type_id: string;
  leave_type_name: string;
  allocated: number;
  used: number;
  remaining: number;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysISO(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  const d0 = new Date(a + 'T00:00:00Z').getTime();
  const d1 = new Date(b + 'T00:00:00Z').getTime();
  if (isNaN(d0) || isNaN(d1) || d1 < d0) return 0;
  return Math.floor((d1 - d0) / (24 * 3600 * 1000)) + 1;
}

export default function RaiseRequestScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const initialMode = params?.mode === 'leave' ? 'leave' : 'leave';

  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const [requestType, setRequestType] = useState<'leave' | 'partial_day'>(initialMode as any);
  const [typeId, setTypeId] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>(todayISO());
  const [dateTo, setDateTo] = useState<string>(todayISO());
  const [partial, setPartial] = useState<'first_half' | 'second_half'>('first_half');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      const [t, b] = await Promise.all([api.hrListLeaveTypes(), api.hrListLeaveBalances({})]);
      setTypes(t);
      setBalances(b);
      if (t.length > 0 && !typeId) setTypeId(t[0].id);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load leave types', 'error');
    } finally {
      setLoading(false);
    }
  }, [typeId]);

  useEffect(() => {
    load();
  }, [load]);

  const balForType = useMemo(
    () => balances.find((b) => b.leave_type_id === typeId),
    [balances, typeId]
  );

  const daysCount = useMemo(() => {
    if (requestType === 'partial_day') return 0.5;
    return daysBetween(dateFrom, dateTo);
  }, [requestType, dateFrom, dateTo]);

  const canSubmit = typeId && daysCount > 0 && !busy;

  const submit = async () => {
    if (!typeId) {
      showToast('Pick a leave type', 'error');
      return;
    }
    if (requestType === 'leave' && daysCount <= 0) {
      showToast('End date must be on or after start date', 'error');
      return;
    }
    if (balForType && daysCount > balForType.remaining + 1e-9) {
      showToast(
        `Not enough ${balForType.leave_type_name} balance: need ${daysCount}, have ${balForType.remaining}`,
        'error'
      );
      return;
    }
    setBusy(true);
    try {
      await api.hrCreateRequest({
        request_type: requestType,
        leave_type_id: typeId,
        date_from: dateFrom,
        date_to: requestType === 'partial_day' ? dateFrom : dateTo,
        partial_period: requestType === 'partial_day' ? partial : undefined,
        reason: reason.trim() || undefined,
      });
      showToast('Request submitted', 'success');
      router.back();
    } catch (e: any) {
      showToast(e?.message || 'Failed to submit', 'error');
    } finally {
      setBusy(false);
    }
  };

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
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="raise-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {initialMode === 'leave' ? 'Apply Leave' : 'Raise Request'}
        </Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {types.length === 0 ? (
            <View style={styles.emptyBox}>
              <Feather name="alert-triangle" size={22} color="#F59E0B" />
              <Text style={styles.emptyText}>
                No leave types are configured yet. Ask a Super Admin to add them from HR Settings.
              </Text>
            </View>
          ) : (
            <>
              <Text style={styles.label}>REQUEST TYPE</Text>
              <View style={styles.segRow}>
                <TouchableOpacity
                  style={[styles.seg, requestType === 'leave' && styles.segActive]}
                  onPress={() => setRequestType('leave')}
                  testID="rt-leave"
                >
                  <Text style={[styles.segText, requestType === 'leave' && styles.segTextActive]}>
                    Full-day Leave
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.seg, requestType === 'partial_day' && styles.segActive]}
                  onPress={() => setRequestType('partial_day')}
                  testID="rt-partial"
                >
                  <Text
                    style={[styles.segText, requestType === 'partial_day' && styles.segTextActive]}
                  >
                    Partial Day (½)
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>LEAVE TYPE</Text>
              <View style={styles.chipRow}>
                {types.map((t) => {
                  const active = t.id === typeId;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setTypeId(t.id)}
                      testID={`rt-type-${t.name}`}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {balForType ? (
                <Text style={styles.hint}>
                  Balance: {balForType.remaining} of {balForType.allocated} {balForType.leave_type_name} days remaining
                </Text>
              ) : null}

              {requestType === 'leave' ? (
                <>
                  <Text style={styles.label}>FROM (YYYY-MM-DD)</Text>
                  <View style={styles.dateRow}>
                    <TextInput
                      style={styles.input}
                      value={dateFrom}
                      onChangeText={setDateFrom}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor="#64748B"
                      keyboardType="numbers-and-punctuation"
                      testID="rt-date-from"
                    />
                    <TouchableOpacity
                      style={styles.stepBtn}
                      onPress={() => setDateFrom(addDaysISO(dateFrom, 1))}
                    >
                      <Feather name="chevron-right" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.label}>TO (YYYY-MM-DD)</Text>
                  <View style={styles.dateRow}>
                    <TextInput
                      style={styles.input}
                      value={dateTo}
                      onChangeText={setDateTo}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor="#64748B"
                      keyboardType="numbers-and-punctuation"
                      testID="rt-date-to"
                    />
                    <TouchableOpacity
                      style={styles.stepBtn}
                      onPress={() => setDateTo(addDaysISO(dateTo, 1))}
                    >
                      <Feather name="chevron-right" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.hint}>Total: {daysCount} day{daysCount === 1 ? '' : 's'}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.label}>DATE (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.input}
                    value={dateFrom}
                    onChangeText={setDateFrom}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="#64748B"
                    keyboardType="numbers-and-punctuation"
                    testID="rt-date-partial"
                  />
                  <Text style={styles.label}>HALF</Text>
                  <View style={styles.segRow}>
                    <TouchableOpacity
                      style={[styles.seg, partial === 'first_half' && styles.segActive]}
                      onPress={() => setPartial('first_half')}
                      testID="rt-first-half"
                    >
                      <Text style={[styles.segText, partial === 'first_half' && styles.segTextActive]}>
                        First half (AM)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.seg, partial === 'second_half' && styles.segActive]}
                      onPress={() => setPartial('second_half')}
                      testID="rt-second-half"
                    >
                      <Text style={[styles.segText, partial === 'second_half' && styles.segTextActive]}>
                        Second half (PM)
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.hint}>Counts as 0.5 days</Text>
                </>
              )}

              <Text style={styles.label}>REASON (OPTIONAL)</Text>
              <TextInput
                style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
                value={reason}
                onChangeText={setReason}
                placeholder="Add a short reason to help your manager decide"
                placeholderTextColor="#64748B"
                multiline
                testID="rt-reason"
              />

              <TouchableOpacity
                style={[styles.submit, !canSubmit && styles.submitDisabled]}
                onPress={submit}
                disabled={!canSubmit}
                testID="rt-submit"
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitText}>Submit request</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: theme.font.xl,
    fontWeight: '700',
    textAlign: 'center',
  },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  label: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 16,
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#334155',
    color: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  hint: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 6,
  },
  segRow: { flexDirection: 'row', gap: 8 },
  seg: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  segActive: {
    backgroundColor: 'rgba(245,158,11,0.12)',
    borderColor: '#F59E0B',
  },
  segText: { color: '#94A3B8', fontWeight: '700', fontSize: 13 },
  segTextActive: { color: '#F59E0B' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    height: 36,
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  chipActive: {
    backgroundColor: 'rgba(139,92,246,0.15)',
    borderColor: '#A78BFA',
  },
  chipText: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: '#A78BFA', fontWeight: '800' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  submit: {
    backgroundColor: '#F59E0B',
    borderRadius: theme.radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 32,
  },
  submitDisabled: { opacity: 0.5 },
  submitText: { color: '#0B1220', fontWeight: '800', fontSize: 16 },
  emptyBox: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#1E293B',
    borderRadius: theme.radius.md,
    padding: 16,
    alignItems: 'flex-start',
    marginTop: 24,
  },
  emptyText: { color: '#E5E7EB', fontSize: 14, flex: 1, lineHeight: 20 },
});
