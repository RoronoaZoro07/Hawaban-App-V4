import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  UIManager,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import SearchBar from '@/src/components/SearchBar';
import BottomSheet from '@/src/components/BottomSheet';
import ConfirmDialog from '@/src/components/ConfirmDialog';
import { EmptyState } from '@/src/components/EmptyState';
import { FormField, PrimaryButton, SelectField, ErrorText } from '@/src/components/Form';
import CitySelect, { City } from '@/src/components/CitySelect';
import RegionSelect, { Region } from '@/src/components/RegionSelect';
import { showToast } from '@/src/components/Toast';
import { capturePhoto } from '@/src/utils/camera';
import { useAuth } from '@/src/auth';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface Dealer {
  id: string;
  name: string;
  address: string;
  phone: string;
  gst_no?: string;
  region?: string;
  region_id?: string | null;
  city?: string | null;
  city_id?: string | null;
  photo_base64?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  salesman_id?: string | null;
  added_by_name?: string | null;
}

interface Salesman {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
}

export default function DealersScreen() {
  const router = useRouter();
  const { user: me } = useAuth();
  const isAdmin = me?.role === 'super_admin';
  const [items, setItems] = useState<Dealer[]>([]);
  const [salesmen, setSalesmen] = useState<Salesman[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Dealer | null>(null);

  const [fName, setFName] = useState('');
  const [fAddress, setFAddress] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fGst, setFGst] = useState('');
  const [fRegion, setFRegion] = useState('');
  const [fRegionId, setFRegionId] = useState<string | null>(null);
  const [fCity, setFCity] = useState('');
  const [fCityId, setFCityId] = useState<string | null>(null);
  const [fPhoto, setFPhoto] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [fLat, setFLat] = useState('');
  const [fLng, setFLng] = useState('');
  const [fSalesman, setFSalesman] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Dealer | null>(null);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'assigned' | 'unassigned' | 'no_gps'>('all');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [cityFilter, setCityFilter] = useState<string | null>(null);
  const [cityMaster, setCityMaster] = useState<City[]>([]);
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [confirmDeleteCity, setConfirmDeleteCity] = useState<City | null>(null);
  const [deletingCity, setDeletingCity] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const toggleExpand = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((d) => {
      if (filter === 'assigned' && !d.salesman_id) return false;
      if (filter === 'unassigned' && d.salesman_id) return false;
      if (filter === 'no_gps' && d.latitude != null && d.longitude != null) return false;
      if (regionFilter !== 'all' && (d.region || '') !== regionFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        (d.address || '').toLowerCase().includes(q) ||
        (d.phone || '').toLowerCase().includes(q) ||
        (d.region || '').toLowerCase().includes(q) ||
        (d.gst_no || '').toLowerCase().includes(q)
      );
    });
  }, [items, query, filter, regionFilter]);

  const regions = useMemo(() => {
    const set = new Set<string>();
    items.forEach((d) => { if (d.region) set.add(d.region); });
    return Array.from(set).sort();
  }, [items]);

  const cities = useMemo(() => cityMaster, [cityMaster]);

  const load = useCallback(async () => {
    try {
      const [list, users, master] = await Promise.all([
        api.listDealers(isAdmin ? cityFilter : null),
        api.listUsers().catch(() => []),
        api.listCities().catch(() => [] as City[]),
      ]);
      setItems(list as Dealer[]);
      setSalesmen(
        (users as Salesman[]).filter((u: Salesman) => u.role === 'salesman' && u.active)
      );
      setCityMaster(master as City[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load retailers', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin, cityFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setFName('');
    setFAddress('');
    setFPhone('');
    setFGst('');
    setFRegion('');
    setFRegionId(null);
    setFCity(me?.role === 'super_admin' ? '' : me?.city || '');
    setFCityId(me?.role === 'super_admin' ? null : (me as any)?.city_id || null);
    setFPhoto(null);
    setFLat('');
    setFLng('');
    setFSalesman(null);
    setFormError(null);
    setSheetOpen(true);
  };

  const openEdit = (d: Dealer) => {
    setEditing(d);
    setFName(d.name);
    setFAddress(d.address || '');
    setFPhone(d.phone || '');
    setFGst(d.gst_no || '');
    setFRegion(d.region || '');
    setFRegionId(d.region_id || null);
    setFCity(d.city || '');
    setFCityId(d.city_id || null);
    setFPhoto(d.photo_base64 || null);
    setFLat(d.latitude != null ? String(d.latitude) : '');
    setFLng(d.longitude != null ? String(d.longitude) : '');
    setFSalesman(d.salesman_id || null);
    setFormError(null);
    setSheetOpen(true);
  };

  const takePhoto = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const p = await capturePhoto();
      if (p) setFPhoto(p.base64);
    } catch (e: any) {
      showToast(e?.message || 'Could not take photo', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const save = async () => {
    setFormError(null);
    if (!fName.trim()) return setFormError('Retailer name is required.');
    if (isAdmin && !fCityId) return setFormError('Please pick a city.');
    const lat = fLat.trim() ? parseFloat(fLat) : null;
    const lng = fLng.trim() ? parseFloat(fLng) : null;
    if (fLat.trim() && (lat === null || Number.isNaN(lat))) return setFormError('Latitude must be a number.');
    if (fLng.trim() && (lng === null || Number.isNaN(lng))) return setFormError('Longitude must be a number.');

    const body: any = {
      name: fName.trim(),
      address: fAddress.trim(),
      phone: fPhone.trim(),
      gst_no: fGst.trim(),
      region: fRegion.trim(),
      region_id: fRegionId,
      photo_base64: fPhoto,
      latitude: lat,
      longitude: lng,
      salesman_id: fSalesman,
    };
    // Only super_admin sends city; managers/salesmen have it force-set server-side.
    if (isAdmin) {
      body.city = fCity.trim();
      body.city_id = fCityId;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateDealer(editing.id, body);
        showToast('Retailer updated', 'success');
      } else {
        await api.createDealer(body);
        showToast('Retailer added', 'success');
      }
      setSheetOpen(false);
      await load();
    } catch (e: any) {
      setFormError(e.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async (d: Dealer) => {
    try {
      await api.deleteDealer(d.id);
      showToast('Retailer deleted', 'success');
      setConfirmDelete(null);
      await load();
    } catch (e: any) {
      setConfirmDelete(null);
      showToast(e.message || 'Delete failed', 'error');
    }
  };

  const renderItem = ({ item }: { item: Dealer }) => {
    const assigned = salesmen.find((s) => s.id === item.salesman_id);
    const hasGps = item.latitude != null && item.longitude != null;
    const expanded = expandedId === item.id;
    return (
      <View style={styles.row} testID={`dealer-card-${item.name}`}>
        <TouchableOpacity
          onPress={() => toggleExpand(item.id)}
          activeOpacity={0.9}
          style={styles.rowTop}
        >
          {item.photo_base64 ? (
            <Image source={{ uri: item.photo_base64 }} style={styles.dp} testID={`dealer-dp-${item.name}`} />
          ) : (
            <View style={styles.iconBubble}>
              <Feather name="shopping-bag" size={16} color={theme.colors.brandPrimary} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {assigned ? assigned.name : 'Unassigned'} · {item.phone || 'No phone'}
              {item.region ? ` · ${item.region}` : ''}
            </Text>
          </View>
          {!hasGps ? (
            <View style={styles.warnDot}>
              <Feather name="alert-circle" size={12} color={theme.colors.warning} />
            </View>
          ) : null}
          <Feather
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={theme.colors.muted}
          />
        </TouchableOpacity>

        {expanded ? (
          <View style={styles.expand} testID={`dealer-expand-${item.name}`}>
            <View style={styles.expandGrid}>
              <ExpandItem icon="home" label="Address" value={item.address || 'Not set'} />
              <ExpandItem icon="phone" label="Phone" value={item.phone || 'Not set'} />
              {item.gst_no ? (
                <ExpandItem icon="file-text" label="GST No." value={item.gst_no} />
              ) : null}
              {item.region ? (
                <ExpandItem icon="map" label="Region" value={item.region} />
              ) : null}
              {item.city ? (
                <ExpandItem icon="map-pin" label="City" value={item.city} />
              ) : null}
              <ExpandItem
                icon="map-pin"
                label="GPS"
                value={
                  hasGps
                    ? `${item.latitude!.toFixed(4)}, ${item.longitude!.toFixed(4)}`
                    : 'Not set'
                }
              />
              <ExpandItem
                icon="user"
                label="Assigned"
                value={assigned ? assigned.name : 'Unassigned'}
              />
              {item.added_by_name ? (
                <ExpandItem icon="user-plus" label="Added by" value={item.added_by_name} />
              ) : null}
            </View>
            <View style={styles.expandActions}>
              <TouchableOpacity
                onPress={() => router.push(`/dealer/${item.id}`)}
                style={[styles.expandBtn, styles.expandBtnPrimary]}
                testID={`dealer-view-${item.name}`}
              >
                <Feather name="eye" size={13} color={theme.colors.onBrandPrimary} />
                <Text style={styles.expandBtnPrimaryText}>View 360</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => openEdit(item)}
                style={styles.expandBtn}
                testID={`dealer-edit-${item.name}`}
              >
                <Feather name="edit-2" size={13} color={theme.colors.onSurface} />
                <Text style={styles.expandBtnText}>Edit</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title="Retailers"
        subtitle="Customers on your sales beat"
        action="Add"
        onAction={openAdd}
        actionTestID="dealers-add-button"
        showBell
      />

      {loading ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <View style={styles.toolbar}>
              <SearchBar
                value={query}
                onChangeText={setQuery}
                placeholder="Search retailers by name, phone, address"
                testID="dealers-search"
              />
              <View style={styles.chipsRow}>
                {(['all', 'assigned', 'unassigned', 'no_gps'] as const).map((f) => (
                  <TouchableOpacity
                    key={f}
                    style={[styles.chip, filter === f && styles.chipActive]}
                    onPress={() => setFilter(f)}
                    testID={`dealers-filter-${f}`}
                  >
                    <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>
                      {f === 'all' ? 'All' : f === 'assigned' ? 'Assigned' : f === 'unassigned' ? 'Unassigned' : 'Missing GPS'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {regions.length > 0 ? (
                <View style={styles.chipsRow} testID="dealers-region-chips">
                  <TouchableOpacity
                    style={[styles.chip, regionFilter === 'all' && styles.chipActive]}
                    onPress={() => setRegionFilter('all')}
                    testID="dealers-region-all"
                  >
                    <Text style={[styles.chipText, regionFilter === 'all' && styles.chipTextActive]}>All regions</Text>
                  </TouchableOpacity>
                  {regions.map((r) => (
                    <TouchableOpacity
                      key={r}
                      style={[styles.chip, regionFilter === r && styles.chipActive]}
                      onPress={() => setRegionFilter(r)}
                      testID={`dealers-region-${r}`}
                    >
                      <Text style={[styles.chipText, regionFilter === r && styles.chipTextActive]} numberOfLines={1}>{r}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              {isAdmin && cities.length > 0 ? (
                <View style={styles.chipsRow} testID="dealers-city-chips">
                  <TouchableOpacity
                    style={[styles.chip, cityFilter === null && styles.chipActive]}
                    onPress={() => setCityFilter(null)}
                    testID="dealers-city-all"
                  >
                    <Text style={[styles.chipText, cityFilter === null && styles.chipTextActive]}>
                      All cities
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.cityDropChip, cityFilter && styles.cityDropChipActive]}
                    onPress={() => setCityPickerOpen(true)}
                    testID="dealers-city-dropdown"
                    activeOpacity={0.85}
                  >
                    <Feather
                      name="map-pin"
                      size={13}
                      color={cityFilter ? theme.colors.brandPrimary : theme.colors.muted}
                    />
                    <Text
                      style={[
                        styles.cityDropText,
                        cityFilter ? styles.cityDropTextActive : null,
                      ]}
                      numberOfLines={1}
                    >
                      {cityFilter
                        ? cities.find((c) => c.id === cityFilter)?.name ?? 'Filter by city'
                        : 'Filter by city'}
                    </Text>
                    <Feather
                      name="chevron-down"
                      size={14}
                      color={cityFilter ? theme.colors.brandPrimary : theme.colors.muted}
                    />
                  </TouchableOpacity>
                </View>
              ) : null}
              <Text style={styles.countLabel}>
                {filtered.length} of {items.length}
              </Text>
            </View>
          }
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
            <EmptyState
              title={query || filter !== 'all' ? 'No matches' : 'No retailers yet'}
              subtitle={
                query || filter !== 'all'
                  ? 'Try a different search or filter.'
                  : 'Add your first retailer to start planning visits.'
              }
              imageUrl="https://images.pexels.com/photos/12732218/pexels-photo-12732218.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940"
              testID="dealers-empty"
            />
          }
        />
      )}

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit retailer' : 'Add new retailer'}
        testID="dealer-sheet"
        footer={
          <>
            <ErrorText testID="dealer-form-error">{formError}</ErrorText>
            <PrimaryButton
              label={editing ? 'Save changes' : 'Add retailer'}
              onPress={save}
              loading={saving}
              testID="dealer-save-button"
            />
            {editing ? (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => setConfirmDelete(editing)}
                testID="dealer-delete-button"
              >
                <Feather name="trash-2" size={16} color={theme.colors.error} />
                <Text style={styles.deleteText}>Delete retailer</Text>
              </TouchableOpacity>
            ) : null}
          </>
        }
      >
        <TouchableOpacity
          style={styles.photoRow}
          onPress={takePhoto}
          activeOpacity={0.85}
          disabled={capturing}
          testID="dealer-photo-btn"
        >
          {fPhoto ? (
            <Image source={{ uri: fPhoto }} style={styles.photoCircle} />
          ) : (
            <View style={[styles.photoCircle, styles.photoPlaceholder]}>
              {capturing ? (
                <ActivityIndicator color={theme.colors.brandPrimary} />
              ) : (
                <Feather name="camera" size={22} color={theme.colors.brandPrimary} />
              )}
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.photoLabel}>Shop photo</Text>
            <Text style={styles.photoHint}>{fPhoto ? 'Tap to retake' : 'Tap to take a photo'}</Text>
          </View>
        </TouchableOpacity>
        <FormField
          label="Retailer name"
          value={fName}
          onChangeText={setFName}
          placeholder="e.g., Sharma General Store"
          autoCapitalize="words"
          testID="dealer-name-input"
        />
        <FormField
          label="GST No. (optional)"
          value={fGst}
          onChangeText={(v) => setFGst(v.toUpperCase())}
          placeholder="e.g., 27ABCDE1234F1Z5"
          autoCapitalize="characters"
          testID="dealer-gst-input"
        />
        {isAdmin ? (
          <CitySelect
            cities={cityMaster}
            value={fCityId}
            onChange={(c) => {
              setFCityId(c ? c.id : null);
              setFCity(c ? c.name : '');
              // City changed → clear region (regions are city-scoped)
              setFRegionId(null);
              setFRegion('');
            }}
            onCityAdded={(c) => setCityMaster((prev) => (prev.some((p) => p.id === c.id) ? prev : [...prev, c].sort((a, b) => a.name.localeCompare(b.name))))}
            allowAdd
            label="City"
            placeholder="Pick a city"
            testID="dealer-city-select"
          />
        ) : (
          <View style={styles.geoBanner} testID="dealer-city-inherit-banner">
            <Feather name="map-pin" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.geoBannerText}>
              Adding retailer to: <Text style={styles.geoBannerBold}>{me?.city || '—'}</Text>
            </Text>
          </View>
        )}
        <RegionSelect
          cityId={fCityId}
          cityLabel={fCity || me?.city || null}
          value={fRegionId}
          onChange={(r) => {
            setFRegionId(r ? r.id : null);
            setFRegion(r ? r.name : '');
          }}
          allowAdd
          label="Region (optional)"
          placeholder="Pick a region"
          testID="dealer-region-select"
        />
        <FormField
          label="Address"
          value={fAddress}
          onChangeText={setFAddress}
          placeholder="Street, city"
          autoCapitalize="sentences"
          multiline
          testID="dealer-address-input"
        />
        <FormField
          label="Phone"
          value={fPhone}
          onChangeText={setFPhone}
          placeholder="+91 98xxxxxxxx"
          keyboardType="phone-pad"
          testID="dealer-phone-input"
        />
        <View style={styles.rowGroup}>
          <View style={{ flex: 1 }}>
            <FormField
              label="Latitude"
              value={fLat}
              onChangeText={setFLat}
              placeholder="19.0760"
              keyboardType="decimal-pad"
              testID="dealer-lat-input"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="Longitude"
              value={fLng}
              onChangeText={setFLng}
              placeholder="72.8777"
              keyboardType="decimal-pad"
              testID="dealer-lng-input"
            />
          </View>
        </View>
        <SelectField
          label="Assigned salesman"
          value={fSalesman}
          options={salesmen.map((s) => ({ id: s.id, label: `${s.name} · ${s.email}` }))}
          onChange={setFSalesman}
          placeholder="No salesman assigned"
          testID="dealer-salesman-select"
        />
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirmDelete}
        title="Delete retailer?"
        message={`This will remove ${confirmDelete?.name} from your list. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && doDelete(confirmDelete)}
      />

      <BottomSheet
        visible={cityPickerOpen}
        onClose={() => setCityPickerOpen(false)}
        title="Filter by city"
        testID="dealers-city-sheet"
      >
        <TouchableOpacity
          style={[styles.cityRow, cityFilter === null && styles.cityRowActive]}
          onPress={() => {
            setCityFilter(null);
            setCityPickerOpen(false);
          }}
          testID="dealers-city-sheet-all"
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.cityRowTitle, cityFilter === null && styles.cityRowTitleActive]}>
              All cities
            </Text>
            <Text style={styles.cityRowSub}>Show retailers across every city</Text>
          </View>
          {cityFilter === null ? (
            <Feather name="check" size={18} color={theme.colors.brandPrimary} />
          ) : null}
        </TouchableOpacity>
        {cities.map((c) => {
          const active = cityFilter === c.id;
          return (
            <View key={c.id} style={[styles.cityRow, active && styles.cityRowActive]}>
              <TouchableOpacity
                style={{ flex: 1 }}
                onPress={() => {
                  setCityFilter(c.id);
                  setCityPickerOpen(false);
                }}
                testID={`dealers-city-sheet-${c.name}`}
              >
                <Text style={[styles.cityRowTitle, active && styles.cityRowTitleActive]}>
                  {c.name}
                </Text>
                {c.state ? <Text style={styles.cityRowSub}>{c.state}</Text> : null}
              </TouchableOpacity>
              {active ? (
                <Feather name="check" size={18} color={theme.colors.brandPrimary} />
              ) : null}
              {isAdmin ? (
                <TouchableOpacity
                  style={styles.cityDeleteBtn}
                  onPress={() => setConfirmDeleteCity(c)}
                  testID={`dealers-city-delete-${c.name}`}
                >
                  <Feather name="trash-2" size={16} color={theme.colors.error} />
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirmDeleteCity}
        title="Remove city?"
        message={`"${confirmDeleteCity?.name}" will no longer appear when adding retailers or filtering. Existing retailers in this city keep their records.`}
        confirmLabel={deletingCity ? 'Removing…' : 'Remove city'}
        destructive
        onCancel={() => !deletingCity && setConfirmDeleteCity(null)}
        onConfirm={async () => {
          if (!confirmDeleteCity) return;
          setDeletingCity(true);
          try {
            await api.deleteCity(confirmDeleteCity.id);
            showToast(`${confirmDeleteCity.name} removed`, 'success');
            const removedId = confirmDeleteCity.id;
            setCityMaster((prev) => prev.filter((x) => x.id !== removedId));
            if (cityFilter === removedId) setCityFilter(null);
            setConfirmDeleteCity(null);
          } catch (e: any) {
            showToast(e?.message || 'Failed to remove city', 'error');
          } finally {
            setDeletingCity(false);
          }
        }}
      />
    </SafeAreaView>
  );
}

function ExpandItem({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.expandItem}>
      <Feather name={icon} size={12} color={theme.colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={styles.expandLabel}>{label}</Text>
        <Text style={styles.expandValue} numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  geoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.brandTertiary,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.xs,
  },
  geoBannerText: {
    flex: 1,
    fontSize: theme.font.sm,
    color: theme.colors.onSurface,
  },
  geoBannerBold: {
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    paddingBottom: 120,
  },
  toolbar: {
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexShrink: 0,
  },
  chipActive: {
    backgroundColor: theme.colors.brandPrimary,
    borderColor: theme.colors.brandPrimary,
  },
  chipText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  chipTextActive: { color: theme.colors.onBrandPrimary },
  cityDropChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexShrink: 0,
    maxWidth: 200,
  },
  cityDropChipActive: {
    borderColor: theme.colors.brandPrimary,
    backgroundColor: theme.colors.brandTertiary,
  },
  cityDropText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
    maxWidth: 140,
  },
  cityDropTextActive: {
    color: theme.colors.brandPrimary,
  },
  cityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 8,
    backgroundColor: theme.colors.surface,
  },
  cityRowActive: {
    borderColor: theme.colors.brandPrimary,
    backgroundColor: theme.colors.brandTertiary,
  },
  cityRowTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  cityRowTitleActive: { color: theme.colors.brandPrimary },
  cityRowSub: { marginTop: 2, fontSize: theme.font.sm, color: theme.colors.muted },
  cityDeleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.errorSoft,
    borderWidth: 1,
    borderColor: theme.colors.error,
  },
  countLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '600',
    marginTop: 2,
  },
  row: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    ...theme.shadow.sm,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
  },
  iconBubble: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dp: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.brandTertiary,
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  photoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.brandTertiary,
  },
  photoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  photoLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  photoHint: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurface,
    fontWeight: '600',
    marginTop: 2,
  },
  warnDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: theme.colors.warningSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  rowSub: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 1,
  },
  expand: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    padding: theme.spacing.md,
    gap: theme.spacing.md,
  },
  expandGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  expandItem: {
    flexBasis: '46%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  expandLabel: {
    fontSize: 10,
    color: theme.colors.muted,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  expandValue: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurface,
    fontWeight: '600',
    marginTop: 1,
  },
  expandActions: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  expandBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  expandBtnPrimary: {
    backgroundColor: theme.colors.brandPrimary,
    borderColor: theme.colors.brandPrimary,
  },
  expandBtnText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  expandBtnPrimaryText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.onBrandPrimary,
  },
  rowGroup: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    backgroundColor: '#FEE2E2',
    marginTop: theme.spacing.sm,
  },
  deleteText: {
    color: theme.colors.error,
    fontWeight: '700',
    fontSize: theme.font.base,
  },
});
