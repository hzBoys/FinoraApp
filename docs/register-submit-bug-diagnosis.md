# Factual Diagnosis & Reproduction Report: Register Submit Bug

**Date:** 2026-11-06  
**Role:** QA / Tester  
**Target Environment:** Isolated Finora-Dev (`xlzwbptcxwneaecwqfzh`)  
**Branch:** `feature/financial-intelligence-p1`  
**Report Reference:** `docs/register-submit-bug-diagnosis.md`

---

## 1. Executive Summary

When a user taps "Daftar Sekarang" in `RegisterScreen.tsx` on iOS/Expo, visually nothing happens (no spinner, no error feedback, no navigation) due to four compounding root causes across UI event handling, state management, layout rendering, and backend rate-limiting:

1. **Tap Swallowed by `ScrollView` (`keyboardShouldPersistTaps` missing):** On iOS, when any text field is focused and the virtual keyboard is active, tapping the submit button does NOT fire `onPress`. The first tap is consumed by React Native's `ScrollView` to dismiss the software keyboard.
2. **Complete Absence of Loading State & Activity Indicator:** `RegisterScreen.tsx` has no `isLoading` state, no `ActivityIndicator`, and no `disabled` prop on `registerBtn`. During network latency (1–3 seconds), the button remains static.
3. **HTTP 429 Rate Limit from Supabase Auth (`email rate limit exceeded`):** Finora-Dev (`xlzwbptcxwneaecwqfzh`) has hit Supabase's free-tier rate limit (3–4 emails/hr) because email confirmation is required and attempts to send confirmation emails. Subsequent signup requests return HTTP 429.
4. **Error Message Rendered Below the Fold / Clipped on iOS:** Errors are rendered as raw inline text (`<Text style={styles.errorText}>`) directly below the 5th input. Under iOS `KeyboardAvoidingView` + `ScrollView` with `justifyContent: 'center'`, this element sits offscreen or behind the keyboard fold. There is no auto-scroll, alert, or toast for errors.
5. **Silent Session Desync in `AuthContext.register`:** When signups do succeed with email confirmation enabled (`data.session === null`), `AuthContext` calls `signInWithPassword`, silently ignores its failure (`400: Email not confirmed`), sets `isLoggedIn(true)` with no valid session, causing immediate desync or rejection on reload.

---

## 2. Chain Audit

### A. `src/views/screens/RegisterScreen.tsx`

| Component / Mechanism | Implementation Status | Defect & Impact |
|---|---|---|
| `TouchableOpacity` (`registerBtn`) | `onPress={handleRegister}`, `activeOpacity={0.85}` | **Missing `disabled` prop:** User can tap repeatedly while an async request is in flight. |
| Loading Indicator | **NONE** | No `isLoading` state, no `ActivityIndicator`. No visual cue that the network call has started. |
| `ScrollView` | `<ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>` | **Missing `keyboardShouldPersistTaps="handled"`:** Default is `"never"`. On iOS, when keyboard is open, the first tap on the submit button only dismisses the keyboard; `handleRegister` is **not executed**. |
| Keyboard Handling | `KeyboardAvoidingView behavior="padding"` + `justifyContent: 'center'` | `Keyboard.dismiss()` is not invoked in `handleRegister`. Layout conflicts push the error text and submit button below the visible screen viewport on standard iOS displays. |
| Client-Side Validation | Validates `nama`, `username`, `email`, `password.length >= 6`, and `password === confirmPassword` | Functions correctly for synchronous checks, but sets inline `error` which is hidden beneath the keyboard fold and wiped on the next keystroke (`onChangeText`). |
| Error Display | `{error ? <Text style={styles.errorText}>{error}</Text> : null}` | Rendered as plain text without Alert/Toast/Banner or haptic feedback. Invisible if user does not manually scroll down. |

### B. `src/context/AuthContext.tsx` (`register` method)

| Flow Step | Code Location | Observed Behavior |
|---|---|---|
| `supabase.auth.signUp` | Lines 224–233 | Submits `{ email, password, options: { data: { nama, username } } }`. |
| Error Handling | Lines 235–244 | Only inspects `error.message.includes('already registered')`. All other errors (including HTTP 429 `email rate limit exceeded`, HTTP 422 validation, etc.) are passed as raw English strings (`{ success: false, message: error.message }`). |
| Unhandled Session Fallback | Lines 247–252 | `if (!data.session) { await supabase.auth.signInWithPassword(...); }` — **The return value of `signInWithPassword` is completely unchecked!** When unconfirmed, `signInWithPassword` fails with `400: Email not confirmed`, but execution continues. |
| Pseudo-Login State | Lines 254–269 | Sets `currentUser` and `setIsLoggedIn(true)` even when `supabase.auth.getSession()` is `null`. The user appears logged in momentarily until the auth listener or next API call fails. |

