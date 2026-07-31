import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import BottomSheet from '@/src/components/BottomSheet';
import ConfirmDialog from '@/src/components/ConfirmDialog';
import { EmptyState } from '@/src/components/EmptyState';
import { PrimaryButton, SelectField, ErrorText } from '@/src/components/Form';
import { showToast } from '@/src/components/Toast';

interface Salesman {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  city?: string | null;
  city_id?: string | null;
}
interface Dealer {
  id: string;
  name: string;
  address: string;
  region?: string | null;
  region_id?: string | null;
  city?: string | null;
  city_id?: string | null;
  salesman_id?: string | null;
}
interface Region {
  id: string;
  name: string;
  city_id: string;
}
interface Visit {
  id: string;
  salesman_id: string;
  dealer_id: string;
  dealer_name: string;
  date: string;
  status: string;
  check_in_at?: string | null;
  check_out_at?: string | null;
  photo_count: number;
}

type PickerMode = 'all' | 'by_region';

function todayISO(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
function formatDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export default function VisitsAssignScreen() {
  const [salesmen, setSalesmen] = useState<Salesman[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedSalesman, setSelectedSalesman] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());

  const [sheetOpen, setSheetOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<PickerMode>('all');
  const [pickedIds, setPickedIds] = useState<Set<string>>(new Set());
  const [activeRegionId, setActiveRegionId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<Visit | null>(null);
  const [confirmAssign, setConfirmAssign] = useState<{
    salesmanName: string;
    date: string;
  } | null>(null);
  const [availability, setAvailability] = useState<Record<string, any>>({});

  // Refetch availability for all listed salesmen whenever the target date changes.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!salesmen.length || !selectedDate) return;
      try {
        const res = await api.hrAvailability({
          date: selectedDate,
          salesman_ids: salesmen.map((s) => s.id),
        });
        if (!cancelled) setAvailability(res.by_salesman || {});
      } catch {
        if (!cancelled) setAvailability({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [salesmen, selectedDate]);

  const salesmanMap = useMemo(() => Object.fromEntries(salesmen.map((s) => [s.id, s])), [salesmen]);

  const selectedSalesmanCity = useMemo(() => {
    if (!selectedSalesman) return null;
    return salesmanMap[selectedSalesman]?.city || null;
  }, [selectedSalesman, salesmanMap]);

  const selectedSalesmanCityId = useMemo(() => {
    if (!selectedSalesman) return null;
    return salesmanMap[selectedSalesman]?.city_id || null;
  }, [selectedSalesman, salesmanMap]);

  // Dealers scoped to the salesman's city. Match by city_id first (canonical),
  // fall back to name for legacy rows without an id.
  const cityScopedDealers = useMemo(() => {
    if (!selectedSalesmanCityId && !selectedSalesmanCity) return dealers;
    return dealers.filter((d) => {
      if (selectedSalesmanCityId && d.city_id) return d.city_id === selectedSalesmanCityId;
      if (selectedSalesmanCity && d.city) return d.city === selectedSalesmanCity;
      // Legacy dealers with no city on the row: include them so nothing is lost.
      return !d.city && !d.city_id;
    });
  }, [dealers, selectedSalesmanCityId, selectedSalesmanCity]);

  // Regions available for the salesman's city (canonical `regions` collection).
  const cityRegions = useMemo(() => {
    if (!selectedSalesmanCityId) return [] as Region[];
    return regions.filter((r) => r.city_id === selectedSalesmanCityId);
  }, [regions, selectedSalesmanCityId]);

  const dealersInActiveRegion = useMemo(() => {
    if (!activeRegionId) return [] as Dealer[];
    const reg = cityRegions.find((r) => r.id === activeRegionId);
    if (!reg) return [];
    return cityScopedDealers.filter(
      (d) => d.region_id === reg.id || (!d.region_id && d.region === reg.name),
    );
  }, [activeRegionId, cityRegions, cityScopedDealers]);

  const loadStatics = useCallback(async () => {
    try {
      const [users, dList, regs] = await Promise.all([
        api.listUsers(),
        api.listDealers(),
        api.listRegions().catch(() => [] as Region[]),
      ]);
      const active = (users as Salesman[]).filter((u) => u.role === 'salesman' && u.active);
      setSalesmen(active);
      setDealers(dList as Dealer[]);
      setRegions(regs as Region[]);
      if (!selectedSalesman && active.length > 0) setSelectedSalesman(active[0].id);
    } catch (e: any) {
      showToast(e.message || 'Failed to load data', 'error');
    }
  }, [selectedSalesman]);

  const loadVisits = useCallback(async () => {
    if (!selectedSalesman || !selectedDate) {
      setVisits([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const list = await api.listVisits({ salesman_id: selectedSalesman, date: selectedDate });
      setVisits(list as Visit[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load visits', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedSalesman, selectedDate]);

  useEffect(() => {
    loadStatics();
  }, [loadStatics]);

  useEffect(() => {
    setLoading(true);
    loadVisits();
  }, [loadVisits]);

  const openPicker = () => {
    if (!selectedSalesman) {
      showToast('Select a salesman first', 'error');
      return;
    }
    // Pre-select already-assigned dealers so they show as "Assigned" and
    // count toward the total, but they can't be un-picked from this sheet.
    const already = new Set(visits.map((v) => v.dealer_id));
    setPickedIds(new Set(already));
    setActiveRegionId(null);
    setPickerMode('all');
    setFormError(null);
    setSheetOpen(true);
  };

  const togglePick = (id: string) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllInList = (list: Dealer[]) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      list.forEach((d) => next.add(d.id));
      return next;
    });
  };

  const deselectAllInList = (list: Dealer[]) => {
    const assigned = new Set(visits.map((v) => v.dealer_id));
    setPickedIds((prev) => {
      const next = new Set(prev);
      list.forEach((d) => {
        if (!assigned.has(d.id)) next.delete(d.id);
      });
      return next;
    });
  };

  const enterRegion = (regionId: string) => {
    setActiveRegionId(regionId);
    // Default: all dealers in the region are checked (backend spec).
    const reg = cityRegions.find((r) => r.id === regionId);
    if (!reg) return;
    const inRegion = cityScopedDealers.filter(
      (d) => d.region_id === reg.id || (!d.region_id && d.region === reg.name),
    );
    selectAllInList(inRegion);
  };

  const newlyPickedCount = useMemo(() => {
    const existing = new Set(visits.map((v) => v.dealer_id));
    return Array.from(pickedIds).filter((id) => !existing.has(id)).length;
  }, [pickedIds, visits]);

  const performAssign = async () => {
    const existing = new Set(visits.map((v) => v.dealer_id));
    const newIds = Array.from(pickedIds).filter((id) => !existing.has(id));
    setSaving(true);
    try {
      const res = await api.assignVisits({
        salesman_id: selectedSalesman as string,
        date: selectedDate,
        dealer_ids: newIds,
      });
      showToast(`Assigned ${res.assigned} visits`, 'success');
      setSheetOpen(false);
      await loadVisits();
    } catch (e: any) {
      setFormError(e.message || 'Assignment failed');
    } finally {
      setSaving(false);
      setConfirmAssign(null);
    }
  };

  const save = async () => {
    setFormError(null);
    if (!selectedSalesman) {
      return setFormError('Select a salesman first');
    }
    const existing = new Set(visits.map((v) => v.dealer_id));
    const newIds = Array.from(pickedIds).filter((id) => !existing.has(id));
    if (newIds.length === 0) {
      return setFormError('No new retailers selected. Pick at least one to assign.');
    }
    // Availability guard: full-day leave triggers a confirm dialog.
    const av = availability[selectedSalesman];
    if (av && av.request_type === 'leave') {
      setConfirmAssign({
        salesmanName: salesmanMap[selectedSalesman]?.name || 'This salesman',
        date: selectedDate,
      });
      return;
    }
    await performAssign();
  };

  const doDelete = async (v: Visit) => {
    try {
      await api.deleteVisit(v.id);
      showToast('Visit removed', 'success');
      setConfirmDelete(null);
      await loadVisits();
    } catch (e: any) {
      setConfirmDelete(null);
      showToast(e.message || 'Delete failed', 'error');
    }
  };

  const shiftDate = (days: number) => {
    const d = new Date(selectedDate + 'T00:00:00');
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setSelectedDate(`${yyyy}-${mm}-${dd}`);
  };

  const statusColor = (s: string) =>
    s === 'visited' ? theme.colors.success : s === 'in_progress' ? theme.colors.warning : theme.colors.info;
  const statusLabel = (s: string) => (s === 'visited' ? 'Visited' : s === 'in_progress' ? 'In progress' : 'Pending');

  const renderVisit = ({ item }: { item: Visit }) => {
    const color = statusColor(item.status);
    return (
      <View style={styles.visitCard} testID={`visit-card-${item.dealer_name}`}>
        <View style={styles.visitTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.visitName} numberOfLines={1}>{item.dealer_name}</Text>
            <View style={styles.metaRow}>
              <View style={[styles.statusPill, { backgroundColor: `${color}18` }]}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={[styles.statusText, { color }]}>{statusLabel(item.status)}</Text>
              </View>
              {item.photo_count > 0 ? (
                <View style={styles.meta}>
                  <Feather name="camera" size={12} color={theme.colors.muted} />
                  <Text style={styles.metaText}>{item.photo_count}</Text>
                </View>
              ) : null}
            </View>
          </View>
          <TouchableOpacity
            onPress={() => setConfirmDelete(item)}
            style={styles.deleteChip}
            testID={`visit-delete-${item.dealer_name}`}
          >
            <Feather name="trash-2" size={16} color={theme.colors.error} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderDealerRow = (d: Dealer, opts?: { forceDisabled?: boolean }) => {
    const isPicked = pickedIds.has(d.id);
    const alreadyAssigned = visits.some((v) => v.dealer_id === d.id);
    const disabled = alreadyAssigned || !!opts?.forceDisabled;
    return (
      <TouchableOpacity
        key={d.id}
        onPress={() => {
          if (alreadyAssigned) return;
          togglePick(d.id);
        }}
        disabled={alreadyAssigned}
        style={[
          styles.pickerItem,
          isPicked && styles.pickerItemPicked,
          disabled && styles.pickerItemDisabled,
        ]}
        testID={`assign-dealer-${d.name}`}
      >
        <View style={[styles.checkbox, !isPicked && styles.checkboxUnchecked]}>
          {isPicked ? (
            <Feather name="check" size={14} color={theme.colors.onBrandPrimary} />
          ) : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.pickerName}>{d.name}</Text>
          {d.address ? (
            <Text style={styles.pickerSub} numberOfLines={1}>{d.address}</Text>
          ) : null}
        </View>
        {alreadyAssigned ? (
          <Text style={styles.assignedTag}>Assigned</Text>
        ) : null}
      </TouchableOpacity>
    );
  };

  // ---- Sheet contents ----
  const allListPickedCount = useMemo(() => {
    const assigned = new Set(visits.map((v) => v.dealer_id));
    return cityScopedDealers.filter((d) => pickedIds.has(d.id) && !assigned.has(d.id)).length;
  }, [cityScopedDealers, pickedIds, visits]);

  const renderModeSwitch = () => (
    <View style={styles.modeSwitch} testID="assign-mode-switch">
      <TouchableOpacity
        style={[styles.modeBtn, pickerMode === 'all' && styles.modeBtnActive]}
        onPress={() => {
          setPickerMode('all');
          setActiveRegionId(null);
        }}
        testID="assign-mode-all"
      >
        <Feather
          name="grid"
          size={14}
          color={pickerMode === 'all' ? theme.colors.onBrandPrimary : theme.colors.muted}
        />
        <Text style={[styles.modeBtnText, pickerMode === 'all' && styles.modeBtnTextActive]}>
          All in city
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.modeBtn, pickerMode === 'by_region' && styles.modeBtnActive]}
        onPress={() => {
          setPickerMode('by_region');
          setActiveRegionId(null);
        }}
        testID="assign-mode-region"
        disabled={cityRegions.length === 0}
      >
        <Feather
          name="map"
          size={14}
          color={
            cityRegions.length === 0
              ? theme.colors.muted
              : pickerMode === 'by_region'
                ? theme.colors.onBrandPrimary
                : theme.colors.muted
          }
        />
        <Text
          style={[
            styles.modeBtnText,
            pickerMode === 'by_region' && styles.modeBtnTextActive,
            cityRegions.length === 0 && { opacity: 0.5 },
          ]}
        >
          By region{cityRegions.length ? ` (${cityRegions.length})` : ''}
        </Text>
      </TouchableOpacity>
    </View>
  );

  const renderAllMode = () => (
    <View>
      <View style={styles.selectAllRow}>
        <Text style={styles.pickerHint} testID="assign-city-hint">
          {selectedSalesmanCity
            ? `Retailers in ${selectedSalesmanCity} · ${cityScopedDealers.length}`
            : `All retailers · ${cityScopedDealers.length}`}
        </Text>
        {cityScopedDealers.length > 0 ? (
          <TouchableOpacity
            style={styles.selectAllBtn}
            onPress={() => {
              if (allListPickedCount === cityScopedDealers.filter((d) => !visits.some((v) => v.dealer_id === d.id)).length && allListPickedCount > 0) {
                deselectAllInList(cityScopedDealers);
              } else {
                selectAllInList(cityScopedDealers);
              }
            }}
            testID="assign-select-all"
          >
            <Feather
              name={allListPickedCount > 0 ? 'check-square' : 'square'}
              size={14}
              color={theme.colors.brandPrimary}
            />
            <Text style={styles.selectAllText}>
              {allListPickedCount > 0 ? 'Clear' : 'Select all'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {cityScopedDealers.length === 0 ? (
        <Text style={styles.emptyPicker}>
          {selectedSalesmanCity
            ? `No retailers in ${selectedSalesmanCity} yet. Add retailers first, then come back to assign visits.`
            : 'No retailers yet. Add retailers first, then come back to assign visits.'}
        </Text>
      ) : (
        <View style={styles.pickerList}>{cityScopedDealers.map((d) => renderDealerRow(d))}</View>
      )}
    </View>
  );

  const renderRegionMode = () => {
    if (activeRegionId) {
      const reg = cityRegions.find((r) => r.id === activeRegionId);
      const total = dealersInActiveRegion.length;
      const assigned = new Set(visits.map((v) => v.dealer_id));
      const inRegionSelected = dealersInActiveRegion.filter((d) => pickedIds.has(d.id) && !assigned.has(d.id)).length;
      return (
        <View>
          <View style={styles.regionHeaderRow}>
            <TouchableOpacity
              onPress={() => setActiveRegionId(null)}
              style={styles.regionBackBtn}
              testID="assign-region-back"
            >
              <Feather name="chevron-left" size={16} color={theme.colors.brandPrimary} />
              <Text style={styles.regionBackText}>All regions</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.selectAllRow}>
            <Text style={styles.pickerHint}>
              {reg?.name} · {total} retailer{total === 1 ? '' : 's'} · {inRegionSelected} picked
            </Text>
            <TouchableOpacity
              style={styles.selectAllBtn}
              onPress={() => {
                if (inRegionSelected === total - dealersInActiveRegion.filter((d) => assigned.has(d.id)).length && inRegionSelected > 0) {
                  deselectAllInList(dealersInActiveRegion);
                } else {
                  selectAllInList(dealersInActiveRegion);
                }
              }}
              testID="assign-region-select-all"
            >
              <Feather
                name={inRegionSelected > 0 ? 'check-square' : 'square'}
                size={14}
                color={theme.colors.brandPrimary}
              />
              <Text style={styles.selectAllText}>{inRegionSelected > 0 ? 'Clear' : 'Select all'}</Text>
            </TouchableOpacity>
          </View>
          {total === 0 ? (
            <Text style={styles.emptyPicker}>No retailers in this region yet.</Text>
          ) : (
            <View style={styles.pickerList}>{dealersInActiveRegion.map((d) => renderDealerRow(d))}</View>
          )}
        </View>
      );
    }
    return (
      <View>
        <Text style={styles.pickerHint} testID="assign-region-hint">
          Pick a region to open its retailer list. All retailers in the region will be pre-checked — uncheck any you want to skip.
        </Text>
        {cityRegions.length === 0 ? (
          <Text style={styles.emptyPicker}>No regions in this city yet.</Text>
        ) : (
          <View style={styles.pickerList}>
            {cityRegions.map((r) => {
              const count = cityScopedDealers.filter(
                (d) => d.region_id === r.id || (!d.region_id && d.region === r.name),
              ).length;
              const picked = cityScopedDealers.filter(
                (d) =>
                  (d.region_id === r.id || (!d.region_id && d.region === r.name)) &&
                  pickedIds.has(d.id) &&
                  !visits.some((v) => v.dealer_id === d.id),
              ).length;
              return (
                <TouchableOpacity
                  key={r.id}
                  style={styles.regionCard}
                  onPress={() => enterRegion(r.id)}
                  testID={`assign-region-card-${r.name}`}
                >
                  <View style={styles.regionIcon}>
                    <Feather name="map" size={16} color={theme.colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.regionName}>{r.name}</Text>
                    <Text style={styles.regionSub}>
                      {count} retailer{count === 1 ? '' : 's'}
                      {picked > 0 ? ` · ${picked} picked` : ''}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={16} color={theme.colors.muted} />
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title="Assign visits"
        subtitle="Plan today's beat for your team"
        action="Assign"
        onAction={openPicker}
        actionTestID="visits-add-button"
      />

      <View style={styles.controlBar}>
        <View style={styles.dateNav}>
          <TouchableOpacity
            onPress={() => shiftDate(-1)}
            style={styles.dateBtn}
            testID="visits-date-prev"
          >
            <Feather name="chevron-left" size={18} color={theme.colors.onSurface} />
          </TouchableOpacity>
          <View style={styles.datePill} testID="visits-date-label">
            <Feather name="calendar" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.dateText}>
              {selectedDate === todayISO() ? 'Today' : formatDate(selectedDate)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => shiftDate(1)}
            style={styles.dateBtn}
            testID="visits-date-next"
          >
            <Feather name="chevron-right" size={18} color={theme.colors.onSurface} />
          </TouchableOpacity>
        </View>

        <View style={styles.salesmanRow}>
          <SelectField
            label="Salesman"
            value={selectedSalesman}
            options={salesmen.map((s) => {
              const av = availability[s.id];
              let suffix = '';
              let tone: 'default' | 'warning' = 'default';
              if (av?.request_type === 'partial_day') {
                suffix = ` · Half day (${av.partial_period === 'first_half' ? 'AM' : 'PM'})`;
                tone = 'warning';
              } else if (av?.request_type === 'leave') {
                suffix = ' · On leave';
                tone = 'warning';
              }
              return { id: s.id, label: s.name + suffix, tone };
            })}
            onChange={setSelectedSalesman}
            placeholder="Select a salesman"
            testID="visits-salesman-select"
          />
        </View>
      </View>

      {loading ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <FlatList
          data={visits}
          keyExtractor={(item) => item.id}
          renderItem={renderVisit}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadVisits();
              }}
              tintColor={theme.colors.brandPrimary}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title={selectedSalesman ? 'No visits for this day' : 'Pick a salesman above'}
              subtitle={
                selectedSalesman
                  ? "Tap 'Assign' to add retailers to today's beat."
                  : 'Select a salesman to view or assign visits.'
              }
              testID="visits-empty"
            />
          }
        />
      )}

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={`Pick retailers · ${salesmanMap[selectedSalesman ?? '']?.name ?? ''}`}
        testID="assign-sheet"
        footer={
          <>
            <ErrorText testID="assign-form-error">{formError}</ErrorText>
            <PrimaryButton
              label={`Assign ${newlyPickedCount} visit${newlyPickedCount === 1 ? '' : 's'}`}
              onPress={save}
              loading={saving}
              testID="assign-save-button"
            />
          </>
        }
      >
        {renderModeSwitch()}
        <ScrollView showsVerticalScrollIndicator={false}>
          {pickerMode === 'all' ? renderAllMode() : renderRegionMode()}
        </ScrollView>
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirmDelete}
        title="Remove visit?"
        message={`Remove ${confirmDelete?.dealer_name} from ${salesmanMap[confirmDelete?.salesman_id ?? '']?.name ?? 'this salesman'}'s beat?`}
        confirmLabel="Remove"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && doDelete(confirmDelete)}
      />

      <ConfirmDialog
        visible={!!confirmAssign}
        title="Assign anyway?"
        message={`${confirmAssign?.salesmanName ?? 'This salesman'} is on approved leave for ${confirmAssign?.date ?? ''}. Are you sure you want to assign visits for that day?`}
        confirmLabel="Assign Anyway"
        onCancel={() => setConfirmAssign(null)}
        onConfirm={() => performAssign()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surface },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.pill,
    padding: 4,
    marginBottom: theme.spacing.md,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: theme.radius.pill,
  },
  modeBtnActive: {
    backgroundColor: theme.colors.brandPrimary,
  },
  modeBtnText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  modeBtnTextActive: {
    color: theme.colors.onBrandPrimary,
  },
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
    gap: 8,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.brandTertiary,
  },
  selectAllText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  regionHeaderRow: {
    marginBottom: theme.spacing.sm,
  },
  regionBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingRight: 8,
  },
  regionBackText: {
    color: theme.colors.brandPrimary,
    fontWeight: '700',
    fontSize: theme.font.sm,
  },
  regionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    marginBottom: theme.spacing.sm,
  },
  regionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  regionName: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  regionSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  controlBar: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    gap: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    paddingBottom: theme.spacing.md,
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
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    minWidth: 140,
    justifyContent: 'center',
  },
  dateText: {
    color: theme.colors.brandPrimary,
    fontSize: theme.font.base,
    fontWeight: '700',
  },
  salesmanRow: {},
  listContent: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: 120 },
  visitCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  visitTop: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  visitName: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: theme.font.sm, fontWeight: '700' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: theme.font.sm, color: theme.colors.muted },
  deleteChip: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEE2E2',
  },
  pickerHint: {
    fontSize: theme.font.base,
    color: theme.colors.onSurfaceSecondary,
    lineHeight: 20,
    flex: 1,
  },
  emptyPicker: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
    paddingVertical: theme.spacing.xl,
  },
  pickerList: { gap: theme.spacing.sm },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  pickerItemPicked: {
    backgroundColor: theme.colors.brandTertiary,
    borderColor: theme.colors.brandPrimary,
  },
  pickerItemDisabled: {
    opacity: 0.6,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: theme.colors.brandPrimary,
    backgroundColor: theme.colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxUnchecked: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
  },
  pickerName: {
    fontSize: theme.font.base,
    fontWeight: '600',
    color: theme.colors.onSurface,
  },
  pickerSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  assignedTag: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    fontWeight: '600',
  },
});
