import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

export interface Region {
  id: string;
  name: string;
  city_id: string;
  city_name?: string;
}

interface Props {
  cityId: string | null;
  cityLabel?: string | null;
  value: string | null; // region_id
  onChange: (region: Region | null) => void;
  allowAdd?: boolean;
  allowClear?: boolean;
  placeholder?: string;
  label?: string;
  testID?: string;
}

/**
 * Region dropdown scoped to a specific city. Regions are canonicalised
 * server-side (case/whitespace-insensitive dedup within a city_id) so this
 * dropdown is the single source of truth. Pass `allowAdd` for roles that can
 * create new regions inline (super_admin + sales_manager).
 */
export function RegionSelect({
  cityId,
  cityLabel,
  value,
  onChange,
  allowAdd = false,
  allowClear = true,
  placeholder = 'Select region',
  label = 'Region',
  testID,
}: Props) {
  const [regions, setRegions] = useState<Region[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [addMode, setAddMode] = useState(false);
  const [addName, setAddName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!cityId) {
      setRegions([]);
      return;
    }
    setLoading(true);
    try {
      const list = await api.listRegions(cityId);
      setRegions(list as Region[]);
    } catch {
      // silent — the dropdown will just show empty
    } finally {
      setLoading(false);
    }
  }, [cityId]);

  useEffect(() => {
    load();
  }, [load]);

  const selected = useMemo(
    () => regions.find((r) => r.id === value) || null,
    [regions, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return regions;
    return regions.filter((r) => r.name.toLowerCase().includes(q));
  }, [regions, query]);

  const reset = () => {
    setAddMode(false);
    setAddName('');
    setQuery('');
  };

  const submitAdd = useCallback(async () => {
    const name = addName.trim();
    if (!name) {
      showToast('Enter a region name', 'error');
      return;
    }
    if (!cityId) {
      showToast('Pick a city first', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = (await api.createRegion({ name, city_id: cityId })) as Region;
      showToast(`Region "${created.name}" ready`, 'success');
      onChange(created);
      // Refresh local list so it appears immediately.
      await load();
      setOpen(false);
      reset();
    } catch (e: any) {
      showToast(e.message || 'Failed to save region', 'error');
    } finally {
      setBusy(false);
    }
  }, [addName, cityId, onChange, load]);

  const disabled = !cityId;

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        style={[styles.trigger, disabled && styles.triggerDisabled]}
        onPress={() => {
          if (disabled) return;
          setOpen(true);
        }}
        activeOpacity={disabled ? 1 : 0.85}
        disabled={disabled}
        testID={testID}
      >
        <Feather name="map" size={16} color={theme.colors.muted} />
        <Text style={[styles.triggerText, !selected && styles.placeholder]} numberOfLines={1}>
          {disabled ? 'Pick a city first' : selected ? selected.name : placeholder}
        </Text>
        {allowClear && selected ? (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              onChange(null);
            }}
            style={styles.clearBtn}
            testID={`${testID || 'region-select'}-clear`}
          >
            <Feather name="x" size={14} color={theme.colors.muted} />
          </TouchableOpacity>
        ) : (
          <Feather name="chevron-down" size={16} color={theme.colors.muted} />
        )}
      </TouchableOpacity>

      <BottomSheet
        visible={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title={addMode ? 'Add new region' : `Select region${cityLabel ? ` · ${cityLabel}` : ''}`}
      >
        {addMode ? (
          <View testID={`${testID || 'region-select'}-add-form`}>
            <Text style={styles.helperText}>
              Regions are matched case-insensitively within {cityLabel || 'this city'} — no duplicates.
            </Text>
            <Text style={styles.miniLabel}>Region name</Text>
            <TextInput
              style={styles.input}
              value={addName}
              onChangeText={setAddName}
              placeholder="e.g., West Zone, Sector 5"
              placeholderTextColor={theme.colors.muted}
              autoCapitalize="words"
              testID={`${testID || 'region-select'}-add-name`}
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
                testID={`${testID || 'region-select'}-add-submit`}
              >
                {busy ? (
                  <ActivityIndicator color={theme.colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.actionPrimaryText}>Save region</Text>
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
                placeholder="Search regions"
                placeholderTextColor={theme.colors.muted}
                testID={`${testID || 'region-select'}-search`}
              />
            </View>
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {allowAdd ? (
                <TouchableOpacity
                  style={styles.addRow}
                  onPress={() => setAddMode(true)}
                  testID={`${testID || 'region-select'}-add-new`}
                >
                  <Feather name="plus" size={16} color={theme.colors.brandPrimary} />
                  <Text style={styles.addRowText}>Add new region…</Text>
                </TouchableOpacity>
              ) : null}
              {loading ? (
                <ActivityIndicator color={theme.colors.brandPrimary} style={{ marginTop: 24 }} />
              ) : filtered.length === 0 ? (
                <Text style={styles.emptyText}>
                  {regions.length === 0
                    ? `No regions in ${cityLabel || 'this city'} yet.`
                    : 'No regions match your search.'}
                </Text>
              ) : (
                filtered.map((r) => {
                  const isActive = r.id === value;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      style={[styles.row, isActive && styles.rowActive]}
                      onPress={() => {
                        onChange(r);
                        setOpen(false);
                        reset();
                      }}
                      testID={`${testID || 'region-select'}-option-${r.name}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.rowTitle, isActive && styles.rowTitleActive]}>
                          {r.name}
                        </Text>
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
  triggerDisabled: { opacity: 0.55 },
  triggerText: {
    flex: 1,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },
  placeholder: { color: theme.colors.muted, fontWeight: '400' },
  clearBtn: { padding: 4 },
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
  actionPrimary: { backgroundColor: theme.colors.brandPrimary },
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

export default RegionSelect;
