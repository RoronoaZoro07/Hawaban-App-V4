import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  ref_type?: string | null;
  ref_id?: string | null;
  read: boolean;
  created_at: string;
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
}

function iconFor(type: string): { name: keyof typeof Feather.glyphMap; color: string } {
  switch (type) {
    case 'visit_assigned':
      return { name: 'map-pin', color: theme.colors.info };
    case 'order_booked':
      return { name: 'shopping-cart', color: theme.colors.brandPrimary };
    case 'payment_collected':
      return { name: 'credit-card', color: theme.colors.success };
    case 'hr_request_created':
      return { name: 'send', color: theme.colors.warning };
    case 'hr_request_approved':
      return { name: 'check-circle', color: theme.colors.success };
    case 'hr_request_rejected':
    case 'hr_request_cancelled':
      return { name: 'x-circle', color: theme.colors.error };
    default:
      return { name: 'bell', color: theme.colors.muted };
  }
}

export default function NotificationsScreen() {
  const router = useRouter();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.listNotifications();
      setItems(list as Notification[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load notifications', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const unread = items.filter((n) => !n.read).length;

  const openItem = async (n: Notification) => {
    if (!n.read) {
      try {
        await api.markNotificationRead(n.id);
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      } catch {
        // silent
      }
    }
    if (n.ref_type === 'visit' && n.ref_id) {
      router.push(`/visit/${n.ref_id}`);
    } else if (n.ref_type === 'order' && n.ref_id) {
      // Order booked / payment collected — jump to the pay/receipt screen
      router.push(`/pay/${n.ref_id}`);
    } else if (n.ref_type === 'hr_request') {
      // Route to the right HR screen depending on the notification kind.
      if (n.type === 'hr_request_created') {
        // Manager/admin — jump to the pending approvals queue and highlight the request
        router.push(n.ref_id ? `/hr/pending-approvals?highlight=${n.ref_id}` : '/hr/pending-approvals');
      } else {
        // Salesman-facing notifications (approved/rejected/cancelled)
        router.push(n.ref_id ? `/hr/requests-history?highlight=${n.ref_id}` : '/hr/requests-history');
      }
    }
  };

  const markAll = async () => {
    if (unread === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await api.markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      showToast('All caught up', 'success');
    } catch (e: any) {
      showToast(e.message || 'Failed to mark all read', 'error');
    } finally {
      setMarkingAll(false);
    }
  };

  const renderItem = ({ item }: { item: Notification }) => {
    const ic = iconFor(item.type);
    return (
      <TouchableOpacity
        style={[styles.row, !item.read && styles.rowUnread]}
        onPress={() => openItem(item)}
        activeOpacity={0.85}
        testID={`notif-item-${item.id}`}
      >
        <View style={[styles.iconWrap, { backgroundColor: `${ic.color}18` }]}>
          <Feather name={ic.name} size={18} color={ic.color} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.rowTop}>
            <Text
              style={[styles.title, !item.read && styles.titleUnread]}
              numberOfLines={1}
              testID={`notif-title-${item.id}`}
            >
              {item.title}
            </Text>
            {!item.read ? <View style={styles.unreadDot} testID={`notif-unread-dot-${item.id}`} /> : null}
          </View>
          <Text style={styles.body} numberOfLines={2}>{item.body}</Text>
          <Text style={styles.when}>{formatWhen(item.created_at)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="notif-back">
          <Feather name="arrow-left" size={20} color={theme.colors.onSurface} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Notifications</Text>
          <Text style={styles.headerSub}>
            {unread > 0 ? `${unread} unread` : 'All caught up'}
          </Text>
        </View>
        <TouchableOpacity
          onPress={markAll}
          disabled={unread === 0 || markingAll}
          style={[styles.markAllBtn, (unread === 0 || markingAll) && styles.markAllBtnDisabled]}
          testID="notif-mark-all-read"
        >
          <Text style={styles.markAllText}>Mark all read</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator color={theme.colors.brandPrimary} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          renderItem={renderItem}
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
                <Feather name="bell" size={40} color={theme.colors.brandPrimary} />
              </View>
              <Text style={styles.emptyTitle} testID="notif-empty">No notifications yet</Text>
              <Text style={styles.emptySub}>
                {"You'll see visit assignments, orders, and other updates here."}
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surface },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    gap: theme.spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  headerSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  markAllBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.brandTertiary,
  },
  markAllBtnDisabled: {
    opacity: 0.5,
  },
  markAllText: {
    fontSize: theme.font.sm,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  centerLoader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    paddingBottom: 80,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rowUnread: {
    backgroundColor: theme.colors.brandTertiary,
    borderColor: theme.colors.brandSecondary,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    flex: 1,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    fontWeight: '600',
  },
  titleUnread: {
    fontWeight: '800',
    color: theme.colors.brandPrimary,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.brandPrimary,
  },
  body: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurfaceSecondary,
    marginTop: 4,
    lineHeight: 18,
  },
  when: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 6,
  },
  emptyWrap: {
    alignItems: 'center',
    padding: theme.spacing.xxl,
    gap: theme.spacing.md,
  },
  iconRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  emptySub: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
    maxWidth: 300,
  },
});
