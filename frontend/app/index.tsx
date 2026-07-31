import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';

export default function Index() {
  const { user, loading } = useAuth();

  useEffect(() => {}, []);

  if (loading) {
    return (
      <View style={styles.center} testID="splash-loading">
        <ActivityIndicator size="large" color={theme.colors.brandPrimary} />
      </View>
    );
  }

  if (!user) return <Redirect href="/login" />;

  if (user.role === 'super_admin' || user.role === 'admin') return <Redirect href="/(admin)/dashboard" />;
  if (user.role === 'sales_manager') return <Redirect href="/(manager)/dashboard" />;
  return <Redirect href="/(salesman)/home" />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
  },
});
