import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { useNavigate } from 'react-router-dom';
import { Church, User, TwilioPhoneNumber } from '../types';
import MessagingModule from './MessagingModule';
import { useTwilioNumbers, canUserSeeNumber, canUserUseFeature } from '../hooks/useTwilioNumbers';
import {
    Inbox, MessageSquare, Key, BarChart3, Phone, ChevronDown,
    Loader2, Bell, BellOff,
    Zap, Sparkles, Shield, Mail,
    Settings2, Cake, UsersRound,
} from 'lucide-react';
import { firestore } from '../services/firestoreService';
import { apiFetch } from '../services/apiClient';
import { QuickSendModal } from './QuickSendModal';
import logoIconTransparent from '../assets/logo-icon-transparent.png';
import { useOptionalTeamChat } from '../contexts/TeamChatContext';
import { hasMessagingAccess } from '../services/chatPermissions';
import { TeamChatScreen } from './teamchat/TeamChatScreen';
import { navigateWithTransition } from '../ui/transitions';
import { useBackHandler } from '../ui/backButton';


// ─── Web Push helper ──────────────────────────────────────────────────────────

function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw     = atob(base64);
    return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

async function getApiBase(): Promise<string> {
    try {
        const s = await firestore.getSystemSettings();
        return (s.apiBaseUrl || 'https://pastoralcare.barnabassoftware.com').replace(/\/$/, '');
    } catch { return 'https://pastoralcare.barnabassoftware.com'; }
}

const safeJson = async (res: Response): Promise<any> => {
    const text = await res.text();
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(`Server error ${res.status}: ${text.slice(0, 120) || res.statusText}`);
    }
};


// ─── Types ────────────────────────────────────────────────────────────────────

type SmsTab = 'inbox' | 'phone' | 'team' | 'campaigns' | 'workflows' | 'keywords' | 'agent' | 'files' | 'analytics' | 'permissions';

interface MobileSmsLayoutProps {
    churchId: string;
    church: Church;
    currentUser: User;
    todayCelebrationsCount?: number;
    onOpenCelebrationsModal?: () => void;
    onUpdateChurch: (updates: Partial<Church>) => Promise<void>;
    onNavigateHome: () => void;
    onLogout?: () => void;
    onUpdateTheme?: (theme: 'traditional' | 'dark') => void;
    onSyncPeople?: () => Promise<void>;
    isSyncing?: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatPhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) {
        return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
    }
    if (digits.length === 10) {
        return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    return phone;
}

const SESSION_KEY     = 'mobileSms_activeNumberId';
const SESSION_TAB_KEY = 'mobileSms_activeTab';

// ─── Tab definitions ──────────────────────────────────────────────────────────

const TABS: { id: SmsTab; label: string; icon: React.ReactNode; activeIcon: React.ReactNode; perm: string }[] = [
    {
        id: 'inbox', label: 'Inbox', perm: 'inboxUserIds',
        icon:       <Inbox size={20} strokeWidth={1.75} />,
        activeIcon: <Inbox size={20} strokeWidth={2.4} />,
    },
    {
        id: 'phone', label: 'Phone', perm: 'voice',
        icon:       <Phone size={20} strokeWidth={1.75} />,
        activeIcon: <Phone size={20} strokeWidth={2.4} />,
    },
    {
        id: 'team', label: 'Team', perm: 'teamChat',
        icon:       <UsersRound size={20} strokeWidth={1.75} />,
        activeIcon: <UsersRound size={20} strokeWidth={2.4} />,
    },
    {
        id: 'campaigns', label: 'Broadcast', perm: 'broadcastUserIds',
        icon:       <MessageSquare size={20} strokeWidth={1.75} />,
        activeIcon: <MessageSquare size={20} strokeWidth={2.4} />,
    },
    {
        id: 'workflows', label: 'Workflows', perm: 'broadcastUserIds',
        icon:       <Zap size={20} strokeWidth={1.75} />,
        activeIcon: <Zap size={20} strokeWidth={2.4} />,
    },
    {
        id: 'keywords', label: 'Keywords', perm: 'keywordsUserIds',
        icon:       <Key size={20} strokeWidth={1.75} />,
        activeIcon: <Key size={20} strokeWidth={2.4} />,
    },
    {
        id: 'agent', label: 'AI Agent', perm: 'aiAgentUserIds',
        icon:       <Sparkles size={20} strokeWidth={1.75} />,
        activeIcon: <Sparkles size={20} strokeWidth={2.4} />,
    },
    {
        id: 'analytics', label: 'Analytics', perm: 'analyticsUserIds',
        icon:       <BarChart3 size={20} strokeWidth={1.75} />,
        activeIcon: <BarChart3 size={20} strokeWidth={2.4} />,
    },
    {
        id: 'permissions', label: 'Permissions', perm: 'adminOnly',
        icon:       <Shield size={20} strokeWidth={1.75} />,
        activeIcon: <Shield size={20} strokeWidth={2.4} />,
    },
];

