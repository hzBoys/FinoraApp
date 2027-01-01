import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeContext } from '../../../context/ThemeContext';
import { LAYOUT } from '../../../constants/theme';
import { FONT } from '../../../constants/typography';

type AppHeaderProps = {
  userName?: string;
  onPressProfile: () => void;
};

export const AppHeader: React.FC<AppHeaderProps> = ({
  userName = 'Pengguna',
  onPressProfile,
}) => {
  const { colors } = useThemeContext();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, LAYOUT.statusBarHeight);

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: topInset + 8,
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={styles.headerLeft}>
        <View style={styles.brandRow}>
          <Text style={[styles.appName, { color: colors.isDark ? '#FFFFFF' : colors.primary }]}>Finora</Text>
          <View style={[styles.brandDot, { backgroundColor: colors.secondary }]} />
        </View>
        <Text style={[styles.greeting, { color: colors.textSecondary }]}>
          Halo,{' '}
          <Text style={[styles.greetingName, { color: colors.textPrimary }]}>{userName}</Text> 👋
        </Text>
      </View>
      {/* Fixed-size slot pins Fino to the right gutter; the tap target is the
          mascot only, never the slot, so no invisible dead zone is pressable. */}
      <View style={styles.mascotSlot}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onPressProfile}
          style={styles.mascotTouchable}
          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        >
          <Image
            source={require('../../../../assets/fino.png')}
            style={styles.mascot}
            resizeMode="contain"
            accessibilityRole="image"
            accessibilityLabel="Fino, maskot Finora"
          />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    paddingTop: LAYOUT.statusBarHeight + 8,
    paddingBottom: 12,
    paddingHorizontal: LAYOUT.screenGutter,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  headerLeft: {
    // Takes all remaining width so the right item always sits on the gutter.
    flex: 1,
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 4,
    marginBottom: 4,
  },
  appName: {
    fontFamily: FONT.bold,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  greeting: {
    fontFamily: FONT.medium,
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  greetingName: {
    fontFamily: FONT.semiBold,
    fontWeight: '600',
  },
  mascotSlot: {
    width: 77,
    height: 52,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  mascotTouchable: {
    height: 52,
  },
  mascot: {
    height: 52,
    // aspectRatio alone is ignored on react-native-web (the element then takes
    // the PNG's natural 260px width and centres the art inside it), so the
    // width is explicit. 77 = 52 * 260 / 176.
    width: 77,
    aspectRatio: 260 / 176,
  },
});
