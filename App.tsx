import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';

import { TabKey, Tx, NotificationPreferences } from './src/models/types';
import { ThemeProvider, useThemeContext } from './src/context/ThemeContext';
import { AuthProvider, useAuthContext } from './src/context/AuthContext';
import { useTransactions } from './src/controllers/useTransactions';
import { usePortfolio } from './src/controllers/usePortfolio';
import { useBudget } from './src/controllers/useBudget';
import { useMagicReceipt } from './src/controllers/useMagicReceipt';
import { useAutoPortfolioScan } from './src/controllers/useAutoPortfolioScan';
import { useFinancialProfile } from './src/controllers/useFinancialProfile';
import { useFinancialIntelligence } from './src/controllers/useFinancialIntelligence';
import { useFinancialGoals } from './src/controllers/useFinancialGoals';
import { useFinancialInsights } from './src/controllers/useFinancialInsights';
import { useFinancialAssistant } from './src/controllers/useFinancialAssistant';
import { AssistantCtaAction } from './src/models/financialAssistant';
import { brandAccountCount, selectTransactionAccount, transactionAccounts } from './src/models/accountSelection';
import { resolveImagePayload, storageService } from './src/services/db/storageService';
import {
  notificationService,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from './src/services/db/notificationService';

import { AppHeader } from './src/views/components/navigation/AppHeader';
import { BottomTabBar, TABS } from './src/views/components/navigation/BottomTabBar';
import { AddTransactionModal } from './src/views/components/transactions/AddTransactionModal';
import { MagicReceiptModal } from './src/views/components/modals/MagicReceiptModal';
import { AutoPortfolioModal } from './src/views/components/modals/AutoPortfolioModal';
import { EditProfileModal } from './src/views/components/modals/EditProfileModal';
import { ThemeModal } from './src/views/components/modals/ThemeModal';
import { ForgotPasswordModal } from './src/views/components/modals/ForgotPasswordModal';
import { SetBudgetModal } from './src/views/components/modals/SetBudgetModal';
import { NotificationSettingsModal } from './src/views/components/modals/NotificationSettingsModal';
import { FinancialProfileModal } from './src/views/components/modals/FinancialProfileModal';
import { FinancialOverviewModal } from './src/views/components/modals/FinancialOverviewModal';
import { ClassifyTransactionModal } from './src/views/components/modals/ClassifyTransactionModal';
import { GoalsManagerModal } from './src/views/components/modals/GoalsManagerModal';
import {
  FinoraFeedbackProvider,
  FinoraToastHost,
  showFinoraDialog,
  showFinoraToast,
} from './src/views/components/feedback/FinoraFeedback';

import { LoginScreen } from './src/views/screens/LoginScreen';
import { RegisterScreen } from './src/views/screens/RegisterScreen';
import { HomeScreen } from './src/views/screens/HomeScreen';
import { TransactionsScreen } from './src/views/screens/TransactionsScreen';
import { BudgetScreen } from './src/views/screens/BudgetScreen';
import { ProfileScreen } from './src/views/screens/ProfileScreen';

// Hold the native splash until fonts are ready AND the auth session is restored.
// `hideAsync()` fires from AuthGate, which sits *inside* AuthProvider so it can
// read `isLoadingAuth`. SplashScreen chokes on web without the native module.
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
  SplashScreen.setOptions({ duration: 200, fade: true });
}