// ─── Number Selector ─────────────────────────────────────────────────────────

const NumberSelector: React.FC<{
    numbers: TwilioPhoneNumber[];
    activeId: string | null;
    onChange: (id: string) => void;
}> = ({ numbers, activeId, onChange }) => {
    if (numbers.length === 0) return null;

    const activeNum = numbers.find(num => num.id === activeId) || numbers[0];

    if (numbers.length === 1) {
        return (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30 border border-violet-200 dark:border-violet-700 rounded-full px-3 py-1.5">
                <Phone size={11} />
                <span className="truncate max-w-[120px]">{activeNum.friendlyLabel}</span>
            </div>
        );
    }

    return (
        <div className="relative flex items-center">
            {/* Styled custom pill overlay (compact and truncates friendly label) */}
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full px-3 py-1.5 pr-6 transition-all duration-150">
                <Phone size={11} className="text-slate-400" />
                <span className="truncate max-w-[100px]">{activeNum.friendlyLabel}</span>
                <div className="absolute right-2 flex items-center pointer-events-none text-slate-400">
                    <ChevronDown size={11} />
                </div>
            </div>
            
            {/* Invisible native select overlay to trigger native choice menus */}
            <select
                value={activeNum.id}
                onChange={e => onChange(e.target.value)}
                title="Select active phone number"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none"
            >
                {numbers.map(num => (
                    <option key={num.id} value={num.id}>
                        {num.friendlyLabel}{num.isDefault ? ' ✓' : ''} – {formatPhone(num.phoneNumber)}
                    </option>
                ))}
            </select>
        </div>
    );
};







// ─── Mobile SMS Layout ────────────────────────────────────────────────────────

