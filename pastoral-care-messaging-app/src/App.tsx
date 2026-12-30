import React, { useState, useEffect, useMemo } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { auth } from './services/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { firestore } from './services/firestoreService';
import { User, Church, PcoPerson } from './types';
import { Loader2 } from 'lucide-react';

import { LoginView } from './components/LoginView';
import MobileSmsLayout from './components/MobileSmsLayout';
import SettingsPage from './components/SettingsPage';
import { NoChurchAccess } from './components/NoChurchAccess';
import { TodaysCelebrationsModal } from './components/TodaysCelebrationsModal';
import { ForceChangePasswordModal } from './components/ForceChangePasswordModal';
import { usePushNotifications, unregisterPushTokenForUser } from './hooks/usePushNotifications';
import { TeamChatProvider } from './contexts/TeamChatContext';
import { VoiceProvider } from './contexts/VoiceContext';
import { hasMessagingAccess, hasTeamChatAccess } from './services/chatPermissions';
import { AndroidBackButton } from './components/AndroidBackButton';
import { useBackHandler } from './ui/backButton';
import {
  CelebrationNotificationsNative,
  getCelebrationsForDate,
  syncScheduledCelebrationNotifications,
  checkAndFireInAppCelebrationToday,
  showCelebrationInAppBanner,
} from './services/celebrationNotifications';

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [church, setChurch] = useState<Church | null>(null);
  const [people, setPeople] = useState<PcoPerson[]>([]);
  const [showCelebrationsModal, setShowCelebrationsModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Initialize Push Notifications if logged in and on a native device
  usePushNotifications(user);

  // Android back button closes the Today's Celebrations popup
  useBackHandler(showCelebrationsModal, () => { setShowCelebrationsModal(false); return true; });

  const todayCelebrationsCount = useMemo(() => {
    return getCelebrationsForDate(people, new Date()).length;
  }, [people]);

  // Load church people directory (cached + fresh) for daily birthday/anniversary notifications
  useEffect(() => {
    if (!church?.id) {
      setPeople([]);
      return;
    }
    let cancelled = false;
    const cacheKey = `pc_people_cache_${church.id}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      try {
        setPeople(JSON.parse(cached));
      } catch {
        // ignore invalid cache
      }
    }

    firestore.getPeople(church.id).then(fresh => {
      if (cancelled) return;
      setPeople(fresh);
      try {
        const serialized = JSON.stringify(fresh);
        // Bound localStorage cache to ~1.5MB; Firestore persistentLocalCache handles larger datasets in IndexedDB
        if (serialized.length <= 1_500_000) {
          localStorage.setItem(cacheKey, serialized);
        } else {
          localStorage.removeItem(cacheKey);
        }
      } catch {
        // ignore quota errors
      }
    }).catch(err => console.warn('[Celebrations] Could not load people:', err));
    return () => { cancelled = true; };
  }, [church?.id]);

  // Listen for celebration notification taps/events and settings changes
  useEffect(() => {
    const handleOpenModal = () => setShowCelebrationsModal(true);
    window.addEventListener('openCelebrationsModal', handleOpenModal);

    let tapPromise: Promise<{ remove: () => Promise<void> }> | null = null;
    let recvPromise: Promise<{ remove: () => Promise<void> }> | null = null;

    if (Capacitor.isNativePlatform()) {
      tapPromise = CelebrationNotificationsNative.addListener(
        'celebrationNotificationTapped',
        () => setShowCelebrationsModal(true)
      );
      recvPromise = CelebrationNotificationsNative.addListener(
        'celebrationNotificationReceived',
        (data) => {
          showCelebrationInAppBanner(
            data.title || "🎉 Today's Celebrations",
            data.body || 'Tap to view birthdays & anniversaries today!',
            () => setShowCelebrationsModal(true)
          );
        }
      );
    }

    return () => {
      window.removeEventListener('openCelebrationsModal', handleOpenModal);
      if (tapPromise) tapPromise.then(h => h.remove()).catch(() => {});
      if (recvPromise) recvPromise.then(h => h.remove()).catch(() => {});
    };
  }, []);

  // Schedule upcoming notifications & check today's celebration alert
  useEffect(() => {
    if (!user || !church || people.length === 0) return;

    syncScheduledCelebrationNotifications(people);
    checkAndFireInAppCelebrationToday(people, () => setShowCelebrationsModal(true));

    const handleSettingsChanged = () => {
      syncScheduledCelebrationNotifications(people);
      checkAndFireInAppCelebrationToday(people, () => setShowCelebrationsModal(true));
    };
    window.addEventListener('celebrationSettingsChanged', handleSettingsChanged);

    const interval = setInterval(() => {
      checkAndFireInAppCelebrationToday(people, () => setShowCelebrationsModal(true));
    }, 30000);

    return () => {
      window.removeEventListener('celebrationSettingsChanged', handleSettingsChanged);
      clearInterval(interval);
    };
  }, [user, church, people]);

  useEffect(() => {
    import('@capacitor/text-zoom').then(({ TextZoom }) => {
      import('@capacitor/core').then(({ Capacitor }) => {
        document.documentElement.classList.add(`platform-${Capacitor.getPlatform()}`);
        if (Capacitor.isNativePlatform()) {
          TextZoom.getPreferred().then(({ value }) => {
            TextZoom.set({ value });
          }).catch(e => console.error("TextZoom error:", e));
        }
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (authUser) => {
      if (!active) return;
      if (authUser) {
        try {
          const userProfile = await firestore.getUserProfile(authUser.uid);
          if (!active) return;
          // Load the church up front: Team Chat access depends on the church plan.
          const churchProfile = userProfile?.churchId ? await firestore.getChurch(userProfile.churchId) : null;
          if (!active) return;
          // Messaging/Admin users get the full app; any other staff can sign in for Team Chat.
          const allowed = !!userProfile && (hasMessagingAccess(userProfile) || hasTeamChatAccess(userProfile, churchProfile));
          if (userProfile && allowed) {
            setAuthError(null);
            // Sync Firestore user profile email with Auth user email if changed & verified
            if (authUser.email && authUser.email.toLowerCase() !== userProfile.email.toLowerCase()) {
              const updatedProfile = { ...userProfile, email: authUser.email.toLowerCase() };
              await firestore.createUserProfile(updatedProfile);
              if (!active) return;
              setUser(updatedProfile);
            } else {
              setUser(userProfile);
            }
            setChurch(churchProfile ?? null);
          } else {
            setAuthError("Your account does not have access to Pastoral Care Messaging. Please contact your church admin.");
            setUser(null);
            setChurch(null);
            await auth.signOut().catch(() => {});
          }
        } catch (e) {
          console.error("Error fetching user profile", e);
          setAuthError("Could not load your account. Check your connection and try again.");
        }
      } else {
        setUser(null);
        setChurch(null);
        setPeople([]);
        // Clear cached pastoral SMS & directory PII on sign-out
        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && (k.startsWith('conversations_cache_') || k.startsWith('messages_cache_') || k.startsWith('pc_people_cache_') || k.startsWith('sms_last_read_conv_') || k.startsWith('sms_last_read_at_'))) {
              localStorage.removeItem(k);
            }
          }
        } catch { /* ignore */ }
      }
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // ── Appearance management ────────────────────────────────────────────────
  // Source of truth: localStorage key 'mobileAppearance' = 'light' | 'dark' | 'system'
  // We drive the 'dark' class on <html> directly — Tailwind v4 class strategy.

  const applyTheme = (pref: 'light' | 'dark' | 'system') => {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const useDark = pref === 'dark' || (pref === 'system' && prefersDark);
    document.documentElement.classList.toggle('dark', useDark);
    document.documentElement.style.colorScheme = useDark ? 'dark' : 'light';
  };

  // Apply on mount from localStorage
  useEffect(() => {
    const stored = (localStorage.getItem('mobileAppearance') || 'system') as 'light' | 'dark' | 'system';
    applyTheme(stored);

    // If system mode, also listen for OS-level changes
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsChange = () => {
      const current = (localStorage.getItem('mobileAppearance') || 'system') as 'light' | 'dark' | 'system';
      if (current === 'system') applyTheme('system');
    };
    mq.addEventListener('change', handleOsChange);
    return () => mq.removeEventListener('change', handleOsChange);
  }, []);

  const handleUpdateTheme = (pref: 'light' | 'dark' | 'system') => {
    // Store preference locally on this device only — never writes to Firestore
    // so it doesn't affect the web app's independent theme setting.
    localStorage.setItem('mobileAppearance', pref);
    applyTheme(pref);
  };

  const handleLogout = async () => {
    if (user?.id) {
      await unregisterPushTokenForUser(user.id);
    }
    if (Capacitor.isNativePlatform()) {
      await CelebrationNotificationsNative.cancelAll().catch(() => {});
    }
    setAuthError(null);
    await auth.signOut();
  };

  const handleSyncPeople = async () => {
    if (!church) return;
    setIsSyncing(true);
    try {
      const sysSettings = await firestore.getSystemSettings();
      const apiBaseUrl = sysSettings.apiBaseUrl || 'https://pastoralcare.barnabassoftware.com';
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch(`${apiBaseUrl}/pco/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId: church.id }),
      });
      if (!res.ok) {
        throw new Error(`Sync failed (${res.status})`);
      }
      const fresh = await firestore.getPeople(church.id);
      setPeople(fresh);
      try {
        const serialized = JSON.stringify(fresh);
        if (serialized.length < 1_500_000) {
          localStorage.setItem(`pc_people_cache_${church.id}`, serialized);
        }
      } catch {
        // ignore quota errors
      }
    } catch (e: any) {
      console.error('PCO sync failed:', e);
      throw e;
    } finally {
      setIsSyncing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-8 h-8 animate-spin text-violet-600" />
      </div>
    );
  }

  if (user && user.mustChangePassword) {
    return (
      <ForceChangePasswordModal
        user={user}
        onSuccess={() => setUser({ ...user, mustChangePassword: false })}
      />
    );
  }

  return (
    <VoiceProvider church={church} enabled={Boolean(user && church && hasMessagingAccess(user))}>
      <HashRouter>
        <AndroidBackButton />
        <Routes>
        <Route
          path="/"
          element={
            user ? (
              church ? (
                <TeamChatProvider currentUser={user} church={church} people={people}>
                  <MobileSmsLayout
                    churchId={church.id}
                    church={church}
                    currentUser={user}
                    todayCelebrationsCount={todayCelebrationsCount}
                    onOpenCelebrationsModal={() => setShowCelebrationsModal(true)}
                    onUpdateChurch={async (updates) => {
                      const updated = { ...church, ...updates };
                      setChurch(updated);
                      await firestore.updateChurch(church.id, updates);
                    }}
                    onNavigateHome={handleLogout}
                    onLogout={handleLogout}
                  />
                </TeamChatProvider>
              ) : (
                <NoChurchAccess />
              )
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />

        <Route
          path="/settings"
          element={
            user && church ? (
              <SettingsPage
                currentUser={user}
                church={church}
                isSyncing={isSyncing}
                todayCelebrationsCount={todayCelebrationsCount}
                onOpenCelebrationsModal={() => setShowCelebrationsModal(true)}
                onLogout={handleLogout}
                onUpdateTheme={handleUpdateTheme}
                onSyncPeople={handleSyncPeople}
              />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />

        <Route path="/login" element={!user ? <LoginView authError={authError} /> : <Navigate to="/" replace />} />
      </Routes>

      {showCelebrationsModal && user && church && (
        <TodaysCelebrationsModal
          people={people}
          church={church}
          currentUser={user}
          onClose={() => setShowCelebrationsModal(false)}
        />
      )}
      </HashRouter>
    </VoiceProvider>
  );
};

export default App;
