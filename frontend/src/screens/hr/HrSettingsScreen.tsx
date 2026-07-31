import React, { useCallback, useEffect, useState } from 'react';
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
import { useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';

interface Schedule {
  start_time: string;
  end_time: string;
  late_grace_minutes: number;
  week_off_days: number[];
  timezone_offset_minutes: number;
}

interface LeaveType {
  id: string;
  name: string;
  annual_days: number;
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function HrSettingsScreen() {
  const router = useRouter();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSched, setSavingSched] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDays, setNewDays] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, t] = await Promise.all([api.hrGetSchedule(), api.hrListLeaveTypes()]);
      setSchedule(s);
      setTypes(t);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveSchedule = async () => {
    if (!schedule) return;
    setSavingSched(true);
    try {
      const updated = await api.hrUpdateSchedule({
        start_time: schedule.start_time,
        end_time: schedule.end_time,
        late_grace_minutes: schedule.late_grace_minutes,
        week_off_days: schedule.week_off_days,
        timezone_offset_minutes: schedule.timezone_offset_minutes,
      });
      setSchedule(updated);
      showToast('Schedule saved', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Failed to save', 'error');
    } finally {
      setSavingSched(false);
    }
  };

  const toggleWeekOff = (day: number) => {
    if (!schedule) return;
    const set = new Set(schedule.week_off_days);
    if (set.has(day)) set.delete(day);
    else set.add(day);
    setSchedule({ ...schedule, week_off_days: Array.from(set).sort() });
  };

  const createType = async () => {
    const name = newName.trim();
    const days = parseFloat(newDays);
    if (!name) {
      showToast('Enter a leave type name', 'error');
      return;
    }
    if (isNaN(days) || days < 0) {
      showToast('Enter valid annual days', 'error');
      return;
    }
    setCreating(true);
    try {
      const t = await api.hrCreateLeaveType({ name, annual_days: days });
      setTypes((prev) => [...prev, t]);
      setNewName('');
      setNewDays('');
      showToast('Leave type added', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Failed to add', 'error');
    } finally {
      setCreating(false);
    }
  };

  const deleteType = async (id: string) => {
    try {
      await api.hrDeleteLeaveType(id);
      setTypes((prev) => prev.filter((t) => t.id !== id));
      showToast('Deleted', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Failed to delete', 'error');
    }
  };

  if (loading || !schedule) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color="#FFFFFF" />
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="hs-back">
          <Feather name="chevron-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>HR Settings</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.section}>Shift Schedule</Text>

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>START (HH:MM)</Text>
              <TextInput
                style={styles.input}
                value={schedule.start_time}
                onChangeText={(v) => setSchedule({ ...schedule, start_time: v })}
                placeholder="09:30"
                placeholderTextColor="#64748B"
                testID="hs-start"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>END (HH:MM)</Text>
              <TextInput
                style={styles.input}
                value={schedule.end_time}
                onChangeText={(v) => setSchedule({ ...schedule, end_time: v })}
                placeholder="18:30"
                placeholderTextColor="#64748B"
                testID="hs-end"
              />
            </View>
          </View>

          <Text style={styles.label}>LATE GRACE (MINUTES)</Text>
          <TextInput
            style={styles.input}
            value={String(schedule.late_grace_minutes)}
            onChangeText={(v) =>
              setSchedule({ ...schedule, late_grace_minutes: parseInt(v || '0', 10) || 0 })
            }
            keyboardType="number-pad"
            testID="hs-grace"
          />

          <Text style={styles.label}>WEEK OFF DAYS</Text>
          <View style={styles.chipRow}>
            {DAY_LABELS.map((lbl, idx) => {
              const active = schedule.week_off_days.includes(idx);
              return (
                <TouchableOpacity
                  key={lbl}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => toggleWeekOff(idx)}
                  testID={`hs-day-${idx}`}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{lbl}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={styles.saveBtn}
            onPress={saveSchedule}
            disabled={savingSched}
            testID="hs-save-schedule"
          >
            {savingSched ? (
              <ActivityIndicator color="#0B1220" />
            ) : (
              <Text style={styles.saveText}>Save schedule</Text>
            )}
          </TouchableOpacity>

          <Text style={[styles.section, { marginTop: 32 }]}>Leave Types</Text>
          {types.length === 0 ? (
            <Text style={styles.hint}>No leave types yet. Add your first one below.</Text>
          ) : (
            types.map((t) => (
              <View key={t.id} style={styles.typeRow} testID={`hs-type-${t.id}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.typeName}>{t.name}</Text>
                  <Text style={styles.typeSub}>{t.annual_days} days per year</Text>
                </View>
                <TouchableOpacity
                  onPress={() => deleteType(t.id)}
                  style={styles.delBtn}
                  testID={`hs-del-${t.id}`}
                >
                  <Feather name="trash-2" size={18} color="#F87171" />
                </TouchableOpacity>
              </View>
            ))
          )}

          <Text style={styles.label}>NAME</Text>
          <TextInput
            style={styles.input}
            value={newName}
            onChangeText={setNewName}
            placeholder="Casual"
            placeholderTextColor="#64748B"
            testID="hs-new-name"
          />
          <Text style={styles.label}>ANNUAL DAYS</Text>
          <TextInput
            style={styles.input}
            value={newDays}
            onChangeText={setNewDays}
            placeholder="12"
            placeholderTextColor="#64748B"
            keyboardType="decimal-pad"
            testID="hs-new-days"
          />
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={createType}
            disabled={creating}
            testID="hs-add-type"
          >
            {creating ? (
              <ActivityIndicator color="#0B1220" />
            ) : (
              <Text style={styles.saveText}>Add leave type</Text>
            )}
          </TouchableOpacity>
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
  section: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 12,
  },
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
  row2: { flexDirection: 'row', gap: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: theme.radius.pill,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: 'rgba(139,92,246,0.15)', borderColor: '#A78BFA' },
  chipText: { color: '#94A3B8', fontSize: 13, fontWeight: '700' },
  chipTextActive: { color: '#A78BFA' },
  saveBtn: {
    backgroundColor: '#F59E0B',
    borderRadius: theme.radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
  },
  saveText: { color: '#0B1220', fontWeight: '800', fontSize: 15 },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  typeName: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  typeSub: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  delBtn: { padding: 8 },
  hint: { color: '#94A3B8', fontSize: 13 },
});
