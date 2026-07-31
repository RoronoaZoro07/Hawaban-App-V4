import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { theme } from '../theme';
import NotificationBell from './NotificationBell';

export default function ScreenHeader({
  title,
  subtitle,
  action,
  onAction,
  actionIcon = 'plus',
  actionTestID,
  showBell = false,
}: {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
  actionIcon?: keyof typeof Feather.glyphMap;
  actionTestID?: string;
  showBell?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8 }]}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} testID="screen-header-title">{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {showBell ? <NotificationBell /> : null}
        {action && onAction ? (
          <TouchableOpacity
            onPress={onAction}
            style={styles.actionBtn}
            activeOpacity={0.85}
            testID={actionTestID}
          >
            <Feather name={actionIcon} size={16} color={theme.colors.onBrandPrimary} />
            <Text style={styles.actionText}>{action}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: theme.spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  title: {
    fontSize: theme.font.xxl,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  subtitle: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    marginTop: 2,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.brandPrimary,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 10,
    borderRadius: theme.radius.pill,
  },
  actionText: {
    color: theme.colors.onBrandPrimary,
    fontSize: theme.font.base,
    fontWeight: '700',
  },
});
