import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ActivityIndicator, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import ScreenHeader from '@/src/components/ScreenHeader';
import { EmptyState } from '@/src/components/EmptyState';

interface Retailer { id: string; name: string; address?: string; phone?: string; photo_base64?: string | null }

export default function SalesmanRetailersScreen() {
  const router = useRouter();
  const [items, setItems] = useState<Retailer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await api.listDealers();
      setItems(rows as Retailer[]);
    } catch {
      // silent
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader
        title="My retailers"
        subtitle="Retailers assigned to you"
        action="Add"
        onAction={() => router.push('/retailer/new' as any)}
        actionTestID="my-retailers-add-btn"
      />
      {loading ? (
        <ActivityIndicator color={theme.colors.brandPrimary} style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={theme.colors.brandPrimary} />}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          ListEmptyComponent={
            <View style={{ marginTop: 24 }}>
              <EmptyState
                icon="shopping-bag"
                title="No retailers yet"
                body="Tap +Add to register your first retailer."
              />
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              activeOpacity={0.85}
              onPress={() => router.push(`/dealer/${item.id}` as any)}
              testID={`my-retailer-row-${item.id}`}
            >
              {item.photo_base64 ? (
                <Image source={{ uri: item.photo_base64 }} style={styles.dp} />
              ) : (
                <View style={styles.icon}><Feather name="shopping-bag" size={18} color={theme.colors.brandPrimary} /></View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName} numberOfLines={1}>{item.name}</Text>
                {!!item.address && <Text style={styles.rowSub} numberOfLines={1}>{item.address}</Text>}
              </View>
              <Feather name="chevron-right" size={18} color={theme.colors.muted} />
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: 14, borderRadius: 14,
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.divider,
  },
  icon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center', justifyContent: 'center',
  },
  dp: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: theme.colors.brandTertiary,
  },
  rowName: { fontSize: 14, fontWeight: '700', color: theme.colors.onSurface },
  rowSub: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
});
