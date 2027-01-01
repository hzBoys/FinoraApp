import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';

/**
 * Honest progress for an AI flow: each step flips only when the matching await
 * resolves. No count-up timer, no invented percentage.
 */
export const AiPhaseList: React.FC<{
  steps: { key: string; label: string }[];
  current: string;
}> = ({ steps, current }) => {
  const { colors } = useThemeContext();
  const currentIndex = Math.max(0, steps.findIndex((s) => s.key === current));

  return (
    <View style={styles.wrap}>
      {steps.map((step, index) => {
        const done = index < currentIndex;
        const active = index === currentIndex;
        const tint = done ? colors.incomeText : active ? colors.primary : colors.textMuted;
        return (
          <View key={step.key} style={styles.row}>
            <View style={styles.iconSlot}>
              {done ? (
                <Ionicons name="checkmark-circle" size={16} color={colors.incomeText} />
              ) : active ? (
                <View style={[styles.dot, { backgroundColor: colors.secondary }]} />
              ) : (
                <View style={[styles.dot, { backgroundColor: colors.border }]} />
              )}
            </View>
            <Text style={[styles.label, { color: tint, fontFamily: active ? FONT.semiBold : FONT.regular }]}>
              {step.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    gap: 10,
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconSlot: {
    width: 16,
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  label: {
    fontSize: 13,
    flex: 1,
  },
});
