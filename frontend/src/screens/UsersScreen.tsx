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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { theme, ROLE_LABEL } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import SearchBar from '@/src/components/SearchBar';
import BottomSheet from '@/src/components/BottomSheet';
import ConfirmDialog from '@/src/components/ConfirmDialog';
import { EmptyState } from '@/src/components/EmptyState';
import { FormField, PrimaryButton, RolePicker, SelectField, ErrorText } from '@/src/components/Form';
import CitySelect, { City } from '@/src/components/CitySelect';
import { showToast } from '@/src/components/Toast';
import { useAuth } from '@/src/auth';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: 'super_admin' | 'admin' | 'sales_manager' | 'salesman';
  manager_id?: string | null;
  active: boolean;
  phone?: string | null;
  city?: string | null;
  state?: string | null;
  target_visits_monthly?: number | null;
  target_revenue_monthly?: number | null;
  target_product_units_monthly?: number | null;
  target_retailers_monthly?: number | null;
  target_product_id?: string | null;
}

interface ProductRef {
  id: string;
  name: string;
}

export default function UsersScreen() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [products, setProducts] = useState<ProductRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);

  // form state
  const [fName, setFName] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fRole, setFRole] = useState<'salesman' | 'sales_manager' | 'admin' | 'super_admin'>('salesman');
  const [fManager, setFManager] = useState<string | null>(null);
  const [fCity, setFCity] = useState('');
  const [fState, setFState] = useState('');
  const [fCityId, setFCityId] = useState<string | null>(null);
  const [fActive, setFActive] = useState(true);
  const [fTargetVisits, setFTargetVisits] = useState('');
  const [fTargetRevenue, setFTargetRevenue] = useState('');
  const [fTargetProductUnits, setFTargetProductUnits] = useState('');
  const [fTargetRetailers, setFTargetRetailers] = useState('');
  const [fTargetProductId, setFTargetProductId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirm, setConfirm] = useState<{
    kind: 'delete' | 'deactivate' | 'activate' | 'role';
    target: UserRow;
    newRole?: string;
  } | null>(null);

  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'super_admin' | 'admin' | 'sales_manager' | 'salesman'>('all');
  const [cityFilter, setCityFilter] = useState<string | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const isAdmin = me?.role === 'super_admin';
  const isManager = me?.role === 'sales_manager';

  const toggleExpand = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        ROLE_LABEL[u.role].toLowerCase().includes(q)
      );
    });
  }, [users, query, roleFilter]);

  const managers = users.filter((u) => u.role === 'sales_manager' && u.active);
  const activeSuperAdmins = users.filter((u) => u.role === 'super_admin' && u.active).length;

  const load = useCallback(async () => {
    try {
      const [list, prodList, citiesRes] = await Promise.all([
        api.listUsers(isAdmin ? cityFilter : null),
        api.listProducts().catch(() => []),
        api.listCities().catch(() => [] as City[]),
      ]);
      setUsers(list as UserRow[]);
      setProducts((prodList as any[]).map((p) => ({ id: p.id, name: p.name })));
      setCities(citiesRes as City[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load users', 'error');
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
    setFEmail('');
    setFPhone('');
    // For managers, only role is 'salesman'; for admins, default to salesman.
    setFRole('salesman');
    setFManager(null);
    setFCity('');
    setFState('');
    setFCityId(null);
    setFActive(true);
    setFTargetVisits('');
    setFTargetRevenue('');
    setFTargetProductUnits('');
    setFTargetRetailers('');
    setFTargetProductId(null);
    setFormError(null);
    setSheetOpen(true);
  };

  const openEdit = (u: UserRow) => {
    setEditing(u);
    setFName(u.name);
    setFEmail(u.email);
    setFPhone(u.phone || '');
    setFRole(u.role);
    setFManager(u.manager_id || null);
    setFCity(u.city || '');
    setFState(u.state || '');
    setFCityId((u as any).city_id || null);
    setFActive(u.active);
    setFTargetVisits(u.target_visits_monthly != null ? String(u.target_visits_monthly) : '');
    setFTargetRevenue(u.target_revenue_monthly != null ? String(u.target_revenue_monthly) : '');
    setFTargetProductUnits(u.target_product_units_monthly != null ? String(u.target_product_units_monthly) : '');
    setFTargetRetailers(u.target_retailers_monthly != null ? String(u.target_retailers_monthly) : '');
    setFTargetProductId(u.target_product_id || null);
    setFormError(null);
    setSheetOpen(true);
  };

  const parseIntOrNull = (v: string) => {
    if (!v.trim()) return null;
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? null : n;
  };
  const parseFloatOrNull = (v: string) => {
    if (!v.trim()) return null;
    const n = parseFloat(v);
    return Number.isNaN(n) ? null : n;
  };

  const saveTargets = async (userId: string) => {
    if (fRole !== 'salesman') return;
    const payload = {
      target_visits_monthly: parseIntOrNull(fTargetVisits),
      target_revenue_monthly: parseFloatOrNull(fTargetRevenue),
      target_product_units_monthly: parseIntOrNull(fTargetProductUnits),
      target_retailers_monthly: parseIntOrNull(fTargetRetailers),
      target_product_id: fTargetProductId,
    };
    try {
      await api.setSalesmanTarget(userId, payload);
    } catch (e: any) {
      showToast(e.message || 'Targets could not be saved', 'error');
    }
  };

  const save = async () => {
    setFormError(null);
    if (!fName.trim()) return setFormError('Name is required.');
    if (!editing) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fEmail.trim())) {
        return setFormError('Please enter a valid email.');
      }
    }
    if (fPhone.trim() && !/^[\d+\-\s()]{7,20}$/.test(fPhone.trim())) {
      return setFormError('Enter a valid phone number (7–20 digits).');
    }
    // Basic target validation
    for (const [label, v] of [['Visits target', fTargetVisits], ['Revenue target', fTargetRevenue], ['Product-unit target', fTargetProductUnits], ['Retailers target', fTargetRetailers]] as const) {
      if (v.trim()) {
        const n = Number(v);
        if (Number.isNaN(n) || n < 0) return setFormError(`${label} must be zero or a positive number.`);
      }
    }
    if (fRole === 'salesman' && fTargetProductUnits.trim() && !fTargetProductId) {
      return setFormError('Choose the product this unit target applies to.');
    }

    // City validation
    // - Managers creating salesmen: fields are inherited, no validation needed.
    // - Admins creating/editing managers or salesmen: require a city_id.
    const roleNeedsGeo = fRole === 'sales_manager' || fRole === 'salesman';
    const needCityStateInput = isAdmin && roleNeedsGeo && !isManager;
    if (needCityStateInput) {
      if (!fCityId) return setFormError('Please pick a city (or add a new one).');
    }
    setSaving(true);
    try {
      if (editing) {
        if (fRole !== editing.role) {
          setConfirm({ kind: 'role', target: editing, newRole: fRole });
          setSaving(false);
          return;
        }
        const updatePayload: any = {
          name: fName.trim(),
          manager_id: fRole === 'salesman' ? fManager : null,
          active: fActive,
          phone: fPhone.trim() || null,
        };
        if (isAdmin && roleNeedsGeo) {
          updatePayload.city_id = fCityId;
        }
        await api.updateUser(editing.id, updatePayload);
        await saveTargets(editing.id);
        showToast('User updated', 'success');
      } else {
        const createPayload: any = {
          name: fName.trim(),
          email: fEmail.trim().toLowerCase(),
          role: isManager ? 'salesman' : fRole,
          manager_id: fRole === 'salesman' ? fManager : null,
          phone: fPhone.trim() || null,
        };
        // Only send city_id when admin creates a manager/salesman.
        // Managers can never send it — backend forces to their own city.
        if (isAdmin && roleNeedsGeo) {
          createPayload.city_id = fCityId;
        }
        const created: any = await api.createUser(createPayload);
        if (created?.id) await saveTargets(created.id);
        showToast('User created', 'success');
      }
      setSheetOpen(false);
      await load();
    } catch (e: any) {
      setFormError(e.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const confirmRoleChange = async () => {
    if (!confirm || !editing) return;
    try {
      const payload: any = {
        name: fName.trim(),
        role: fRole,
        manager_id: fRole === 'salesman' ? fManager : null,
        active: fActive,
        phone: fPhone.trim() || null,
      };
      if (isAdmin && (fRole === 'sales_manager' || fRole === 'salesman')) {
        payload.city_id = fCityId;
      }
      await api.updateUser(editing.id, payload);
      await saveTargets(editing.id);
      showToast('Role updated', 'success');
      setConfirm(null);
      setSheetOpen(false);
      await load();
    } catch (e: any) {
      setConfirm(null);
      showToast(e.message || 'Failed to change role', 'error');
    }
  };

  const doDelete = async (u: UserRow) => {
    try {
      await api.deleteUser(u.id);
      showToast('User deleted', 'success');
      setConfirm(null);
      await load();
    } catch (e: any) {
      setConfirm(null);
      showToast(e.message || 'Delete failed', 'error');
    }
  };

  const doToggleActive = async (u: UserRow) => {
    try {
      await api.updateUser(u.id, { active: !u.active });
      showToast(u.active ? 'User deactivated' : 'User activated', 'success');
      setConfirm(null);
      await load();
    } catch (e: any) {
      setConfirm(null);
      showToast(e.message || 'Update failed', 'error');
    }
  };

  const isLastSuperAdmin = (u: UserRow) =>
    u.role === 'super_admin' && u.active && activeSuperAdmins <= 1;

  const renderItem = ({ item }: { item: UserRow }) => {
    const roleColor =
      item.role === 'super_admin'
        ? theme.colors.brandPrimary
        : item.role === 'sales_manager'
        ? theme.colors.warning
        : theme.colors.info;
    const mgr = users.find((x) => x.id === item.manager_id);
    const expanded = expandedId === item.id;
    return (
      <View style={styles.row} testID={`user-card-${item.email}`}>
        <TouchableOpacity
          onPress={() => toggleExpand(item.id)}
          activeOpacity={0.9}
          style={styles.rowTop}
        >
          <View style={styles.avatarSm}>
            <Text style={styles.avatarSmText}>{item.name.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {item.name}
              {me?.id === item.id ? ' · you' : ''}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {item.email}
            </Text>
          </View>
          <View style={[styles.rolePill, { backgroundColor: `${roleColor}18` }]}>
            <Text style={[styles.rolePillText, { color: roleColor }]}>
              {item.role === 'super_admin' ? 'Admin' : item.role === 'sales_manager' ? 'Manager' : 'Sales'}
            </Text>
          </View>
          <View
            style={[
              styles.statusPin,
              { backgroundColor: item.active ? theme.colors.success : theme.colors.muted },
            ]}
          />
          <Feather
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={theme.colors.muted}
          />
        </TouchableOpacity>

        {expanded ? (
          <View style={styles.expand} testID={`user-expand-${item.email}`}>
            <View style={styles.expandGrid}>
              <ExpandItem icon="briefcase" label="Role" value={ROLE_LABEL[item.role]} />
              {item.phone ? (
                <ExpandItem icon="phone" label="Phone" value={item.phone} />
              ) : null}
              {(item.role === 'salesman' || item.role === 'sales_manager') && (item.city || item.state) ? (
                <ExpandItem
                  icon="map-pin"
                  label="Location"
                  value={`${item.city || '—'}${item.state ? `, ${item.state}` : ''}`}
                />
              ) : null}
              {item.role === 'salesman' ? (
                <ExpandItem
                  icon="user"
                  label="Manager"
                  value={mgr ? mgr.name : 'Unassigned'}
                />
              ) : null}
              <ExpandItem
                icon={item.active ? 'check-circle' : 'x-circle'}
                label="Status"
                value={item.active ? 'Active' : 'Deactivated'}
              />
              {item.role === 'salesman' && item.target_visits_monthly != null ? (
                <ExpandItem icon="target" label="Visits target / mo" value={String(item.target_visits_monthly)} />
              ) : null}
              {item.role === 'salesman' && item.target_revenue_monthly != null ? (
                <ExpandItem icon="trending-up" label="Revenue target / mo" value={`₹${item.target_revenue_monthly.toLocaleString()}`} />
              ) : null}
              {item.role === 'salesman' && item.target_product_units_monthly != null ? (
                <ExpandItem
                  icon="package"
                  label="Product target / mo"
                  value={`${item.target_product_units_monthly} units${item.target_product_id ? ` · ${products.find((p) => p.id === item.target_product_id)?.name || 'Product'}` : ''}`}
                />
              ) : null}
              {item.role === 'salesman' && item.target_retailers_monthly != null ? (
                <ExpandItem
                  icon="user-plus"
                  label="Retailers added / mo"
                  value={String(item.target_retailers_monthly)}
                />
              ) : null}
            </View>
            <View style={styles.expandActions}>
              {/*
                Managers can see peer managers (city-wide scope) but must not
                be able to edit / deactivate / delete them — only super_admin
                can manage manager (and admin) rows. Keep the salesman
                controls visible for managers so their day-to-day flow works.
              */}
              {isManager && item.role !== 'salesman' ? (
                <View style={styles.readonlyPill} testID={`user-readonly-${item.email}`}>
                  <Feather name="lock" size={12} color={theme.colors.muted} />
                  <Text style={styles.readonlyText}>Read-only</Text>
                </View>
              ) : (
                <>
                  <TouchableOpacity
                    onPress={() => openEdit(item)}
                    style={[styles.expandBtn, styles.expandBtnPrimary]}
                    testID={`user-edit-${item.email}`}
                  >
                    <Feather name="edit-2" size={13} color={theme.colors.onBrandPrimary} />
                    <Text style={styles.expandBtnPrimaryText}>Edit</Text>
                  </TouchableOpacity>
                  {me?.id !== item.id ? (
                    <TouchableOpacity
                      onPress={() => doToggleActive(item)}
                      style={styles.expandBtn}
                      testID={`user-toggle-${item.email}`}
                    >
                      <Feather
                        name={item.active ? 'user-x' : 'user-check'}
                        size={13}
                        color={theme.colors.onSurface}
                      />
                      <Text style={styles.expandBtnText}>
                        {item.active ? 'Deactivate' : 'Activate'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {me?.id !== item.id ? (
                    <TouchableOpacity
                      onPress={() => {
                        if (isLastSuperAdmin(item)) {
                          showToast('Cannot delete the last Super Admin', 'error');
                          return;
                        }
                        setConfirm({ kind: 'delete', target: item });
                      }}
                      style={[styles.expandBtn, styles.expandBtnDanger]}
                      testID={`user-delete-inline-${item.email}`}
                    >
                      <Feather name="trash-2" size={13} color={theme.colors.error} />
                      <Text style={styles.expandBtnDangerText}>Delete</Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              )}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title="Users"
        subtitle="Manage team members and access"
        action="Add"
        onAction={openAdd}
        actionTestID="users-add-button"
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
                placeholder="Search users by name or email"
                testID="users-search"
              />
              <View style={styles.chipsRow}>
                {(['all', 'super_admin', 'admin', 'sales_manager', 'salesman'] as const).map((r) => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.chip, roleFilter === r && styles.chipActive]}
                    onPress={() => setRoleFilter(r)}
                    testID={`users-filter-${r}`}
                  >
                    <Text
                      style={[styles.chipText, roleFilter === r && styles.chipTextActive]}
                    >
                      {r === 'all'
                        ? 'All'
                        : r === 'super_admin'
                        ? 'Super Admins'
                        : r === 'admin'
                        ? 'Admins'
                        : r === 'sales_manager'
                        ? 'Managers'
                        : 'Salesmen'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {isAdmin && cities.length > 0 ? (
                <View style={styles.chipsRow} testID="users-city-filter-row">
                  <TouchableOpacity
                    style={[styles.chip, cityFilter === null && styles.chipActive]}
                    onPress={() => setCityFilter(null)}
                    testID="users-city-filter-all"
                  >
                    <Text style={[styles.chipText, cityFilter === null && styles.chipTextActive]}>
                      All cities
                    </Text>
                  </TouchableOpacity>
                  {cities.map((c) => (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.chip, cityFilter === c.id && styles.chipActive]}
                      onPress={() => setCityFilter(c.id)}
                      testID={`users-city-filter-${c.name}`}
                    >
                      <Text style={[styles.chipText, cityFilter === c.id && styles.chipTextActive]}>
                        {c.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              <Text style={styles.countLabel}>{filtered.length} of {users.length}</Text>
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
              title={query || roleFilter !== 'all' ? 'No matches' : 'No users yet'}
              subtitle={
                query || roleFilter !== 'all'
                  ? 'Try a different search or filter.'
                  : 'Add your first team member to get started.'
              }
              imageUrl="https://images.pexels.com/photos/7108127/pexels-photo-7108127.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940"
              testID="users-empty"
            />
          }
        />
      )}

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit user' : 'Add new user'}
        testID="user-sheet"
        footer={
          <>
            <ErrorText testID="user-form-error">{formError}</ErrorText>
            <PrimaryButton
              label={editing ? 'Save changes' : 'Create user'}
              onPress={save}
              loading={saving}
              testID="user-save-button"
            />
            {editing && me?.id !== editing.id ? (
              <TouchableOpacity
                onPress={() => {
                  if (isLastSuperAdmin(editing)) {
                    showToast('Cannot delete the last Super Admin', 'error');
                    return;
                  }
                  setConfirm({ kind: 'delete', target: editing });
                }}
                style={styles.deleteBtn}
                testID="user-delete-button"
              >
                <Feather name="trash-2" size={16} color={theme.colors.error} />
                <Text style={styles.deleteText}>Delete user</Text>
              </TouchableOpacity>
            ) : null}
          </>
        }
      >
        <FormField
          label="Full name"
          value={fName}
          onChangeText={setFName}
          placeholder="e.g., Priya Sharma"
          autoCapitalize="words"
          testID="user-name-input"
        />
        <FormField
          label="Email"
          value={fEmail}
          onChangeText={setFEmail}
          placeholder="name@company.com"
          keyboardType="email-address"
          editable={!editing}
          testID="user-email-input"
        />
        <FormField
          label="Mobile number (optional)"
          value={fPhone}
          onChangeText={setFPhone}
          placeholder="e.g., +91 98765 43210"
          keyboardType="phone-pad"
          testID="user-phone-input"
        />
        {isManager ? null : (
          <RolePicker value={fRole} onChange={(v) => setFRole(v as any)} testID="user-role-picker" />
        )}
        {isManager && !editing ? (
          <View style={styles.geoBanner} testID="user-manager-geo-banner">
            <Feather name="map-pin" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.geoBannerText}>
              Adding salesman to: <Text style={styles.geoBannerBold}>{me?.city || '—'}, {me?.state || '—'}</Text>
            </Text>
          </View>
        ) : null}
        {isAdmin && (fRole === 'sales_manager' || fRole === 'salesman') ? (
          <CitySelect
            cities={cities}
            value={fCityId}
            onChange={(c) => {
              setFCityId(c?.id || null);
              setFCity(c?.name || '');
              setFState(c?.state || '');
            }}
            onCityAdded={(c) => setCities((prev) => (prev.some((p) => p.id === c.id) ? prev : [...prev, c].sort((a, b) => a.name.localeCompare(b.name))))}
            allowAdd={isAdmin}
            testID="user-city-select"
          />
        ) : null}
        {fRole === 'salesman' && !isManager ? (
          <SelectField
            label="Assign to manager (optional)"
            value={fManager}
            options={managers.map((m) => ({ id: m.id, label: `${m.name} · ${m.email}` }))}
            onChange={setFManager}
            placeholder="No manager assigned"
            testID="user-manager-select"
          />
        ) : null}

        {fRole === 'salesman' ? (
          <View style={styles.targetsBox} testID="user-targets-section">
            <View style={styles.targetsHeader}>
              <Feather name="target" size={14} color={theme.colors.brandPrimary} />
              <Text style={styles.targetsTitle}>Monthly targets</Text>
            </View>
            <Text style={styles.targetsSub}>
              Leave blank to skip a target. Values are per calendar month.
            </Text>
            <View style={styles.formRow}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Visits / month"
                  value={fTargetVisits}
                  onChangeText={(v) => setFTargetVisits(v.replace(/[^\d]/g, ''))}
                  placeholder="e.g., 100"
                  keyboardType="number-pad"
                  testID="user-target-visits-input"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Sales ₹ / month"
                  value={fTargetRevenue}
                  onChangeText={(v) => setFTargetRevenue(v.replace(/[^\d.]/g, ''))}
                  placeholder="e.g., 250000"
                  keyboardType="decimal-pad"
                  testID="user-target-revenue-input"
                />
              </View>
            </View>
            <FormField
              label="Product units / month"
              value={fTargetProductUnits}
              onChangeText={(v) => setFTargetProductUnits(v.replace(/[^\d]/g, ''))}
              placeholder="e.g., 50"
              keyboardType="number-pad"
              testID="user-target-product-units-input"
            />
            {(fTargetProductUnits.trim() || fTargetProductId) ? (
              <SelectField
                label="Product for unit target"
                value={fTargetProductId}
                options={products.map((p) => ({ id: p.id, label: p.name }))}
                onChange={setFTargetProductId}
                placeholder="Select the product"
                testID="user-target-product-select"
              />
            ) : null}
            <FormField
              label="Retailers added / month"
              value={fTargetRetailers}
              onChangeText={(v) => setFTargetRetailers(v.replace(/[^\d]/g, ''))}
              placeholder="e.g., 10"
              keyboardType="number-pad"
              testID="user-target-retailers-input"
            />
          </View>
        ) : null}

        {editing ? (
          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.toggleTitle}>{fActive ? 'Active' : 'Deactivated'}</Text>
              <Text style={styles.toggleSub}>
                {fActive
                  ? 'User can sign in and access the app.'
                  : 'User cannot sign in until reactivated.'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (fActive && editing && isLastSuperAdmin(editing)) {
                  showToast('Cannot deactivate the last Super Admin', 'error');
                  return;
                }
                setFActive(!fActive);
              }}
              style={[
                styles.toggle,
                { backgroundColor: fActive ? theme.colors.brandPrimary : theme.colors.borderStrong },
              ]}
              testID="user-active-toggle"
            >
              <View
                style={[
                  styles.toggleKnob,
                  { alignSelf: fActive ? 'flex-end' : 'flex-start' },
                ]}
              />
            </TouchableOpacity>
          </View>
        ) : null}
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirm && confirm.kind === 'delete'}
        title="Delete user?"
        message={`This will permanently remove ${confirm?.target.name} (${confirm?.target.email}). This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && doDelete(confirm.target)}
      />

      <ConfirmDialog
        visible={!!confirm && confirm.kind === 'role'}
        title="Change role?"
        message={`Change ${confirm?.target.name}'s role from ${
          confirm?.target.role ? ROLE_LABEL[confirm.target.role] : ''
        } to ${confirm?.newRole ? ROLE_LABEL[confirm.newRole] : ''}?`}
        confirmLabel="Change role"
        onCancel={() => setConfirm(null)}
        onConfirm={confirmRoleChange}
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
  avatarSm: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarSmText: {
    color: theme.colors.brandPrimary,
    fontSize: theme.font.base,
    fontWeight: '700',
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
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  statusPin: {
    width: 8,
    height: 8,
    borderRadius: 4,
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
  expandBtnDanger: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  expandBtnDangerText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.error,
  },
  readonlyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  readonlyText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  targetsBox: {
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.brandTertiary,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.sm,
  },
  targetsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  targetsTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  targetsSub: {
    fontSize: 11,
    color: theme.colors.onSurfaceSecondary,
  },
  formRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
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
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    paddingTop: theme.spacing.lg,
  },
  toggleTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  toggleSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  toggle: {
    width: 48,
    height: 28,
    borderRadius: 14,
    padding: 3,
    justifyContent: 'center',
  },
  toggleKnob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFF',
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
