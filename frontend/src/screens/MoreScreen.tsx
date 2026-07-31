import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';
import { useAuth } from '@/src/auth';
import { theme, ROLE_LABEL, THEME_MODE_KEY, type ThemeMode } from '@/src/theme';
import { storage } from '@/src/utils/storage';
import { showToast } from '@/src/components/Toast';
import ScreenHeader from '@/src/components/ScreenHeader';

type IconName = keyof typeof Feather.glyphMap;

interface RowLink {
  key: string;
  icon: IconName;
  label: string;
  hint?: string;
  target: string;
  testID: string;
}

export default function MoreScreen() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [themeMode, setThemeModeState] = useState<ThemeMode>(theme.mode);
  const [switchingTheme, setSwitchingTheme] = useState(false);

  useEffect(() => {
    (async () => {
      const stored = await storage.getItem<ThemeMode>(THEME_MODE_KEY, theme.mode);
      if (stored === 'light' || stored === 'dark') setThemeModeState(stored);
    })();
  }, []);

  const toggleThemeMode = async (next: ThemeMode) => {
    if (next === themeMode || switchingTheme) return;
    setSwitchingTheme(true);
    await storage.setItem(THEME_MODE_KEY, next);
    setThemeModeState(next);
    showToast(`Switching to ${next} theme…`, 'success');
    // A JS reload is required for RN's StyleSheet-captured colours to pick
    // up the new palette across every already-mounted screen.
    setTimeout(async () => {
      // Web preview: expo-updates is a no-op, so fall back to a full page
      // reload which is functionally equivalent for the RN-Web bundle.
      if (Platform.OS === 'web') {
        // @ts-ignore - `location` is defined on RN-Web at runtime
        if (typeof window !== 'undefined' && window.location?.reload) {
          window.location.reload();
          return;
        }
      }
      // Native dev (Expo Go) — DevSettings.reload() gives us a fast JS reload.
      if (__DEV__ && DevSettings && typeof DevSettings.reload === 'function') {
        try {
          DevSettings.reload();
          return;
        } catch {
          // fall through to expo-updates
        }
      }
      try {
        await Updates.reloadAsync();
      } catch {
        // Nothing else to do — the setting is saved; next cold start applies it.
        setSwitchingTheme(false);
      }
    }, 300);
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/login');
  };

  const role = user?.role;

  const links: RowLink[] = [];
  // Attendance & Leave — available to every role, contextual UI beneath.
  links.push({
    key: 'attendance',
    icon: 'clipboard',
    label: 'Attendance & Leave',
    hint:
      role === 'salesman'
        ? 'Apply for leave, view logs and balances'
        : role === 'sales_manager'
        ? 'Approve requests and view team logs'
        : 'HR settings, approvals and requests',
    target: '/hr',
    testID: 'more-link-attendance',
  });
  if (role === 'super_admin' || role === 'sales_manager') {
    const prefix = role === 'super_admin' ? '/(admin)' : '/(manager)';
    links.push({
      key: 'tracking',
      icon: 'map-pin',
      label: 'Live Tracking',
      hint: 'See who is on the clock and their route',
      target: `${prefix}/tracking`,
      testID: 'more-link-tracking',
    });
    links.push({
      key: 'history',
      icon: 'clock',
      label: 'Salesman timeline',
      hint: "Browse any salesman's daily route history",
      target: '/tracking/history',
      testID: 'more-link-history',
    });
    links.push({
      key: 'beat',
      icon: 'map',
      label: 'Beat plan',
      hint: 'Cluster retailers into daily beats',
      target: `${prefix}/beat`,
      testID: 'more-link-beat',
    });
  }
  if (role === 'salesman') {
    links.push({
      key: 'add-retailer',
      icon: 'plus-circle',
      label: 'Add retailer',
      hint: 'Register a new retailer in your area',
      target: '/retailer/new',
      testID: 'more-link-add-retailer',
    });
    links.push({
      key: 'my-retailers',
      icon: 'shopping-bag',
      label: 'My retailers',
      hint: 'Retailers assigned to you',
      target: '/retailer',
      testID: 'more-link-my-retailers',
    });
  }

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader title="Account" subtitle="Profile and preferences" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {user?.name?.charAt(0).toUpperCase() ?? '?'}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} testID="more-user-name">{user?.name}</Text>
            <Text style={styles.email}>{user?.email}</Text>
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{user ? ROLE_LABEL[user.role] : ''}</Text>
            </View>
          </View>
        </View>

        {links.length > 0 && (
          <View style={styles.section}>
            {links.map((l) => (
              <TouchableOpacity
                key={l.key}
                style={styles.linkRow}
                onPress={() => router.push(l.target as any)}
                activeOpacity={0.85}
                testID={l.testID}
              >
                <View style={styles.linkIcon}>
                  <Feather name={l.icon} size={18} color={theme.colors.brandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.linkLabel}>{l.label}</Text>
                  {l.hint && <Text style={styles.linkHint}>{l.hint}</Text>}
                </View>
                <Feather name="chevron-right" size={18} color={theme.colors.muted} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Appearance: light / dark mode toggle */}
        <View style={styles.section}>
          <View style={styles.linkRow}>
            <View style={styles.linkIcon}>
              <Feather
                name={themeMode === 'dark' ? 'moon' : 'sun'}
                size={18}
                color={theme.colors.brandPrimary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.linkLabel}>Appearance</Text>
              <Text style={styles.linkHint}>
                {themeMode === 'dark'
                  ? 'Dark mode across the whole app'
                  : 'Light mode across the whole app'}
              </Text>
            </View>
            {switchingTheme ? (
              <ActivityIndicator color={theme.colors.brandPrimary} testID="theme-toggle-loading" />
            ) : (
              <View style={styles.themeSeg}>
                <TouchableOpacity
                  style={[styles.themeSegItem, themeMode === 'light' && styles.themeSegItemActive]}
                  onPress={() => toggleThemeMode('light')}
                  testID="theme-toggle-light"
                >
                  <Feather
                    name="sun"
                    size={14}
                    color={themeMode === 'light' ? theme.colors.onBrandPrimary : theme.colors.muted}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.themeSegItem, themeMode === 'dark' && styles.themeSegItemActive]}
                  onPress={() => toggleThemeMode('dark')}
                  testID="theme-toggle-dark"
                >
                  <Feather
                    name="moon"
                    size={14}
                    color={themeMode === 'dark' ? theme.colors.onBrandPrimary : theme.colors.muted}
                  />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        <TouchableOpacity
          style={styles.rowBtn}
          onPress={handleSignOut}
          activeOpacity={0.9}
          testID="signout-button"
        >
          <Feather name="log-out" size={18} color={theme.colors.error} />
          <Text style={styles.rowBtnText}>Sign out</Text>
          <Feather name="chevron-right" size={18} color={theme.colors.muted} />
        </TouchableOpacity>

        <View style={styles.footer}>
          <Text style={styles.footerText}>SalesBeat</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surface },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    paddingBottom: 40,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.brandTertiary,
    borderRadius: theme.radius.lg,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: theme.colors.onBrandPrimary,
    fontSize: theme.font.xl,
    fontWeight: '700',
  },
  name: {
    fontSize: theme.font.xl,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  email: {
    fontSize: theme.font.base,
    color: theme.colors.onSurfaceSecondary,
    marginTop: 2,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.brandPrimary,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    marginTop: theme.spacing.sm,
  },
  roleText: {
    color: theme.colors.onBrandPrimary,
    fontSize: theme.font.sm,
    fontWeight: '700',
  },
  section: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.divider,
    overflow: 'hidden',
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.divider,
  },
  linkIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: theme.colors.brandTertiary,
    alignItems: 'center', justifyContent: 'center',
  },
  linkLabel: { fontSize: 14, fontWeight: '700', color: theme.colors.onSurface },
  linkHint: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  themeSeg: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.pill,
    padding: 3,
    gap: 3,
  },
  themeSegItem: {
    width: 32,
    height: 30,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeSegItemActive: {
    backgroundColor: theme.colors.brandPrimary,
  },
  rowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 16,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
  },
  rowBtnText: {
    flex: 1,
    fontSize: theme.font.lg,
    fontWeight: '600',
    color: theme.colors.error,
  },
  footer: {
    marginTop: theme.spacing.xl,
    alignItems: 'center',
  },
  footerText: {
    color: theme.colors.muted,
    fontSize: theme.font.sm,
  },
});
