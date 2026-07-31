import React from 'react';
import { View, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { theme } from '@/src/theme';

interface Props {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  testID?: string;
}

export default function SearchBar({ value, onChangeText, placeholder = 'Search…', testID }: Props) {
  return (
    <View style={styles.wrap}>
      <Feather name="search" size={16} color={theme.colors.muted} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.muted}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        testID={testID}
      />
      {value ? (
        <TouchableOpacity onPress={() => onChangeText('')} testID={testID ? `${testID}-clear` : undefined}>
          <Feather name="x" size={16} color={theme.colors.muted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    height: 40,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  input: {
    flex: 1,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    paddingVertical: 0,
  },
});
