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
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import BottomSheet from '@/src/components/BottomSheet';
import ConfirmDialog from '@/src/components/ConfirmDialog';
import { EmptyState } from '@/src/components/EmptyState';
import { FormField, PrimaryButton, ErrorText } from '@/src/components/Form';
import { showToast } from '@/src/components/Toast';

interface Product {
  id: string;
  name: string;
  unit_price: number;
  category?: string | null;
  stock?: number | null;
  image_url?: string | null;
  sku?: string | null;
  description?: string | null;
}

type ViewMode = 'grid' | 'list';
type SortKey = 'name' | 'price_asc' | 'price_desc';

const SORT_LABEL: Record<SortKey, string> = {
  name: 'Name (A → Z)',
  price_asc: 'Price (low → high)',
  price_desc: 'Price (high → low)',
};

function inr(n: number): string {
  return `₹${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export default function ProductsScreen() {
  const [items, setItems] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sort, setSort] = useState<SortKey>('name');
  const [sortSheetOpen, setSortSheetOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  const [fName, setFName] = useState('');
  const [fPrice, setFPrice] = useState('');
  const [fCategory, setFCategory] = useState('');
  const [fSku, setFSku] = useState('');
  const [fImage, setFImage] = useState('');
  const [fDescription, setFDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Product | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, cats] = await Promise.all([
        api.listProducts(),
        api.listProductCategories().catch(() => ({ categories: [] })),
      ]);
      setItems(list as Product[]);
      setCategories((cats as { categories: string[] }).categories || []);
    } catch (e: any) {
      showToast(e.message || 'Failed to load products', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    let out = items;
    if (selectedCategory !== 'All') {
      out = out.filter((p) => (p.category || 'Uncategorized') === selectedCategory);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      out = out.filter(
        (p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q),
      );
    }
    const sorted = [...out];
    if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'price_asc') sorted.sort((a, b) => a.unit_price - b.unit_price);
    if (sort === 'price_desc') sorted.sort((a, b) => b.unit_price - a.unit_price);
    return sorted;
  }, [items, selectedCategory, search, sort]);

  const openAdd = () => {
    setEditing(null);
    setFName('');
    setFPrice('');
    setFCategory('');
    setFSku('');
    setFImage('');
    setFDescription('');
    setFormError(null);
    setSheetOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setFName(p.name);
    setFPrice(String(p.unit_price));
    setFCategory(p.category || '');
    setFSku(p.sku || '');
    setFImage(p.image_url || '');
    setFDescription(p.description || '');
    setFormError(null);
    setSheetOpen(true);
  };

  const save = async () => {
    setFormError(null);
    if (!fName.trim()) return setFormError('Product name is required.');
    const price = parseFloat(fPrice);
    if (Number.isNaN(price) || price < 0) return setFormError('Enter a valid unit price (0 or more).');
    setSaving(true);
    try {
      const body: any = {
        name: fName.trim(),
        unit_price: price,
        category: fCategory.trim() || null,
        sku: fSku.trim() || null,
        image_url: fImage.trim() || null,
        description: fDescription.trim() || null,
      };
      if (editing) {
        await api.updateProduct(editing.id, body);
        showToast('Product updated', 'success');
      } else {
        await api.createProduct(body);
        showToast('Product added', 'success');
      }
      setSheetOpen(false);
      await load();
    } catch (e: any) {
      setFormError(e.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async (p: Product) => {
    try {
      await api.deleteProduct(p.id);
      showToast('Product deleted', 'success');
      setConfirmDelete(null);
      await load();
    } catch (e: any) {
      setConfirmDelete(null);
      showToast(e.message || 'Delete failed', 'error');
    }
  };

  const chipRow = ['All', ...categories, 'Uncategorized'];

  const renderGridCard = (p: Product) => {
    return (
      <TouchableOpacity
        key={p.id}
        style={styles.gridCard}
        onPress={() => openEdit(p)}
        activeOpacity={0.85}
        testID={`product-card-${p.name}`}
      >
        <View style={styles.gridImageWrap}>
          {p.image_url ? (
            <Image source={{ uri: p.image_url }} style={styles.gridImage} resizeMode="cover" />
          ) : (
            <View style={styles.gridImagePlaceholder}>
              <Feather name="package" size={30} color={theme.colors.brandPrimary} />
            </View>
          )}
          {p.category ? (
            <View style={styles.gridCatBadge}>
              <Text style={styles.gridCatBadgeText} numberOfLines={1}>{p.category}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.gridBody}>
          <Text style={styles.gridName} numberOfLines={2}>{p.name}</Text>
          {p.sku ? <Text style={styles.gridSku} numberOfLines={1}>SKU · {p.sku}</Text> : null}
          <View style={styles.gridBottomRow}>
            <Text style={styles.gridPrice}>{inr(p.unit_price)}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderListCard = ({ item }: { item: Product }) => {
    return (
      <TouchableOpacity
        style={styles.listCard}
        onPress={() => openEdit(item)}
        activeOpacity={0.85}
        testID={`product-list-${item.name}`}
      >
        {item.image_url ? (
          <Image source={{ uri: item.image_url }} style={styles.listImage} resizeMode="cover" />
        ) : (
          <View style={[styles.listImage, styles.gridImagePlaceholder]}>
            <Feather name="package" size={22} color={theme.colors.brandPrimary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.listName} numberOfLines={1}>{item.name}</Text>
          <Text style={styles.listSub} numberOfLines={1}>
            {item.category || 'Uncategorized'}{item.sku ? ` · ${item.sku}` : ''}
          </Text>
        </View>
        <Text style={styles.listPrice}>{inr(item.unit_price)}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title="Products"
        subtitle={`${items.length} in catalog`}
        action="Add"
        onAction={openAdd}
        actionTestID="products-add-button"
      />

      {/* Search + view toggle */}
      <View style={styles.controlBar}>
        <View style={styles.searchBox} testID="products-search-box">
          <Feather name="search" size={16} color={theme.colors.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search products or SKU"
            placeholderTextColor={theme.colors.muted}
            style={styles.searchInput}
            returnKeyType="search"
            testID="products-search-input"
          />
          {search.length > 0 ? (
            <TouchableOpacity onPress={() => setSearch('')} testID="products-search-clear">
              <Feather name="x-circle" size={16} color={theme.colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={() => setSortSheetOpen(true)}
          style={styles.iconBtn}
          testID="products-sort-btn"
          activeOpacity={0.85}
        >
          <Feather name="sliders" size={16} color={theme.colors.brandPrimary} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
          style={styles.iconBtn}
          testID="products-view-toggle"
          activeOpacity={0.85}
        >
          <Feather name={viewMode === 'grid' ? 'list' : 'grid'} size={16} color={theme.colors.brandPrimary} />
        </TouchableOpacity>
      </View>

      {/* Category chip row (fixed, sticky-ish above the list) */}
      <View style={styles.chipRowWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {chipRow.map((c) => {
            const active = selectedCategory === c;
            return (
              <TouchableOpacity
                key={c}
                onPress={() => setSelectedCategory(c)}
                style={[styles.chip, active && styles.chipActive]}
                testID={`products-category-${c}`}
                activeOpacity={0.85}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search || selectedCategory !== 'All' ? 'No matches' : 'No products yet'}
          subtitle={search || selectedCategory !== 'All' ? 'Try clearing the search or category filter.' : 'Add products so your team can book orders.'}
          imageUrl="https://images.pexels.com/photos/12732218/pexels-photo-12732218.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940"
          testID="products-empty"
        />
      ) : viewMode === 'grid' ? (
        <ScrollView
          contentContainerStyle={styles.gridContent}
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
          <View style={styles.gridRow}>
            {filtered.map(renderGridCard)}
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderListCard}
          style={{ flex: 1 }}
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
        />
      )}

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit product' : 'Add new product'}
        testID="product-sheet"
        footer={
          <>
            <ErrorText testID="product-form-error">{formError}</ErrorText>
            <PrimaryButton
              label={editing ? 'Save changes' : 'Add product'}
              onPress={save}
              loading={saving}
              testID="product-save-button"
            />
            {editing ? (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => setConfirmDelete(editing)}
                testID="product-delete-button"
              >
                <Feather name="trash-2" size={16} color={theme.colors.error} />
                <Text style={styles.deleteText}>Delete product</Text>
              </TouchableOpacity>
            ) : null}
          </>
        }
      >
        <FormField
          label="Product name"
          value={fName}
          onChangeText={setFName}
          placeholder="e.g., Premium Detergent 1kg"
          autoCapitalize="words"
          testID="product-name-input"
        />
        <View style={styles.formRow}>
          <View style={{ flex: 1 }}>
            <FormField
              label="Unit price (₹)"
              value={fPrice}
              onChangeText={(v) => setFPrice(v.replace(/[^\d.]/g, ''))}
              placeholder="0.00"
              keyboardType="decimal-pad"
              testID="product-price-input"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="SKU"
              value={fSku}
              onChangeText={setFSku}
              placeholder="e.g., SKU-123"
              autoCapitalize="characters"
              testID="product-sku-input"
            />
          </View>
        </View>
        <FormField
          label="Category"
          value={fCategory}
          onChangeText={setFCategory}
          placeholder="e.g., Groceries"
          autoCapitalize="words"
          testID="product-category-input"
        />
        <FormField
          label="Image URL (optional)"
          value={fImage}
          onChangeText={setFImage}
          placeholder="https://…"
          autoCapitalize="none"
          testID="product-image-input"
        />
        <FormField
          label="Description (optional)"
          value={fDescription}
          onChangeText={setFDescription}
          placeholder="Short description shown to salesmen"
          multiline
          testID="product-desc-input"
        />
      </BottomSheet>

      {/* Sort sheet */}
      <BottomSheet
        visible={sortSheetOpen}
        onClose={() => setSortSheetOpen(false)}
        title="Sort products by"
        testID="product-sort-sheet"
      >
        {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
          <TouchableOpacity
            key={k}
            onPress={() => {
              setSort(k);
              setSortSheetOpen(false);
            }}
            style={styles.sortRow}
            testID={`product-sort-${k}`}
          >
            <Feather
              name={sort === k ? 'check-circle' : 'circle'}
              size={18}
              color={sort === k ? theme.colors.brandPrimary : theme.colors.muted}
            />
            <Text style={styles.sortText}>{SORT_LABEL[k]}</Text>
          </TouchableOpacity>
        ))}
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirmDelete}
        title="Delete product?"
        message={`Remove ${confirmDelete?.name} from the catalog?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && doDelete(confirmDelete)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  controlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  chipRowWrap: {
    height: 56,
    justifyContent: 'center',
  },
  chipRow: {
    paddingHorizontal: theme.spacing.lg,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  chipActive: {
    backgroundColor: theme.colors.brandPrimary,
    borderColor: theme.colors.brandPrimary,
  },
  chipText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.onSurfaceSecondary,
  },
  chipTextActive: {
    color: theme.colors.onBrandPrimary,
  },

  listContent: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: 140 },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: theme.spacing.md,
  },
  listImage: {
    width: 56,
    height: 56,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.brandTertiary,
  },
  listName: { fontSize: theme.font.lg, fontWeight: '700', color: theme.colors.onSurface },
  listSub: { fontSize: theme.font.sm, color: theme.colors.muted, marginTop: 2 },
  listPrice: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },

  gridContent: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    paddingBottom: 140,
  },
  gridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  gridCard: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  gridImageWrap: {
    aspectRatio: 1.15,
    backgroundColor: theme.colors.brandTertiary,
    position: 'relative',
  },
  gridImage: { width: '100%', height: '100%' },
  gridImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%',
    backgroundColor: theme.colors.brandTertiary,
  },
  gridCatBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    maxWidth: '80%',
  },
  gridCatBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  gridBody: { padding: theme.spacing.md, gap: 4 },
  gridName: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
    minHeight: 36,
  },
  gridSku: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  gridBottomRow: {
    marginTop: 4,
  },
  gridPrice: {
    fontSize: theme.font.lg,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },
  stockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  stockDot: { width: 6, height: 6, borderRadius: 3 },
  stockText: { fontSize: 11, fontWeight: '700' },

  formRow: { flexDirection: 'row', gap: theme.spacing.md },

  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  sortText: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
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