const MobileSmsLayout: React.FC<MobileSmsLayoutProps> = ({
    churchId,
    church,
    currentUser,
    todayCelebrationsCount = 0,
    onOpenCelebrationsModal,
    onUpdateChurch,
    onNavigateHome,
    onLogout,
    onUpdateTheme,
    onSyncPeople,
    isSyncing = false,
}) => {
    // ── Deep-link: parse tab/numberId/conversationId from the hash fragment ───
    // HashRouter stores params *inside* the hash (e.g. `#/?tab=inbox&numberId=...`)
    // so window.location.search is always empty on the native iOS build.
    // We must parse the query string that lives after the `?` inside the hash.
    function readHashParams() {
        const hash = window.location.hash; // e.g. "#/?tab=inbox&numberId=abc"
        const qIdx = hash.indexOf('?');
        return new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
    }
    const initialParams  = readHashParams();
    const tabParam       = initialParams.get('tab') as SmsTab | null;
    const numParam       = initialParams.get('numberId');
    const convParam      = initialParams.get('conversationId');
    const channelParam   = initialParams.get('channelId');

    // ── Access ────────────────────────────────────────────────────────────────
    // Staff without the Messaging role can still sign in to use Team Chat.
    const teamChat       = useOptionalTeamChat();
    const teamEnabled    = !!teamChat?.enabled;
    const teamUnread     = teamChat?.totalUnreadCount || 0;
    const canUseMessaging = hasMessagingAccess(currentUser);

    // ── Tab state ─────────────────────────────────────────────────────────────
    const [activeTab, setActiveTab] = useState<SmsTab>(() => {
        if (tabParam && TABS.some(t => t.id === tabParam)) return tabParam;
        return canUseMessaging ? 'inbox' : 'team';
    });

    const [pressedTab, setPressedTab] = useState<SmsTab | null>(null);

    // Last SMS tool tab, so visiting Team and coming back keeps your place
    const lastSmsTab = useRef<Exclude<SmsTab, 'team'>>('inbox');
    if (activeTab !== 'team') lastSmsTab.current = activeTab;

    // ── Deep-link conversation ID (from notification tap) ─────────────────────
    // Passed down to MessagingModule so SmsInbox can auto-open the right thread.
    const [deepLinkConversationId, setDeepLinkConversationId] = useState<string | null>(convParam);
    // Team Chat channel to open (from a team-chat push notification)
    const [deepLinkChannelId, setDeepLinkChannelId] = useState<string | null>(channelParam);

    // Responsive states
    const [isTablet, setIsTablet] = useState(() => window.innerWidth >= 640);
    const [showEmailModal, setShowEmailModal] = useState(false);
    const navigate = useNavigate();

    // Android back button closes the Quick Email sheet
    useBackHandler(showEmailModal, () => { setShowEmailModal(false); return true; });

    useEffect(() => {
        const handleResize = () => {
            const tablet = window.innerWidth >= 640;
            setIsTablet(tablet);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // ── React to push notification deep-links while app is already running ─────
    // When the user taps a notification and the app is already in foreground/
    // background-resumed, usePushNotifications fires a 'pushDeepLink' custom event.
    // We handle it here to switch tab, switch number, and open the conversation.
    useEffect(() => {
        const handler = (e: Event) => {
            const { tab, numberId, conversationId, channelId } = (e as CustomEvent).detail as {
                tab?: string; numberId?: string; conversationId?: string; channelId?: string;
            };
            if (tab && TABS.some(t => t.id === tab)) {
                setActiveTab(tab as SmsTab);
                sessionStorage.setItem(SESSION_TAB_KEY, tab);
            }
            if (numberId) {
                setActiveNumberId(numberId);
                sessionStorage.setItem(SESSION_KEY, numberId);
            }
            if (conversationId) {
                setDeepLinkConversationId(conversationId);
            }
            if (channelId) {
                setDeepLinkChannelId(channelId);
            }
        };
        window.addEventListener('pushDeepLink', handler);
        return () => window.removeEventListener('pushDeepLink', handler);
    }, []);

    const handleTabChange = (tab: SmsTab) => {
        setPressedTab(tab);
        setTimeout(() => setPressedTab(null), 150);
        sessionStorage.setItem(SESSION_TAB_KEY, tab);
        if (tab === activeTab) return;
        // Slide content left/right based on tab order (View Transitions, iOS 18+)
        const order = tabBarTabs.map(t => t.id);
        const from = order.indexOf(activeTab);
        const to = order.indexOf(tab);
        navigateWithTransition(() => setActiveTab(tab), to >= from ? 'forward' : 'backward');
    };

    // ── Phone number state ────────────────────────────────────────────────────
    const { numbers: allNumbers, loading: numbersLoading } = useTwilioNumbers(churchId);
    const visibleNumbers = allNumbers.filter(n => canUserSeeNumber(n, currentUser));

    const [activeNumberId, setActiveNumberId] = useState<string | null>(() => {
        if (numParam) return numParam;
        return sessionStorage.getItem(SESSION_KEY) || null;
    });

    const visibleNumberIdsKey = visibleNumbers.map(n => n.id).join(',');
    useEffect(() => {
        if (visibleNumbers.length === 0) return;
        const valid = activeNumberId && visibleNumbers.some(n => n.id === activeNumberId);
        if (!valid) {
            const def = visibleNumbers.find(n => n.isDefault) ?? visibleNumbers[0];
            setActiveNumberId(def.id);
            sessionStorage.setItem(SESSION_KEY, def.id);
        }
    }, [visibleNumberIdsKey, activeNumberId]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleNumberChange = (id: string) => {
        setActiveNumberId(id);
        sessionStorage.setItem(SESSION_KEY, id);
    };

    // ── Derived state ─────────────────────────────────────────────────────────
    const activeNumber = visibleNumbers.find(n => n.id === activeNumberId) ?? null;
    
    const isAdmin = currentUser.roles?.includes('Church Admin') || currentUser.roles?.includes('System Administration');
    
    const hasVoiceEnabled = Boolean((church as any).voiceAddOn?.enabled) || visibleNumbers.some((n: any) => n.voiceEnabled);

    // Tabs the user may open at all
    const visibleTabs = useMemo(() => TABS.filter(t => {
        if (t.id === 'team') return teamEnabled;
        // Chat-only staff (no Messaging role) only get Team Chat
        if (!canUseMessaging) return false;
        if (t.id === 'phone') return hasVoiceEnabled;
        if (!isTablet && ['workflows', 'keywords', 'agent', 'permissions'].includes(t.id)) {
            return false;
        }
        if (t.id === 'files') return false;
        if (t.id === 'permissions') return isAdmin;
        return canUserUseFeature(activeNumber, currentUser, t.perm as any);
    }), [teamEnabled, canUseMessaging, hasVoiceEnabled, isTablet, isAdmin, activeNumber, currentUser]);

    // Tabs shown in the bottom bar. On phones Analytics moves to Settings to
    // make room for Team (it stays reachable via #/?tab=analytics).
    const tabBarTabs = visibleTabs.filter(t => isTablet || t.id !== 'analytics');

    useEffect(() => {
        if (!canUseMessaging) {
            if (activeTab !== 'team' && teamEnabled) setActiveTab('team');
            return;
        }
        if (activeTab === 'team') {
            if (teamChat && !teamEnabled && visibleTabs.length > 0) setActiveTab(visibleTabs[0].id);
            return;
        }
        if (numbersLoading || !activeNumber) return;
        if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
            setActiveTab(visibleTabs[0].id);
        }
    }, [activeNumber, activeTab, currentUser, isTablet, visibleTabs, numbersLoading, canUseMessaging, teamEnabled]); // eslint-disable-line react-hooks/exhaustive-deps





    // ── Push notifications ────────────────────────────────────────────────────
    const [pushEnabled,  setPushEnabled]  = useState(false);
    const [pushLoading,  setPushLoading]  = useState(false);

    // On mount: check if we already have a push subscription registered
    useEffect(() => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
        navigator.serviceWorker.register('/sw.js').then(reg => {
            reg.pushManager.getSubscription().then(sub => {
                setPushEnabled(!!sub);
            });
        }).catch(() => {});
    }, []);

    const togglePushNotifications = useCallback(async () => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            alert('Push notifications are not supported in this browser. Try adding the app to your home screen.');
            return;
        }
        setPushLoading(true);
        try {
            const reg = await navigator.serviceWorker.register('/sw.js');
            const existing = await reg.pushManager.getSubscription();

            if (existing) {
                // Unsubscribe
                await existing.unsubscribe();
                const base = await getApiBase();
                await apiFetch(`${base}/push/subscribe`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ churchId, userId: currentUser.id }),
                });
                setPushEnabled(false);
            } else {
                // Request permission
                const permission = await Notification.requestPermission();
                if (permission !== 'granted') {
                    alert('Please allow notifications in your browser settings to receive SMS alerts.');
                    return;
                }
                // Get VAPID public key
                const base = await getApiBase();
                const keyRes = await apiFetch(`${base}/push/vapid-public-key`);
                const { publicKey } = await safeJson(keyRes);
                // Subscribe
                const sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(publicKey) as any,
                });
                // Save subscription
                await apiFetch(`${base}/push/subscribe`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        churchId,
                        userId:      currentUser.id,
                        numberId:    activeNumberId || null,
                        subscription: sub.toJSON(),
                    }),
                });
                setPushEnabled(true);
            }
        } catch (err: any) {
            console.error('[Push]', err);
            alert('Could not enable notifications: ' + (err?.message || 'Unknown error'));
        } finally {
            setPushLoading(false);
        }
    }, [churchId, currentUser.id, activeNumberId]);

    const canSendEmail = currentUser.roles?.includes('Email') || 
                         currentUser.roles?.includes('Church Admin') || 
                         currentUser.roles?.includes('System Administration');

    const handleSendQuickEmail = async (campaign: any) => {
        await firestore.saveEmailCampaign(campaign);
        const sysSettings = await firestore.getSystemSettings();
        const apiBaseUrl = sysSettings.apiBaseUrl || 'https://pastoralcare.barnabassoftware.com';
        const res = await apiFetch(`${apiBaseUrl}/email/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ campaignId: campaign.id, churchId, sentBy: currentUser.id })
        });
        const data = await safeJson(res);
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        
        await firestore.updateEmailCampaign(campaign.id, { status: 'sent', sentAt: Date.now() });
        alert(data.message || 'Quick email sent successfully!');
    };

    return (
        <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-950 overflow-hidden">

            {/* ── iOS-style Header ─────────────────────────────────────────── */}
            <header
                className="shrink-0 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800"
                style={{ paddingTop: 'env(safe-area-inset-top)' }}
            >
                <div className="flex items-center justify-between px-3 py-3 min-[375px]:px-4 gap-2 min-[375px]:gap-3">
                    {/* Left: logo (hide title on phones where space is tight; show on iPad/tablet) */}
                    <div className="flex items-center gap-2.5 min-w-0">
                        <img src={logoIconTransparent} alt="Pastoral Care" className="w-8 h-8 object-contain shrink-0" />
                        <h1 className="hidden sm:block text-[17px] font-black text-slate-900 dark:text-white leading-tight truncate">
                            Pastoral Care
                        </h1>
                    </div>

                    {/* Right: notifications + share + number selector */}
                    <div className="flex items-center gap-1.5 min-[375px]:gap-2 shrink-0">
                        {/* Today's Celebrations button */}
                        {onOpenCelebrationsModal && (
                            <button
                                onClick={onOpenCelebrationsModal}
                                title="Today's Birthdays & Anniversaries"
                                aria-label="Today's Birthdays and Anniversaries"
                                className="relative w-10 h-10 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/20 transition active:opacity-60"
                            >
                                <Cake
                                    className={`w-[18px] h-[18px] ${
                                        todayCelebrationsCount > 0 ? 'text-violet-600 dark:text-violet-400' : ''
                                    }`}
                                    strokeWidth={1.9}
                                />
                                {todayCelebrationsCount > 0 && (
                                    <span className="absolute top-1 right-1 min-w-[14px] h-[14px] px-1 rounded-full bg-violet-600 text-white text-[9px] font-black flex items-center justify-center leading-none">
                                        {todayCelebrationsCount}
                                    </span>
                                )}
                            </button>
                        )}

                        {/* Push notification bell (web only; native uses FCM/APNs) */}
                        {!Capacitor.isNativePlatform() && 'Notification' in window && (
                            <button
                                onClick={togglePushNotifications}
                                disabled={pushLoading}
                                title={pushEnabled ? 'Disable notifications' : 'Enable notifications'}
                                aria-label={pushEnabled ? 'Disable notifications' : 'Enable notifications'}
                                className={`w-10 h-10 flex items-center justify-center rounded-full transition active:opacity-60 ${
                                    pushEnabled
                                        ? 'text-violet-600 dark:text-violet-300 bg-violet-100 dark:bg-violet-500/20'
                                        : 'text-slate-400 dark:text-slate-500 bg-transparent'
                                }`}
                            >
                                {pushLoading
                                    ? <Loader2 className="w-4 h-4 animate-spin" />
                                    : pushEnabled
                                        ? <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
                                        : <BellOff className="w-[18px] h-[18px]" strokeWidth={1.7} />
                                }
                            </button>
                        )}

                        {numbersLoading ? (
                            <Loader2 className="w-4 h-4 min-[375px]:w-[16px] min-[375px]:h-[16px] animate-spin text-slate-400" />
                        ) : (
                            <NumberSelector
                                numbers={visibleNumbers}
                                activeId={activeNumberId}
                                onChange={handleNumberChange}
                            />
                        )}

                        {/* Settings gear button */}
                        <button
                            id="mobile-settings-btn"
                            onClick={() => navigate('/settings')}
                            title="Settings"
                            aria-label="Settings"
                            className="w-10 h-10 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/20 transition active:opacity-60"
                        >
                            <Settings2 className="w-[18px] h-[18px]" strokeWidth={1.8} />
                        </button>
                    </div>
                </div>

                {/* Active number pill — multi-number only */}
                {activeNumber && visibleNumbers.length > 1 && (
                    <div className="px-4 pb-2.5 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                            {formatPhone(activeNumber.phoneNumber)}
                            {activeNumber.senderName ? ` · ${activeNumber.senderName}` : ''}
                        </span>
                    </div>
                )}
            </header>

            {/* ── Main Content ─────────────────────────────────────────────── */}
            {/* view-transition-name scopes tab slide animations to this area */}
            <main className="flex-1 min-h-0 overflow-hidden relative" style={{ viewTransitionName: 'tab-content' } as React.CSSProperties}>
                {canUseMessaging && (
                    <div className={activeTab === 'team' ? 'hidden' : 'h-full'}>
                        <MessagingModule
                            churchId={churchId}
                            church={church}
                            currentUser={currentUser}
                            onUpdateChurch={onUpdateChurch}
                            controlledTab={activeTab === 'team' ? lastSmsTab.current : activeTab}
                            initialNumberId={activeNumberId}
                            hideNumberSelector={true}
                            deepLinkConversationId={deepLinkConversationId}
                            onDeepLinkConversationOpened={() => setDeepLinkConversationId(null)}
                        />
                    </div>
                )}
                {teamEnabled && (
                    <div className={activeTab === 'team' ? 'h-full' : 'hidden'}>
                        <TeamChatScreen
                            visible={activeTab === 'team'}
                            deepLinkChannelId={deepLinkChannelId}
                            onDeepLinkHandled={() => setDeepLinkChannelId(null)}
                        />
                    </div>
                )}
                {!canUseMessaging && !teamEnabled && (
                    <div className="h-full flex flex-col items-center justify-center text-center px-8 text-slate-500 dark:text-slate-400">
                        <UsersRound size={40} className="mb-3 opacity-40" />
                        <p className="font-semibold text-slate-700 dark:text-slate-200">Nothing to show yet</p>
                        <p className="text-sm mt-1">Your account doesn&apos;t have access to Messaging or Team Chat. Ask your church admin.</p>
                    </div>
                )}
            </main>

            {/* ── Floating Rounded Bottom Menu (hidden when there is only one tab) ── */}
            <nav
                aria-label="Primary navigation"
                className={`shrink-0 px-3 pt-1.5 bg-transparent ${tabBarTabs.length <= 1 ? 'hidden' : ''}`}
                style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}
            >
                <div className="mx-auto w-full max-w-md sm:max-w-2xl flex items-center gap-1 p-1.5 rounded-[28px] bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/70 shadow-[0_8px_28px_rgba(15,23,42,0.10)] dark:shadow-[0_10px_32px_rgba(0,0,0,0.5)]">
                    {tabBarTabs.map(tab => {
                        const isActive  = activeTab === tab.id;
                        const isPressed = pressedTab === tab.id;
                        return (
                            <React.Fragment key={tab.id}>
                                <button
                                    id={`mobile-sms-tab-${tab.id}`}
                                    onClick={() => handleTabChange(tab.id)}
                                    aria-label={tab.label}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-[22px] select-none transition-all duration-150 ${
                                        isActive
                                            ? 'bg-violet-100/90 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 shadow-[inset_0_0_0_1px_rgba(124,58,237,0.12)] dark:shadow-[inset_0_0_0_1px_rgba(167,139,250,0.2)]'
                                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                                    } ${isPressed ? 'scale-95' : 'scale-100'}`}
                                    style={{ WebkitTapHighlightColor: 'transparent' }}
                                >
                                    <span className="relative flex items-center justify-center h-5">
                                        {isActive ? tab.activeIcon : tab.icon}
                                        {tab.id === 'team' && teamUnread > 0 && (
                                            <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center leading-none ring-2 ring-white dark:ring-slate-900">
                                                {teamUnread > 99 ? '99+' : teamUnread}
                                            </span>
                                        )}
                                    </span>
                                    <span
                                        className={`leading-none text-[10px] tracking-[0.01em] truncate max-w-full ${
                                            isActive ? 'font-bold' : 'font-medium'
                                        }`}
                                    >
                                        {tab.label}
                                    </span>
                                </button>

                                {/* Inject Quick Email button directly after Broadcast (campaigns) on phones */}
                                {!isTablet && tab.id === 'campaigns' && canSendEmail && (
                                    <button
                                        onClick={() => setShowEmailModal(true)}
                                        aria-label="Quick Email"
                                        className="relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-[22px] select-none transition-all duration-150 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 active:scale-95"
                                        style={{ WebkitTapHighlightColor: 'transparent' }}
                                    >
                                        <span className="relative flex items-center justify-center h-5">
                                            <Mail size={20} strokeWidth={1.75} />
                                        </span>
                                        <span className="leading-none text-[10px] font-medium tracking-[0.01em] truncate max-w-full">
                                            Email
                                        </span>
                                    </button>
                                )}
                            </React.Fragment>
                        );
                    })}
                </div>
            </nav>



            {/* ── Quick Send Email Modal ────────────────────────────────────── */}
            {showEmailModal && canSendEmail && (
                <QuickSendModal
                    churchId={churchId}
                    church={church}
                    currentUser={currentUser}
                    onClose={() => {
                        setShowEmailModal(false);
                        window.scrollTo(0, 0);
                    }}
                    onSendQuickEmail={handleSendQuickEmail}
                />
            )}
        </div>
    );
};

export default MobileSmsLayout;
