import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { theme } from '../theme';

export function EmptyState({
  title,
  subtitle,
  imageUrl,
  testID,
}: {
  title: string;
  subtitle?: string;
  imageUrl?: string;
  testID?: string;
}) {
  return (
    <View style={styles.wrap} testID={testID}>
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.img} resizeMode="cover" />
      ) : null}
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.xxxl,
    paddingHorizontal: theme.spacing.xl,
    gap: theme.spacing.md,
  },
  img: {
    width: 160,
    height: 160,
    borderRadius: theme.radius.lg,
    marginBottom: theme.spacing.md,
    opacity: 0.85,
  },
  title: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    textAlign: 'center',
  },
});
