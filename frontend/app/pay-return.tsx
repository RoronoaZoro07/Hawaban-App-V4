import React, { useEffect } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api } from '@/src/api';
import { theme } from '@/src/theme';

export default function PayReturn() {
  const params = useLocalSearchParams<{ session_id?: string }>();
  const router = useRouter();

  useEffect(() => {
    const run = async () => {
      const sid = (params.session_id as string) || '';
      if (!sid) {
        router.replace('/');
        return;
      }
      try {
        const r = await api.getPaymentSession(sid);
        const orderId = r?.order?.id;
        if (orderId) {
          router.replace(`/pay/${orderId}`);
          return;
        }
      } catch {
        // ignore
      }
      router.replace('/');
    };
    run();
  }, [params.session_id, router]);

  return (
    <SafeAreaView style={styles.center}>
      <ActivityIndicator color={theme.colors.brandPrimary} />
      <Text style={styles.text} testID="pay-return-text">Finalising payment…</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface, gap: 12 },
  text: { fontSize: theme.font.base, color: theme.colors.muted },
});
