import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import {
  AssistantCtaAction,
  AssistantPresentation,
  FinoraAssistantState,
} from '../../../models/financialAssistant';

export type FinoraAssistantCardProps = {
  assistantState?: FinoraAssistantState;
  presentation?: AssistantPresentation | null;
  explanation?: string;
  isLoading?: boolean;
  isFallback?: boolean;
  onRefresh?: () => void;
  onAction?: (action: AssistantCtaAction) => void;
  onCompleteProfile?: () => void;
  onClassifyTransactions?: () => void;
  onManageGoals?: () => void;
  onWhySafeToSpend?: () => void;
  onViewTransactions?: () => void;
};

export const FinoraAssistantCard = React.memo(function FinoraAssistantCard({
  assistantState,
  presentation: propPresentation,
  explanation: propExplanation,
  isLoading: propIsLoading,
  isFallback: propIsFallback,
  onRefresh: propOnRefresh,
  onAction,
  onCompleteProfile,
  onClassifyTransactions,
  onManageGoals,
  onWhySafeToSpend,
  onViewTransactions,
}: FinoraAssistantCardProps) {
  const { colors } = useThemeContext();

  const presentation = propPresentation ?? assistantState?.presentation ?? null;
  const explanation = propExplanation ?? assistantState?.explanation ?? '';
  const isLoading = propIsLoading ?? assistantState?.isLoading ?? assistantState?.loading ?? false;
  const isFallback = propIsFallback ?? assistantState?.isFallback ?? false;
  const onRefresh = propOnRefresh ?? assistantState?.refresh;
  const narrationError = assistantState?.narrationError ?? null;
  const canRotate = assistantState?.canRotate ?? true;

  if (!presentation) {
    return null;
  }

  const handlePressCta = () => {
    const action = presentation.cta.action;
    if (onAction) {
      onAction(action);
    }
    switch (action) {
      case 'NAVIGATE_PROFILE':
        onCompleteProfile?.();
        break;
      case 'NAVIGATE_CLASSIFY':
        onClassifyTransactions?.();
        break;
      case 'NAVIGATE_GOALS':
        onManageGoals?.();
        break;
      case 'VIEW_STS_BREAKDOWN':
        onWhySafeToSpend?.();
        break;
      case 'VIEW_TRANSACTIONS':
        onViewTransactions?.();
        break;
    }
  };

  const getHeaderIconName = (): 'sparkles-outline' | 'alert-circle-outline' | 'information-circle-outline' => {
    if (presentation.priorityFamily === 'data_readiness') {
      return 'alert-circle-outline';
    }
    if (isFallback) {
      return 'information-circle-outline';
    }
    return 'sparkles-outline';
  };

  const isWarning =
    presentation.statusBadge === 'Perlu Tindakan' ||
    presentation.statusBadge === 'Peringatan' ||
    presentation.statusBadge === 'Perhatian';
  const isSuccess = presentation.statusBadge === 'Sukses';

  const badgeBg = isWarning
    ? colors.isDark ? '#3D2D0A' : '#FEF3C7'
    : isSuccess
    ? colors.isDark ? '#0D3823' : '#F0FAF4'
    : colors.isDark ? '#1C4032' : colors.mintBg;

  const badgeText = isWarning
    ? colors.isDark ? '#FDE68A' : '#D97706'
    : isSuccess
    ? colors.isDark ? '#52B788' : '#1A7A45'
    : colors.isDark ? colors.secondary : colors.primary;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.badgeGroup}>
          <View
            style={[
              styles.iconContainer,
              {
                backgroundColor: colors.isDark ? '#1C4032' : colors.mintBg,
                borderColor: colors.isDark ? colors.secondary : colors.mintBorder,
              },
            ]}
          >
            <Ionicons
              name={getHeaderIconName()}
              size={16}
              color={colors.isDark ? colors.secondary : colors.primary}
            />
          </View>
          <Text
            style={[
              styles.title,
              { color: colors.isDark ? colors.secondary : colors.primary },
            ]}
          >
            Finora Assistant
          </Text>
        </View>

        <View style={styles.headerRight}>
          <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
            <Text style={[styles.statusBadgeText, { color: badgeText }]}>
              {presentation.statusBadge}
            </Text>
          </View>

          {onRefresh && (
            <TouchableOpacity
              onPress={onRefresh}
              disabled={isLoading}
              style={styles.refreshBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons
                name="refresh-outline"
                size={18}
                color={colors.textSecondary}
                // Nothing to rotate to: still tappable (it re-requests the
                // narrative), just visually quieter so it is not a false promise.
                style={canRotate ? undefined : styles.refreshIdle}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Headline */}
      <Text style={[styles.headline, { color: colors.textPrimary }]}>
        {presentation.headline}
      </Text>

      {/* Narrative Body — the deterministic sentence is always available, so
          show it immediately and only hint that AI wording is still landing.
          A spinner that hides readable text is invented waiting, not progress. */}
      <Text style={[styles.explanation, { color: colors.textSecondary }]}>
        {explanation}
      </Text>
      {narrationError && (
        <Text style={[styles.narrationError, { color: colors.textMuted }]}>
          {narrationError === 'rate_limited'
            ? 'Narasi AI lagi penuh kuota, ini versi ringkasnya.'
            : 'Narasi AI lagi nggak bisa dihubungi, ini versi ringkasnya.'}
        </Text>
      )}
      {isLoading && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator
            size="small"
            color={colors.isDark ? colors.secondary : colors.primary}
          />
          <Text style={[styles.loadingText, { color: colors.textMuted }]}>
            Menyusun saran yang lebih personal...
          </Text>
        </View>
      )}

      {/* Key Metric Highlight */}
      {presentation.metricValue && (
        <View
          style={[
            styles.metricBox,
            {
              backgroundColor: colors.isDark ? '#1A2E26' : '#F4F6F4',
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.metricLabel, { color: colors.textMuted }]}>
            {presentation.metricLabel}
          </Text>
          <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
            {presentation.metricValue}
          </Text>
        </View>
      )}

      {/* Evidence Chips */}
      {presentation.allowedEvidence.length > 0 && (
        <View style={styles.chipsRow}>
          {presentation.allowedEvidence.map((item) => (
            <View
              key={item.id}
              style={[
                styles.chip,
                {
                  backgroundColor: colors.isDark ? '#1C2924' : '#F4F6F4',
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.textSecondary }]}>
                {item.label}: {item.formattedValue}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Caveat */}
      {presentation.caveats.length > 0 && (
        <Text style={[styles.caveatText, { color: colors.textMuted }]}>
          {presentation.caveats[0]}
        </Text>
      )}

      {/* Deterministic CTA Button */}
      <TouchableOpacity
        style={[
          styles.ctaButton,
          {
            backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary,
          },
        ]}
        onPress={handlePressCta}
        activeOpacity={0.85}
      >
        <Text style={styles.ctaButtonText}>{presentation.cta.label}</Text>
        <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconContainer: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: FONT.bold,
    fontSize: 14,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  statusBadgeText: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
  },
  refreshIdle: {
    opacity: 0.5,
  },
  narrationError: {
    fontFamily: FONT.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  refreshBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontFamily: FONT.semiBold,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  loadingText: {
    fontFamily: FONT.regular,
    fontSize: 12,
  },
  explanation: {
    fontFamily: FONT.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  metricBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  metricLabel: {
    fontFamily: FONT.medium,
    fontSize: 12,
  },
  metricValue: {
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
  caveatText: {
    fontFamily: FONT.regular,
    fontSize: 11,
    fontStyle: 'italic',
    lineHeight: 15,
  },
  ctaButton: {
    height: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  ctaButtonText: {
    fontFamily: FONT.bold,
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
