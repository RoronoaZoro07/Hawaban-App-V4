import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import BottomSheet from '@/src/components/BottomSheet';
import { showToast } from '@/src/components/Toast';
import { api } from '@/src/api';

export interface City {
  id: string;
  name: string;
  state: string;
}

interface Props {
  cities: City[];
  value: string | null;
  onChange: (city: City | null) => void;
  onCityAdded?: (city: City) => void;
  allowAdd?: boolean;
  placeholder?: string;
  label?: string;
  testID?: string;
}

/**
 * Dropdown-based city picker backed by the master `cities` collection.
 * When `allowAdd` is true (super_admin only in this app), an "Add new city"
 * row lets the user create a new one inline; the backend dedupes case- and
 * whitespace-insensitively so "indore" and "Indore " reuse the same row.
 */
export function CitySelect({
  cities,
  value,
  onChange,
  onCityAdded,
  allowAdd = false,
  placeholder = 'Select city',
  label = 'City',
  testID,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [addMode, setAddMode] = useState(false);
  const [addName, setAddName] = useState('');
  const [addState, setAddState] = useState('');
  const [busy, setBusy] = useState(false);

  const selected = useMemo(
    () => cities.find((c) => c.id === value) || null,
    [cities, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cities;
    return cities.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || (c.state || '').toLowerCase().includes(q),
    );
  }, [cities, query]);

  const reset = () => {
    setAddMode(false);
    setAddName('');
    setAddState('');
    setQuery('');
  };

  const submitAdd = useCallback(async () => {
    const name = addName.trim();
    const state = addState.trim();
    if (!name) {
      showToast('Enter a city name', 'error');
      return;
    }
    if (!state) {
      showToast('Enter a state', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = (await api.createCity({ name, state })) as City;
      showToast(`City "${created.name}" ready`, 'success');
      onCityAdded?.(created);
      onChange(created);
      setOpen(false);
      reset();
    } catch (e: any) {
      showToast(e.message || 'Failed to save city', 'error');
    } finally {
      setBusy(false);
    }
  }, [addName, addState, onCityAdded, onChange]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        style={styles.trigger}
        onPress={() => setOpen(true)}
        activeOpacity={0.85}
        testID={testID}
      >
        <Feather name="map-pin" size={16} color={theme.colors.muted} />
        <Text style={[styles.triggerText, !selected && styles.placeholder]} numberOfLines={1}>
          {selected ? `${selected.name}${selected.state ? `, ${selected.state}` : ''}` : placeholder}
        </Text>
        <Feather name="chevron-down" size={16} color={theme.colors.muted} />
      </TouchableOpacity>

      <BottomSheet
        visible={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title={addMode ? 'Add new city' : 'Select city'}
      >
        {addMode ? (
          <View testID={`${testID || 'city-select'}-add-form`}>
            <Text style={styles.helperText}>
              City names are matched case-insensitively — no duplicates possible.
            </Text>
            <Text style={styles.miniLabel}>City name</Text>
            <TextInput
              style={styles.input}
              value={addName}
              onChangeText={setAddName}
              placeholder="e.g., Bengaluru"
              placeholderTextColor={theme.colors.muted}
              autoCapitalize="words"
              testID={`${testID || 'city-select'}-add-name`}
            />
            <Text style={styles.miniLabel}>State</Text>
            <TextInput
              style={styles.input}
              value={addState}
              onChangeText={setAddState}
              placeholder="e.g., Karnataka"
              placeholderTextColor={theme.colors.muted}
              autoCapitalize="words"
              testID={`${testID || 'city-select'}-add-state`}
            />
            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionSecondary]}
                onPress={() => setAddMode(false)}
                disabled={busy}
              >
                <Text style={styles.actionSecondaryText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionPrimary]}
                onPress={submitAdd}
                disabled={busy}
                testID={`${testID || 'city-select'}-add-submit`}
              >
                {busy ? (
                  <ActivityIndicator color={theme.colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.actionPrimaryText}>Save city</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View>
            <View style={styles.searchWrap}>
              <Feather name="search" size={16} color={theme.colors.muted} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search cities"
                placeholderTextColor={theme.colors.muted}
                testID={`${testID || 'city-select'}-search`}
              />
            </View>
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {allowAdd ? (
                <TouchableOpacity
                  style={styles.addRow}
                  onPress={() => setAddMode(true)}
                  testID={`${testID || 'city-select'}-add-new`}
                >
                  <Feather name="plus" size={16} color={theme.colors.brandPrimary} />
                  <Text style={styles.addRowText}>Add new city…</Text>
                </TouchableOpacity>
              ) : null}
              {filtered.length === 0 ? (
                <Text style={styles.emptyText}>No cities match your search.</Text>
              ) : (
                filtered.map((c) => {
                  const isActive = c.id === value;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.row, isActive && styles.rowActive]}
                      onPress={() => {
                        onChange(c);
                        setOpen(false);
                        reset();
                      }}
                      testID={`${testID || 'city-select'}-option-${c.name}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.rowTitle, isActive && styles.rowTitleActive]}>
                          {c.name}
                        </Text>
                        {c.state ? <Text style={styles.rowSub}>{c.state}</Text> : null}
                      </View>
                      {isActive ? (
                        <Feather name="check" size={18} color={theme.colors.brandPrimary} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        )}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: theme.spacing.md },
  label: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: theme.colors.surface,
  },
  triggerText: {
    flex: 1,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },
  placeholder: { color: theme.colors.muted, fontWeight: '400' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: theme.spacing.md,
  },
  searchInput: {
    flex: 1,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    paddingVertical: 4,
  },
  list: { maxHeight: 380 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 6,
    backgroundColor: theme.colors.surface,
  },
  rowActive: {
    borderColor: theme.colors.brandPrimary,
    backgroundColor: theme.colors.brandTertiary,
  },
  rowTitle: { fontSize: theme.font.base, fontWeight: '700', color: theme.colors.onSurface },
  rowTitleActive: { color: theme.colors.brandPrimary },
  rowSub: { marginTop: 2, fontSize: theme.font.sm, color: theme.colors.muted },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.brandPrimary,
    marginBottom: 8,
    backgroundColor: theme.colors.brandTertiary,
  },
  addRowText: { color: theme.colors.brandPrimary, fontWeight: '800' },
  emptyText: {
    paddingVertical: 24,
    textAlign: 'center',
    color: theme.colors.muted,
  },
  helperText: {
    color: theme.colors.muted,
    marginBottom: theme.spacing.md,
    lineHeight: 20,
  },
  miniLabel: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: theme.colors.surface,
    color: theme.colors.onSurface,
    fontSize: theme.font.base,
    marginBottom: theme.spacing.md,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: theme.spacing.sm,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPrimary: {
    backgroundColor: theme.colors.brandPrimary,
  },
  actionPrimaryText: {
    color: theme.colors.onBrandPrimary,
    fontWeight: '800',
    fontSize: theme.font.base,
  },
  actionSecondary: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  actionSecondaryText: {
    color: theme.colors.onSurface,
    fontWeight: '700',
    fontSize: theme.font.base,
  },
});

export default CitySelect;
