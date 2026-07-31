import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { theme } from '../theme';
import { api } from '../api';

export default function NotificationBell({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const r = await api.notificationsUnreadCount();
      setUnread(r?.count ?? 0);
    } catch {
      // silent — bell is best-effort
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const badge = unread > 99 ? '99+' : String(unread);

  return (
    <TouchableOpacity
      style={[styles.wrap, compact && styles.compact]}
      onPress={() => router.push('/notifications')}
      activeOpacity={0.85}
      testID="notif-bell"
    >
      <Feather name="bell" size={18} color={theme.colors.onSurface} />
      {unread > 0 ? (
        <View style={styles.badge} testID="notif-bell-badge">
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: theme.colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