function MainApp() {
  const { colors, isDark, themeMode, setThemeMode } = useThemeContext();
  const { isLoggedIn, currentUser, updateCurrentUser, isLoadingAuth } = useAuthContext();
  const insets = useSafeAreaInsets();

  // Screen & Auth Navigation States (default to 'login')
  const [authScreen, setAuthScreen] = useState<'login' | 'register'>('login');
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);

  // Tab & Modal States
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [isSetBudgetOpen, setIsSetBudgetOpen] = useState(false);
  const [isNotifModalOpen, setIsNotifModalOpen] = useState(false);
  const [isFinancialProfileOpen, setIsFinancialProfileOpen] = useState(false);
  const [isOverviewModalOpen, setIsOverviewModalOpen] = useState(false);
  const [isGoalsModalOpen, setIsGoalsModalOpen] = useState(false);
  const [isGoalsAddMode, setIsGoalsAddMode] = useState(false);
  const [classifyingTx, setClassifyingTx] = useState<Tx | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );

  // Horizontal Swiping Pager Mechanics
  const { width: screenWidth } = useWindowDimensions();
  const horizontalScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setActiveTab('home');
    }, 0);
    return () => clearTimeout(timer);
  }, [isLoggedIn, currentUser.id]);

  const handleSelectTab = useCallback((tabKey: TabKey) => {
    const index = TABS.findIndex((t) => t.key === tabKey);
    if (index !== -1) {
      setActiveTab(tabKey);
      horizontalScrollRef.current?.scrollTo({
        x: index * screenWidth,
        animated: true,
      });
    }
  }, [screenWidth]);

  const handleMomentumScrollEnd = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const contentOffsetX = e.nativeEvent.contentOffset.x;
    const pageIndex = Math.round(contentOffsetX / screenWidth);
    const targetTab = TABS[pageIndex]?.key;
    if (targetTab) {
      setActiveTab(targetTab);
    }
  }, [screenWidth]);

  // Sync notification preferences off the critical path: channels + prefs never
  // block the first screen, and an Expo Go failure must not reject anything.
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        await notificationService.initNotificationChannels();
        const p = await notificationService.loadPreferences(currentUser.id);
        if (isMounted) setNotifPrefs(p);
      } catch (err) {
        console.warn('Notification setup skipped:', err);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [currentUser.id]);

  const handleSaveNotifPrefs = async (newPrefs: NotificationPreferences) => {
    setNotifPrefs(newPrefs);
    await notificationService.savePreferences(currentUser.id, newPrefs);
  };

  // Controllers
  const {
    accounts,
    isHydrating: isPortfolioHydrating,
    isArchived: isAccountArchived,
    isArchiveReady,
    renameAccount,
    archiveAccount,
    restoreAccount,
    totalBalance,
    pillars,
    updateBalance,
    syncAccountBalanceLocal,
    deductAccountBalance,
  } = usePortfolio(currentUser.id);

  const {
    transactions,
    filtered,
    query,
    setQuery,
    activeCat,
    setActiveCat,
    totalIn,
    totalConsumptionOut,
    recentTransactions,
    addTransaction,
    removeTransaction,
    updateTransactionRole,
  } = useTransactions(currentUser.id, accounts);

  // Real accounts only: pillar-named seed rows are not connections.
  const connectedAccountCount = useMemo(
    () => brandAccountCount(accounts, isAccountArchived),
    [accounts, isAccountArchived]
  );
  const selectableAccounts = useMemo(
    () => isArchiveReady ? transactionAccounts(accounts, currentUser.id, isAccountArchived) : [],
    [accounts, currentUser.id, isAccountArchived, isArchiveReady]
  );
  const handleTransactionAdded = useCallback(async (newTx: Tx) => {
    const target = selectTransactionAccount(selectableAccounts, newTx.account_id);
    if (!target) {
      showFinoraToast({ message: 'Pilih akun aktif sebelum menyimpan transaksi.', variant: 'error' });
      return null;
    }
    const isRemoteUser = typeof currentUser.id === 'string' && currentUser.id.includes('-');
    const res = await addTransaction(newTx);
    if (isRemoteUser && !res.transactionId) {
      showFinoraToast({ message: 'Penyimpanan belum terkonfirmasi. Periksa riwayat transaksi dan akun sebelum mencoba lagi.', variant: 'error' });
      return null;
    }
    if (!isRemoteUser) {
      deductAccountBalance(target.account_id, newTx.amount, newTx.income, true);
    } else if (res.accountId === target.account_id && res.newBalance !== null) {
      syncAccountBalanceLocal(target.account_id, res.newBalance);
    }
    return { transactionId: res.transactionId };
  }, [selectableAccounts, addTransaction, currentUser.id, deductAccountBalance, syncAccountBalanceLocal]);

  const handleTransactionDeleted = useCallback(async (tx: Tx) => {
    const isRemoteUser = typeof currentUser.id === 'string' && currentUser.id.includes('-');
    if (tx.account_id !== undefined) {
      deductAccountBalance(tx.account_id, tx.amount, !tx.income, isRemoteUser);
    }
    const res = await removeTransaction(tx.id);
    if (!res.deleted) {
      // useTransactions already restored the row; tell the user why it is back.
      showFinoraToast({
        title: 'Gagal Menghapus',
        message: 'Transaksi tidak terhapus di server. Periksa koneksi lalu coba lagi.',
        variant: 'error',
      });
      return;
    }
    if (isRemoteUser && res.accountId && res.newBalance !== null) {
      syncAccountBalanceLocal(res.accountId, res.newBalance);
    }
  }, [currentUser.id, deductAccountBalance, removeTransaction, syncAccountBalanceLocal]);

  const magicReceipt = useMagicReceipt(handleTransactionAdded, currentUser.id);
  const autoPortfolio = useAutoPortfolioScan(updateBalance, currentUser.id);
  const financialProfile = useFinancialProfile(currentUser.id);
  const financialGoals = useFinancialGoals(
    currentUser.id,
    transactions,
    financialProfile.profile
  );

  const {
    budget,
    categorySpendings,
    categoryLimits,
    budgetedUsed,
    unbudgetedUsed,
    totalUsed,
    totalPct,
    totalRemaining,
    overbudgetAmount,
    unallocated,
    nearLimitCategories,
    setBudgetLimit,
  } = useBudget(transactions, currentUser.id);

  const financialIntelligence = useFinancialIntelligence({
    userId: currentUser.id,
    profile: financialProfile.profile,
    transactions,
    accounts,
    budget,
    goals: financialGoals.goals,
    isLoadingProfile: financialProfile.isLoading,
  });
  // Numbers only: an inline object literal here got a new identity every render,
  // which invalidated `facts` -> `context` -> the AI effect and fired a request
  // per render, burning the Gemini quota.
  const insightBudget = useMemo(
    () => ({ totalBudget: budget.total_anggaran, totalUsed }),
    [budget.total_anggaran, totalUsed]
  );
  const financialInsights = useFinancialInsights({
    roleBreakdown: financialIntelligence.roleBreakdown,
    safeToSpend: financialIntelligence.safeToSpend,
    financialPosition: financialIntelligence.financialPosition,
    unclassifiedCount: financialIntelligence.unclassifiedCount,
    metrics: financialIntelligence.metrics,
    budget: insightBudget,
    goals: financialGoals.goalsWithProjections,
  });
  const assistantState = useFinancialAssistant({
    // Full suppressed list (already priority-ordered). Rotation across those
    // candidates lives in the controller; the engine's ordering is untouched.
    insights: financialInsights.candidates,
    facts: financialInsights.facts,
    userName: currentUser.nama,
  });

  const handleAssistantCta = useCallback(
    (action: AssistantCtaAction) => {
      switch (action) {
        case 'NAVIGATE_PROFILE':
          setIsFinancialProfileOpen(true);
          break;
        case 'NAVIGATE_CLASSIFY':
          setActiveCat('Perlu Klasifikasi');
          handleSelectTab('transactions');
          break;
        case 'VIEW_STS_BREAKDOWN':
          setIsOverviewModalOpen(true);
          break;
        case 'VIEW_TRANSACTIONS':
          handleSelectTab('transactions');
          break;
        case 'NAVIGATE_GOALS':
          setIsGoalsAddMode(false);
          setIsGoalsModalOpen(true);
          break;
        case 'NAVIGATE_BUDGET':
          setIsSetBudgetOpen(true);
          break;
      }
    },
    [handleSelectTab, setActiveCat]
  );

  const { setIsOpen: setReceiptOpen } = magicReceipt;
  const { openModal: openPortfolio } = autoPortfolio;
  const openScanReceipt = useCallback(() => setReceiptOpen(true), [setReceiptOpen]);
  const openScanPortfolio = useCallback(() => openPortfolio('scan'), [openPortfolio]);
  const openAddAccount = useCallback(() => openPortfolio('manage'), [openPortfolio]);
  const openAddTransaction = useCallback(() => setIsAddModalOpen(true), []);
  const openBudget = useCallback(() => setIsSetBudgetOpen(true), []);
  const openEditProfile = useCallback(() => setIsEditProfileOpen(true), []);
  const openTheme = useCallback(() => setIsThemeModalOpen(true), []);
  const openNotifications = useCallback(() => setIsNotifModalOpen(true), []);
  const openFinancialProfile = useCallback(() => setIsFinancialProfileOpen(true), []);
  const openOverview = useCallback(() => setIsOverviewModalOpen(true), []);
  const openForgotPassword = useCallback(() => setIsForgotPasswordOpen(true), []);
  const openRegister = useCallback(() => setAuthScreen('register'), []);
  const openLogin = useCallback(() => setAuthScreen('login'), []);
  const openManageGoals = useCallback(() => {
    setIsGoalsAddMode(false);
    setIsGoalsModalOpen(true);
  }, []);
  const openAddGoal = useCallback(() => {
    setIsGoalsAddMode(true);
    setIsGoalsModalOpen(true);
  }, []);
  const openUnclassified = useCallback(() => {
    setActiveCat('Perlu Klasifikasi');
    handleSelectTab('transactions');
  }, [handleSelectTab, setActiveCat]);
  const updateProfileBalance = useCallback((namaAkun: string, saldo: number) => {
    const acc = accounts.find((a) => a.nama_akun === namaAkun);
    if (acc) return updateBalance(acc.nama_akun, acc.tipe, saldo);
  }, [accounts, updateBalance]);

  // Avatar Picker
  const pickAvatar = useCallback(async () => {
    let ImagePicker: any = null;
    try {
      ImagePicker = require('expo-image-picker');
    } catch {
      ImagePicker = null;
    }

    if (ImagePicker && ImagePicker.launchImageLibraryAsync) {
      try {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showFinoraToast({
            title: 'Izin Galeri',
            message: 'Finora memerlukan akses galeri foto untuk mengubah profil.',
            variant: 'error',
          });
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.7,
          base64: true,
        });
        if (!result.canceled && result.assets && result.assets.length > 0) {
          const asset = result.assets[0];
          await updateCurrentUser({ avatarUri: asset.uri });

          if (typeof currentUser.id === 'string' && currentUser.id.includes('-')) {
            const imgPayload = await resolveImagePayload(asset.uri, asset.base64, asset.mimeType);
            if (imgPayload) {
              const cloudUrl = await storageService.uploadAvatarImage(
                currentUser.id,
                imgPayload.base64,
                imgPayload.mimeType
              );
              if (cloudUrl) {
                await updateCurrentUser({ avatarUri: cloudUrl });
              }
            }
          }
        }
      } catch {
        showFinoraToast({ title: 'Gagal', message: 'Terjadi kendala saat memilih foto.', variant: 'error' });
      }
    } else {
      showFinoraDialog({
        title: 'Foto Profil',
        message: 'Pilih opsi foto profil demo atau hapus foto.',
        actions: [
          ...(currentUser.avatarUri
            ? [
                {
                  label: 'Hapus Foto (Gunakan Inisial)',
                  style: 'destructive' as const,
                  onPress: () => updateCurrentUser({ avatarUri: null }),
                },
              ]
            : []),
          {
            label: 'Avatar Ilustrasi 1',
            onPress: () =>
              updateCurrentUser({
                avatarUri:
                  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=300&auto=format&fit=crop&q=80',
              }),
          },
          {
            label: 'Avatar Ilustrasi 2',
            onPress: () =>
              updateCurrentUser({
                avatarUri:
                  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=300&auto=format&fit=crop&q=80',
              }),
          },
        ],
      });
    }
  }, [currentUser.id, currentUser.avatarUri, updateCurrentUser]);

  // If checking authentication session
  if (isLoadingAuth) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // If Not Logged In, Render Authentication Flow
  if (!isLoggedIn) {
    return (
      <View style={[styles.container, { backgroundColor: colors.surface }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {authScreen === 'login' ? (
          <LoginScreen
            onGoToRegister={openRegister}
            onOpenForgotPassword={openForgotPassword}
          />
        ) : (
          <RegisterScreen onGoToLogin={openLogin} />
        )}

        <ForgotPasswordModal
          visible={isForgotPasswordOpen}
          onClose={() => setIsForgotPasswordOpen(false)}
          bottomSafeInset={insets.bottom}
        />
        <FinoraToastHost />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Header */}
      <AppHeader
        userName={currentUser.nama}
        onPressProfile={() => handleSelectTab('profile')}
      />

      {/* Horizontal Paging Screen Container for Seamless Sliding */}
      <ScrollView
        ref={horizontalScrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        onMomentumScrollEnd={handleMomentumScrollEnd}
        style={styles.pager}
      >
        <View style={{ width: screenWidth, flex: 1 }}>
          <HomeScreen
            totalBalance={totalBalance}
            isBalanceLoading={isPortfolioHydrating}
            pillars={pillars}
            accountCount={connectedAccountCount}
            totalIn={totalIn}
            totalOut={totalConsumptionOut}
            totalBudget={budget.total_anggaran}
            totalUsed={totalUsed}
            totalPct={totalPct}
            totalRemaining={totalRemaining}
            categorySpendings={categorySpendings}
            unbudgetedUsed={unbudgetedUsed}
            overbudgetAmount={overbudgetAmount}
            assistantState={assistantState}
            onPressAssistantCta={handleAssistantCta}
            recentTransactions={recentTransactions}
            safeToSpend={financialIntelligence.safeToSpend}
            financialPosition={financialIntelligence.financialPosition}
            unclassifiedCount={financialIntelligence.unclassifiedCount}
            goals={financialGoals.goalsWithProjections}
            goalsSummary={financialGoals.goalsSummary}
            hasConstraintCollision={financialIntelligence.hasConstraintCollision}
            collisionShortfall={financialIntelligence.collisionShortfall}
            onPressManageGoals={openManageGoals}
            onPressAddGoal={openAddGoal}
            onPressGoalItem={openManageGoals}
            onPressWhySafeToSpend={openOverview}
            onPressCompleteFinancialProfile={openFinancialProfile}
            onPressClassifyTransactions={openUnclassified}
            onClassifyTransaction={setClassifyingTx}
            onOpenAddModal={openAddTransaction}
            onScanReceipt={openScanReceipt}
            onOpenAutoPortfolio={openScanPortfolio}
            onDeleteTransaction={handleTransactionDeleted}
            bottomSafeInset={insets.bottom}
          />
        </View>

        <View style={{ width: screenWidth, flex: 1 }}>
          <TransactionsScreen
            transactions={filtered}
            query={query}
            onChangeQuery={setQuery}
            activeCat={activeCat}
            onSelectCat={setActiveCat}
            onDeleteTransaction={handleTransactionDeleted}
            onClassifyTransaction={setClassifyingTx}
            onUpdateTransactionRole={updateTransactionRole}
            goals={financialGoals.goals}
            bottomSafeInset={insets.bottom}
          />
        </View>

        <View style={{ width: screenWidth, flex: 1 }}>
          <BudgetScreen
            periode={budget.periode}
            totalBudget={budget.total_anggaran}
            totalUsed={totalUsed}
            totalPct={totalPct}
            totalRemaining={totalRemaining}
            unallocated={unallocated}
            categorySpendings={categorySpendings}
            nearLimitCategories={nearLimitCategories}
            unbudgetedUsed={unbudgetedUsed}
            overbudgetAmount={overbudgetAmount}
            onOpenSetBudget={openBudget}
            bottomSafeInset={insets.bottom}
          />
        </View>

        <View style={{ width: screenWidth, flex: 1 }}>
          <ProfileScreen
            user={currentUser}
            themeMode={themeMode}
            onPickImage={pickAvatar}
            onOpenEditProfile={openEditProfile}
            onOpenThemeModal={openTheme}
            onOpenNotificationSettings={openNotifications}
            onOpenFinancialProfile={openFinancialProfile}
            notificationSubtitle={
              notifPrefs.dailyReminder
                ? `Aktif (${notifPrefs.reminderTime} WIB)`
                : 'Nonaktif'
            }
            financialProfileSubtitle={
              financialProfile.isLoading
                ? 'Memuat profil...'
                : financialProfile.profile
                ? `Langkah ${financialProfile.profile.profile_step_completed} dari 3 selesai`
                : 'Lengkapi data finansialmu'
            }
            totalBalance={totalBalance}
            accounts={accounts}
            isAccountArchived={isAccountArchived}
            onAddAccount={openAddAccount}
            onUpdateAccountBalance={updateProfileBalance}
            onRenameAccount={renameAccount}
            onArchiveAccount={archiveAccount}
            onRestoreAccount={restoreAccount}
            bottomSafeInset={insets.bottom}
          />
        </View>
      </ScrollView>

      {/* 1. Modal Catat Transaksi Manual (Dengan Kalender) */}
      <AddTransactionModal
        visible={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSave={handleTransactionAdded}
        accounts={selectableAccounts}
        onAddAccount={() => { setIsAddModalOpen(false); openAddAccount(); }}
        accountsLoading={isPortfolioHydrating || !isArchiveReady}
        goals={financialGoals.goals}
        bottomSafeInset={insets.bottom}
      />

      {/* 2. Modal Pindai Struk (Kamera & Galeri Murni) */}
      <MagicReceiptModal
        visible={magicReceipt.isOpen && !autoPortfolio.isOpen}
        step={magicReceipt.step}
        imageUri={magicReceipt.receiptImageUri}
        extractedData={magicReceipt.extractedData}
        phase={magicReceipt.ocrPhase}
        onClose={magicReceipt.reset}
        onLaunchCamera={magicReceipt.handleLaunchCamera}
        onPickGallery={magicReceipt.handlePickGallery}
        onConfirm={magicReceipt.confirmAndSaveTransaction}
        accounts={selectableAccounts}
        onAddAccount={openAddAccount}
        accountsLoading={isPortfolioHydrating || !isArchiveReady}
        bottomSafeInset={insets.bottom}
      />

      {/* 2B. Modal Auto-Portfolio (Scan Screenshot Saldo AI & Kelola Multi-Akun) */}
      <AutoPortfolioModal
        visible={autoPortfolio.isOpen}
        mode={autoPortfolio.mode}
        onChangeMode={autoPortfolio.setMode}
        step={autoPortfolio.step}
        imageUri={autoPortfolio.balanceImageUri}
        extractedData={autoPortfolio.extractedBalance}
        phase={autoPortfolio.ocrPhase}
        accounts={accounts}
        accountCount={connectedAccountCount}
        userId={currentUser.id}
        onClose={autoPortfolio.reset}
        onLaunchCamera={autoPortfolio.handleLaunchCamera}
        onPickGallery={autoPortfolio.handlePickGallery}
        onConfirmBalance={autoPortfolio.confirmAndSaveBalance}
        bottomSafeInset={insets.bottom}
      />

      {/* 3. Modal Edit Profil / Pengaturan Akun */}
      <EditProfileModal
        visible={isEditProfileOpen}
        user={currentUser}
        onClose={() => setIsEditProfileOpen(false)}
        onSave={updateCurrentUser}
        onPickAvatar={pickAvatar}
        bottomSafeInset={insets.bottom}
      />

      {/* 4. Modal Pilihan Tema (Light / Dark / System) */}
      <ThemeModal
        visible={isThemeModalOpen}
        currentMode={themeMode}
        onSelectMode={setThemeMode}
        onClose={() => setIsThemeModalOpen(false)}
        bottomSafeInset={insets.bottom}
      />

      {/* 5. Modal Atur Batas Anggaran (Smart Advisor / Manual) */}
      <SetBudgetModal
        visible={isSetBudgetOpen}
        currentTotal={budget.total_anggaran}
        currentLimits={categoryLimits}
        onSave={setBudgetLimit}
        onClose={() => setIsSetBudgetOpen(false)}
        bottomSafeInset={insets.bottom}
      />

      {/* 6. Modal Pengaturan Notifikasi */}
      <NotificationSettingsModal
        visible={isNotifModalOpen}
        preferences={notifPrefs}
        onSave={handleSaveNotifPrefs}
        onClose={() => setIsNotifModalOpen(false)}
        bottomSafeInset={insets.bottom}
      />

      {/* 7. Modal Profil Finansial.
          Deliberately still mounted conditionally: every field here initialises
          from the profile at mount and holds in-progress edits, so keeping it
          mounted would show stale values on reopen. Reopening re-mounts from the
          saved profile, which is the correct state. */}
      {isFinancialProfileOpen && (
        <FinancialProfileModal
          visible
          currentProfile={financialProfile.profile}
          isSaving={financialProfile.isLoading}
          onSaveStep={async (updates) => {
            const saved = await financialProfile.saveProfile(updates);
            if (!saved) throw new Error('Profil tidak tersimpan. Periksa sesi dan koneksi.');
          }}
          onClose={() => setIsFinancialProfileOpen(false)}
          bottomSafeInset={insets.bottom}
        />
      )}

      {/* 8. Modal Rincian Safe-to-Spend / Financial Overview */}
      <FinancialOverviewModal
        visible={isOverviewModalOpen}
        onClose={() => setIsOverviewModalOpen(false)}
        safeToSpend={financialIntelligence.safeToSpend}
        financialPosition={financialIntelligence.financialPosition}
        roleBreakdown={financialIntelligence.roleBreakdown}
        totalBalance={totalBalance}
        bottomSafeInset={insets.bottom}
      />

      {/* 9. Modal Klasifikasi Transaksi */}
      <ClassifyTransactionModal
        visible={!!classifyingTx}
        transaction={classifyingTx}
        goals={financialGoals.goals}
        onClose={() => setClassifyingTx(null)}
        onSelectRole={async (tx, role, goalId) => {
          if (await updateTransactionRole(tx.id, role, goalId)) {
            setClassifyingTx(null);
          } else {
            showFinoraToast({
              title: 'Klasifikasi Gagal Disimpan',
              message: 'Coba lagi beberapa saat lagi.',
              variant: 'error',
            });
          }
        }}
        bottomSafeInset={insets.bottom}
      />

      {/* 10. Modal Kelola Target Finansial (P2) */}
      <GoalsManagerModal
        visible={isGoalsModalOpen}
        goals={financialGoals.goalsWithProjections}
        initialAddMode={isGoalsAddMode}
        key={isGoalsAddMode ? 'create' : 'list'}
        onClose={() => setIsGoalsModalOpen(false)}
        onCreateGoal={financialGoals.createGoal}
        onUpdateGoal={financialGoals.updateGoal}
        onDeleteGoal={financialGoals.deleteGoal}
        onUpdateStatus={financialGoals.updateGoalStatus}
        bottomSafeInset={insets.bottom}
      />

      {/* Bottom Navigation Tab Bar */}
      <BottomTabBar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        bottomSafeInset={insets.bottom}
      />
      <FinoraToastHost aboveTabs />
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });
  const [fontTimedOut, setFontTimedOut] = useState(false);

  // ponytail: hard ceiling on font load. Without it a hung download keeps the
  // splash up forever; 3s is longer than a cold Plus Jakarta Sans fetch.
  useEffect(() => {
    const timer = setTimeout(() => setFontTimedOut(true), 3000);
    return () => clearTimeout(timer);
  }, []);

  const fontsReady = fontsLoaded || Boolean(fontError) || fontTimedOut;

  // ponytail: no ActivityIndicator between splash and Home. The splash stays up
  // (native, already showing the mark on cream) until AuthGate releases it, so
  // there is never a blank frame — the tree below renders behind it.
  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        {/* Inside ThemeProvider (the dialog and toast use theme colors) and
            outside AuthProvider, so a message can render even when the auth
            session itself is what failed. */}
        <FinoraFeedbackProvider>
          <AuthProvider>
            <AuthGate>
              <MainApp />
            </AuthGate>
          </AuthProvider>
        </FinoraFeedbackProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/**
 * Releases the native splash once the auth session has been restored. Sits
 * inside AuthProvider so `isLoadingAuth` is observable; MainApp renders behind
 * the splash the whole time, so the first visible frame is already correct.
 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { isLoadingAuth } = useAuthContext();

  useEffect(() => {
    if (isLoadingAuth) return;
    // One frame so the screen below is mounted before the splash goes away.
    const raf = requestAnimationFrame(() => {
      if (Platform.OS !== 'web') SplashScreen.hideAsync().catch(() => {});
    });
    return () => cancelAnimationFrame(raf);
  }, [isLoadingAuth]);

  return <>{children}</>;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
});
