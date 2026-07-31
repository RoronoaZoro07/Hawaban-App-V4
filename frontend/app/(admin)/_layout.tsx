import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { View, ActivityIndicator, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function AdminLayout() {
  const { user, loading } = useAuth();
  const insets = useSafeAreaInsets();

  if (loading)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={theme.colors.brandPrimary} />
      </View>
    );
  if (!user) return <Redirect href="/login" />;
  if (user.role !== 'super_admin' && user.role !== 'admin') {
    if (user.role === 'sales_manager') return <Redirect href="/(manager)/dashboard" />;
    return <Redirect href="/(salesman)/home" />;
  }

  // Auto-adjust for system navigation bar / home indicator.
  // On phones with 3-button navigation Android reports insets.bottom>0;
  // gesture-nav phones and clean-bottom phones report 0 — keep a 10pt padding.
  const bottomInset = insets.bottom;
  const barPaddingBottom = Math.max(bottomInset, Platform.OS === 'ios' ? 16 : 10);
  const barHeight = 58 + barPaddingBottom;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.brandPrimary,
        tabBarInactiveTintColor: theme.colors.muted,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.divider,
          height: barHeight,
          paddingTop: 8,
          paddingBottom: barPaddingBottom,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color, size }) => <Feather name="pie-chart" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="users"
        options={{
          title: 'Users',
          tabBarIcon: ({ color, size }) => <Feather name="users" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="dealers"
        options={{
          title: 'Retailers',
          tabBarIcon: ({ color, size }) => <Feather name="shopping-bag" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="tracking"
        options={{
          href: null,
          title: 'Track',
          tabBarIcon: ({ color, size }) => <Feather name="map-pin" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="products"
        options={{
          title: 'Products',
          tabBarIcon: ({ color, size }) => <Feather name="package" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="visits"
        options={{
          title: 'Visits',
          tabBarIcon: ({ color, size }) => <Feather name="calendar" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="beat"
        options={{
          href: null,
          title: 'Beat',
          tabBarIcon: ({ color, size }) => <Feather name="map" size={size ?? 22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color, size }) => <Feather name="menu" size={size ?? 22} color={color} />,
        }}
      />
    </Tabs>
  );
}