---

## 3. Programmatic Reproduction Against Isolated Finora-Dev (`xlzwbptcxwneaecwqfzh`)

Target URL: `https://xlzwbptcxwneaecwqfzh.supabase.co` (verified via `.env.local`).

### Test 1: Fresh Registration with Unique Email
- **Input:** `brand-new-[timestamp]@finora.app`, password `password123`
- **Observed Response:**
  ```json
  {
    "status": 429,
    "message": "email rate limit exceeded",
    "hasUser": false,
    "hasSession": false
  }
  ```
- **AuthContext Output:** `{ success: false, message: "email rate limit exceeded" }`
- **UI Behavior:** Sets `error = "email rate limit exceeded"`. No loading spinner shown; error text placed below the fold.

### Test 2: Unconfirmed User Fallback Simulation
- **Input:** User created when email confirmation is active in Supabase Auth.
- **Observed Response on `signUp`:**
  - `res.error: null`
  - `res.data.user: { id: "08857fbb-...", confirmed_at: undefined, confirmation_sent_at: "2026-11-05T20:33:45Z" }`
  - `res.data.session: null`
- **Observed Response on `signInWithPassword`:**
  ```json
  {
    "status": 400,
    "message": "Email not confirmed"
  }
  ```
- **AuthContext Behavior:** Ignores the error, sets `isLoggedIn(true)`, returns `{ success: true }`, leaving the mobile client without an active session token.

### Test 3: Password Validation Error
- **Input:** `password` length < 6 sent directly to Supabase Auth.
- **Observed Response:**
  ```json
  {
    "status": 422,
    "message": "Password should be at least 6 characters."
  }
  ```
- **RegisterScreen Behavior:** Intercepted by local validation (`Password minimal 6 karakter.`), but the error message is placed below the keyboard.

---

## 4. Concrete Answers to Diagnostic Questions

### 1. Is submit handler called?
- **When keyboard is active (most common user state after typing):** **NO.** On iOS, the first tap on "Daftar Sekarang" is intercepted by `ScrollView` to dismiss the keyboard because `keyboardShouldPersistTaps="handled"` is missing.
- **When keyboard is dismissed:** **YES.** `handleRegister` executes and awaits `register()`.

### 2. Is loading state missing/present?
- **MISSING.** There is zero loading state in `RegisterScreen.tsx`:
  - No `isLoading` boolean.
  - No `ActivityIndicator`.
  - No `disabled` prop on the `TouchableOpacity`.
  - While waiting for the Supabase network response, the button does not change color, display a spinner, or alter text.

### 3. Is error swallowed or silent?
- **Partially swallowed and functionally silent:**
  - In `AuthContext.tsx`, when `data.session` is `null`, `signInWithPassword` failure is completely swallowed without error reporting.
  - In `RegisterScreen.tsx`, error messages are set into React state, but rendered in an un-scrolled area beneath the keyboard. To the user, no feedback is visible.
  - Any subsequent touch on an input field invokes `setError('')`, immediately erasing the error.

### 4. Does HTTP 429 or other error reach the UI?
- **YES, but ineffectively:** HTTP 429 reaches `RegisterScreen` as `res.message = "email rate limit exceeded"`. It is rendered as red 12px text above the submit button, but because of layout clipping and lack of `Alert` or toast, the user does not notice it on iOS devices.

---

## 5. Remediation Plan Recommendations

1. **Fix Touch Dropping:**
   Add `keyboardShouldPersistTaps="handled"` to `<ScrollView>` in `RegisterScreen.tsx` (and `LoginScreen.tsx`).
2. **Add Loading State & Activity Indicator:**
   Add `const [loading, setLoading] = useState(false)`. Disable button (`disabled={loading}`) and render `<ActivityIndicator size="small" color="#FFFFFF" />` inside `registerBtn` when `loading` is true.
3. **Dismiss Keyboard on Submit:**
   Call `Keyboard.dismiss()` at the start of `handleRegister`.
4. **Visible Error Feedback:**
   Display user-facing errors via `Alert.alert('Pendaftaran Belum Berhasil', friendlyMessage)` or scroll automatically into view.
5. **Human-Friendly Error Mapping in `AuthContext`:**
   Map HTTP 429 (`email rate limit exceeded`) to `"Batas pengiriman email pendaftaran terlampaui. Mohon tunggu beberapa saat atau hubungi administrator."`
6. **Apply Auto-Confirm Migration in Supabase Dev (`docs/auto-confirm-users.sql`):**
   Ensure `auth.auto_confirm_user()` trigger is active on Finora-Dev, and turn off "Confirm email" in Supabase Auth settings to bypass the 3 email/hr SMTP rate limit.
