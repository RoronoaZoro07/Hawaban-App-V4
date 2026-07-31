import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { theme } from '../theme';

export type ToastKind = 'success' | 'error' | 'info';
export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

let listener: ((t: ToastItem) => void) | null = null;
let seq = 0;
export function showToast(message: string, kind: ToastKind = 'info') {
  seq += 1;
  listener?.({ id: seq, message, kind });
}

export function ToastHost() {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [opacity] = useState(new Animated.Value(0));

  useEffect(() => {
    listener = (t) => {
      setToast(t);
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver: true }).start(() => {
          setToast(null);
        });
      }, 3200);
    };
    return () => {
      listener = null;
    };
  }, [opacity]);

  if (!toast) return null;
  const bg =
    toast.kind === 'success'
      ? theme.colors.success
      : toast.kind === 'error'
      ? theme.colors.error
      : theme.colors.onSurface;
  const icon =
    toast.kind === 'success' ? 'check-circle' : toast.kind === 'error' ? 'alert-circle' : 'info';

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.wrap, { top: insets.top + 12, opacity }]}
      testID={`toast-${toast.kind}`}
    >
      <View style={[styles.toast, { backgroundColor: bg }]}>
        <Feather name={icon as any} size={18} color="#FFF" />
        <Text style={styles.msg} numberOfLines={3}>
          {toast.message}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 999,
    paddingHorizontal: 16,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: theme.radius.pill,
    maxWidth: 480,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  msg: {
    color: '#FFF',
    fontSize: theme.font.base,
    fontWeight: '600',
    flexShrink: 1,
  },
});
