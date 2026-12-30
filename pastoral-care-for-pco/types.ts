
export type UserRole = 'Church Admin' | 'Pastor' | 'Pastor AI' | 'People' | 'Services' | 'Groups' | 'Giving' | 'Finance' | 'Pastoral Care' | 'Metrics' | 'System Administration' | 'Messaging' | 'Email' | 'Polls' | 'Workflows' | 'Notes' | 'Files' | 'Website';

export interface User {
    id: string;
    churchId: string;
    name: string;
    email: string;
    roles: UserRole[];
    lastLogin?: number;
    /**
     * Per-view widget selections for the analytics views.
     * The `dashboard` key is no longer read — that page is a fixed, role-composed
     * layout now. Existing values are left in place so a rollback is trivial.
     */
    widgetPreferences?: Record<string, string[]>;
    /** Per-user tweaks to the dashboard overview page. */
    dashboardPreferences?: DashboardPreferences;
    theme?: 'traditional' | 'dark';
    allowedCampuses?: string[];
    primaryCampusId?: string | null;
    /** Timestamp the user completed (or skipped) the first-run guided tour. */
    onboardingTourCompletedAt?: number;
    /** If true, user must update password on next login before accessing the application */
    mustChangePassword?: boolean;
    /** Epoch timestamp of the last password change */
    passwordChangedAt?: number;
    /** Per-user voice calling hours, extension, DND, and personal voicemail config */
    callingPreferences?: UserCallingPreferences;
}

export type DayOfWeek = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export interface TimeWindow {
    start: string; // "HH:mm" 24h format, e.g. "09:00"
    end: string;   // "HH:mm" 24h format, e.g. "17:00"
}

export interface UserVoicemailConfig {
    enabled: boolean;
    greetingType: 'tts' | 'audio';
    greetingText?: string;
    greetingAudioUrl?: string;
    greetingAudioDurationSec?: number;
    maxLengthSec?: number;
    transcribeEnabled?: boolean;
    notifyChannels?: {
        push?: boolean;
        email?: boolean;
        sms?: boolean;
    };
}

export interface UserCallingPreferences {
    /** 3-4 digit extension unique within the church (e.g. "101") */
    extension?: string;
    /** IANA timezone (e.g. "America/Chicago"). Falls back to church timezone. */
    timezone: string;
    /** When false, user can receive calls 24/7 (unless DND is active). */
    callingHoursEnabled: boolean;
    /** Weekly schedule; supports multiple windows per day */
    schedule: Record<DayOfWeek, { enabled: boolean; windows: TimeWindow[] }>;
    /** Specific date overrides (vacations, holidays, special events) */
    dateOverrides?: Array<{
        date: string; // "YYYY-MM-DD"
        label?: string;
        available: boolean;
        windows?: TimeWindow[];
    }>;
    /** Immediate manual override ("In a meeting", "On vacation", etc.) */
    dndOverride?: {
        active: boolean;
        until?: number | null;
        reason?: string;
    };
    /** Allow callers using an urgent/emergency IVR branch to bypass calling hours */
    allowEmergencyBypass?: boolean;
    voicemail?: UserVoicemailConfig;
}

export type VoiceNodeType =
    | 'inbound_trigger'
    | 'hours_check'
    | 'voice_agent'
    | 'extension_lookup'
    | 'route_user'
    | 'voicemail'
    | 'forward_number'
    | 'send_sms'
    | 'hangup';

export interface VoiceFlowNode {
    id: string;
    type: VoiceNodeType;
    position: { x: number; y: number };
    label: string;
    data: Record<string, any>;
}

export interface VoiceFlowEdge {
    id: string;
    source: string;
    sourceHandle?: string;
    target: string;
}

export interface VoiceFlowGraph {
    entryNodeId: string;
    nodes: VoiceFlowNode[];
    edges: VoiceFlowEdge[];
}

export interface VoiceFlow {
    id: string;
    churchId: string;
    name: string;
    description?: string;
    status: 'draft' | 'published';
    draftGraph: VoiceFlowGraph;
    publishedGraph?: VoiceFlowGraph | null;
    publishedAt?: number | null;
    updatedAt: number;
    createdAt: number;
}

/**
 * What a user may change about their own dashboard.
 *
 * Deliberately not widget selection: sections are determined by role, and
 * nobody should be able to hide "Needs Attention". Reordering and collapsing
 * cover the reasons people actually rearranged widgets.
 */
export interface DashboardPreferences {
    /** Section ids in the user's preferred order. Unknown ids are ignored. */
    order?: string[];
    /** Section ids the user has collapsed. */
    collapsed?: string[];
    /** Preferred lookback period for trends section. */
    trendsLookback?: string;
}

export interface AttendanceRiskConfig {
    /** Whether check-ins for a child in Planning Center credit to parents for attendance risk scoring */
    includeChildCheckIns?: boolean;
    /** Aggregation strategy: 'max' uses highest child check-in count, 'sum' adds all children's check-ins */
    childAttendanceMode?: 'max' | 'sum';
    /** Percentage weight (0-100) applied to child check-ins when scoring parent attendance (default: 100) */
    childAttendanceWeight?: number;
    /** Minimum attendance ratio (0-100%) for Core Attenders (3-4x/mo, default: 70) */
    coreMinRatio?: number;
    /** Minimum attendance ratio (0-100%) for Regular Attenders (2x/mo, default: 40) */
    regularMinRatio?: number;
    /** Minimum attendance ratio (0-100%) for Casual Attenders (1x/mo, default: 20) */
    casualMinRatio?: number;
}

export interface RiskSettings {
    weights: { attendance: number, groups: number, serving: number, giving: number, membership: number };
    thresholds: { healthyMin: number, atRiskMin: number };
    targets?: {
        serving90Days: number;
        /** Consecutive Sundays served before burnout alert is triggered (default: 3) */
        burnoutConsecutiveWeeks?: number;
        /** Maximum services scheduled in 90 days before fatigue warning (default: 6) */
        burnout90DayMax?: number;
        /** Maximum serving teams before cross-department overload warning (default: 2) */
        multiTeamMax?: number;
    };
    attendanceConfig?: AttendanceRiskConfig;
}

export interface ChurchRiskSettings {
    weights: { attendance: number, budget: number, newProfiles: number, groups: number, serving: number };
    thresholds: { healthyMin: number, atRiskMin: number };
}

/**
 * Tenant-configurable Church Health Benchmarks for evaluating church vitality.
 * All targets and tier boundaries can be customized per church.
 */
export interface ChurchHealthBenchmarks {
    enabled: boolean;

    /** Target number of active small groups per 100 average weekly attenders (default: 7). */
    groupsPer100Target: number;
    /** Rolling window (in weeks) used to compute average weekly attendance (default: 12). */
    attendanceWindowWeeks: number;
    /** Optional PCO groupTypeName filter; empty or omitted includes all active groups. */
    includedGroupTypes?: string[];

    /** Target % of active small groups newer than `newGroupMaxAgeMonths` (default: 20 = 1 in 5). */
    newGroupRatioTargetPct: number;
    /** Maximum age in months for a group to count as "new" (default: 24 = 2 years). */
    newGroupMaxAgeMonths: number;

    /** Annual YoY attendance growth rate considered healthy (default: 7%). */
    growthHealthyTargetPct: number;
    /** Upper bound (exclusive) for Poor growth (default: 2% -> < 2% is Poor). */
    growthPoorMaxPct: number;
    /** Lower bound (inclusive) for Good growth (default: 6%). */
    growthGoodMinPct: number;
    /** Upper bound (inclusive) for Good growth (default: 8%). */
    growthGoodMaxPct: number;
    /** Lower bound (inclusive) for Excellent growth (default: 9%). */
    growthExcellentMinPct: number;
    /** Upper bound (inclusive) for Excellent growth band (default: 11%; above is Rapid/Excellent). */
    growthExcellentMaxPct: number;
    /** Optional manual prior-year average weekly attendance baseline if < 12 months of PCO history exists. */
    priorYearAvgAttendanceOverride?: number | null;

    /** Target % of visitors who become involved within `visitorInvolvementWindowMonths` (default: 20%). */
    visitorInvolvementTargetPct: number;
    /** Number of months from first visit to become involved (default: 12). */
    visitorInvolvementWindowMonths: number;
    /** Whether a visitor must satisfy ANY selected criterion or ALL selected criteria (default: 'any'). */
    visitorInvolvementMatchMode: 'any' | 'all';
    /** Involvement signals included in the visitor involvement calculation (all enabled by default). */
    involvementCriteria: {
        inSmallGroup: boolean;
        servingOnTeam: boolean;
        becameMember: boolean;
        startedGiving: boolean;
    };
}

export const DEFAULT_CHURCH_HEALTH_BENCHMARKS: ChurchHealthBenchmarks = {
    enabled: true,
    groupsPer100Target: 7,
    attendanceWindowWeeks: 12,
    includedGroupTypes: [],
    newGroupRatioTargetPct: 20,
    newGroupMaxAgeMonths: 24,
    growthHealthyTargetPct: 7,
    growthPoorMaxPct: 2,
    growthGoodMinPct: 6,
    growthGoodMaxPct: 8,
    growthExcellentMinPct: 9,
    growthExcellentMaxPct: 11,
    priorYearAvgAttendanceOverride: null,
    visitorInvolvementTargetPct: 20,
    visitorInvolvementWindowMonths: 12,
    visitorInvolvementMatchMode: 'any',
    involvementCriteria: {
        inSmallGroup: true,
        servingOnTeam: true,
        becameMember: true,
        startedGiving: true,
    },
};

export interface GroupRiskSettings {
    weights: { 
        attendanceConsistency: number; 
        retention: number; 
        leadershipSpan: number; 
        engagement: number; 
    };
    thresholds: { 
        thrivingMin: number; // 80-100
        warningMin: number;  // 60-79 (Below this is Critical)
    };
}

/**
 * Thresholds for the dashboard's "Needs Attention" section.
 *
 * Church-configurable because "overdue" means different things to a 60-person
 * church and a 3,000-person one. Each row can also be switched off — a church
 * that doesn't run outreach sessions shouldn't be nagged about them forever.
 *
 * Lapsed donors deliberately has no window of its own; it reuses
 * `DonorLifecycleSettings.lapsedWindowDays` so the two can't drift apart.
 */
export interface NeedsAttentionSettings {
    /** Per-row on/off. A row absent from this map is treated as enabled. */
    enabled: {
        riskChanges: boolean;
        unansweredTexts: boolean;
        groupAttendanceGap: boolean;
        openPositions: boolean;
        lapsedDonors: boolean;
        pendingOutreach: boolean;
        neverContacted: boolean;
        serviceCapacity?: boolean;
    };
    /** Flag people who moved to At Risk within this many days. */
    riskChangeWindowDays: number;
    /** Flag inbound texts with no outbound reply after this many hours. */
    unansweredTextHours: number;
    /** Flag groups with no attendance logged for this many weeks. */
    groupAttendanceGapWeeks: number;
    /** Look this many days ahead for unfilled serving positions. */
    openPositionsLookaheadDays: number;
    /** Flag outreach/group-care slots left pending for this many hours. */
    pendingOutreachHours: number;
    /** Flag room/service capacity bottlenecks when utilization exceeds this percentage (default: 80) */
    serviceCapacityThresholdPct?: number;
    /** Row count at which a row renders amber, then red. */
    severity: { warn: number; critical: number };
}

export const DEFAULT_NEEDS_ATTENTION_SETTINGS: NeedsAttentionSettings = {
    enabled: {
        riskChanges: true,
        unansweredTexts: true,
        groupAttendanceGap: true,
        openPositions: true,
        lapsedDonors: true,
        pendingOutreach: true,
        neverContacted: true,
        serviceCapacity: true,
    },
    riskChangeWindowDays: 7,
    unansweredTextHours: 24,
    groupAttendanceGapWeeks: 3,
    openPositionsLookaheadDays: 7,
    pendingOutreachHours: 48,
    serviceCapacityThresholdPct: 80,
    severity: { warn: 5, critical: 15 },
};

export interface DonorLifecycleSettings {
    newDonorDays: number;
    activeWindowDays: number;
    activeMinGifts: number;
    occasionalWindowDays: number;
    lapsedWindowDays: number;
    recoveredGapDays: number;
    /** How many months to look back for consistency analysis (default: 12) */
    consistencyWindowMonths?: number;
    /** Score thresholds mapping to consistency segments */
    consistencyThresholds?: {
        /** Minimum score to be a Champion (default: 85) */
        champion: number;
        /** Minimum score to be Consistent (default: 65) */
        consistent: number;
        /** Minimum score to be Sporadic (default: 40) */
        sporadic: number;
    };
}

/** Consistency segment labels — from highest to lowest commitment */
export type DonorConsistencySegment = 'Champion' | 'Consistent' | 'Sporadic' | 'Irregular' | 'Inactive';

/** Per-donor consistency breakdown computed over a rolling analysis window */
export interface DonorConsistencyProfile {
    donorId: string;
    donorName: string;
    avatar?: string | null;
    /** Composite score 0–100 */
    consistencyScore: number;
    segment: DonorConsistencySegment;
    /** Months with at least one gift divided by total window months (0–1) */
    frequencyRatio: number;
    /** Coefficient of variation of monthly giving amounts — lower means more stable */
    amountCv: number;
    daysSinceLastGift: number;
    /** Total amount given within the analysis window */
    totalGiven: number;
    /** Number of gifts in the window */
    giftCount: number;
    /** Average monthly amount across months that had a gift */
    avgMonthlyAmount: number;
    /** Month-by-month giving for sparkline rendering (YYYY-MM → amount) */
    monthlyPattern: { month: string; amount: number }[];
    /** Comparing first-half vs second-half of the window */
    trend: 'Improving' | 'Stable' | 'Declining';
}

/** Church-level rollup of donor consistency metrics */
export interface GivingConsistencyAnalytics {
    /** Length of the analysis window in months */
    windowMonths: number;
    /** ISO date string of when this was computed */
    asOf: string;
    /** Donation-weighted average consistency score across all donors in the window */
    consistencyIndex: number;
    /** Count of donors per segment */
    segmentCounts: Record<DonorConsistencySegment, number>;
    /** Total dollars given per segment within the window */
    segmentAmounts: Record<DonorConsistencySegment, number>;
    /** Individual donor profiles, sorted by consistencyScore descending */
    donors: DonorConsistencyProfile[];
    /** Month-by-month average score trend for the past 6 months */
    trend: { month: string; avgScore: number }[];
}

export interface CommunityLocation {
    id: string;
    name: string;
    city: string;
    state: string;
    zip?: string;
    isDefault: boolean;
}

export interface TenantVariable {
    id: string;
    /** Normalized lowercase snake_case key (stored without `custom.` prefix, referenced as `{custom.<key>}`). */
    key: string;
    label: string;
    value: string;
    description?: string;
    updatedAt: number;
    updatedBy?: string;
}

export interface Church {
    id: string;
    name: string;
    subdomain: string;
    pastorName?: string;
    serviceTimes?: string;
    givingUrl?: string;
    connectUrl?: string;
    /** Tenant-created custom variables referenced as `{custom.<key>}` — never conflicts with global variables. */
    customVariables?: TenantVariable[];
    pcoConnected: boolean;
    multiCampusEnabled?: boolean;
    givingCampusTrackingEnabled?: boolean;
    lastSyncTimestamp?: number | null;
    pcoClientId?: string;
    pcoClientSecret?: string;
    pcoAccessToken?: string | null;
    pcoRefreshToken?: string | null;
    pcoTokenExpiry?: number;
    googleMapsApiKey?: string;
    censusApiKey?: string;
    censusCache?: any;
    enabledWidgets?: string[] | null;
    riskSettings?: RiskSettings;
    churchRiskSettings?: ChurchRiskSettings;
    churchHealthBenchmarks?: ChurchHealthBenchmarks;
    groupRiskSettings?: GroupRiskSettings;
    donorLifecycleSettings?: DonorLifecycleSettings;
    needsAttentionSettings?: NeedsAttentionSettings;
    lifeStressSettings?: LifeStressSettings;
    subscription?: { status: string, planId: string, currentPeriodEnd?: number, customerId?: string };
    /** Number of unique people active in the last 60 days (gave, served, checked-in, or attended a group). */
    activePeopleCount?: number;
    /** Epoch ms — when activePeopleCount was last computed. */
    activePeopleLastCalculatedAt?: number;
    emailUsage?: { [month: string]: number };
    /** Total SMS/MMS usage count per month key `YYYY-MM`. */
    smsUsage?: { [month: string]: number };
    /** Detailed monthly SMS & MMS usage breakdown (`YYYY-MM`). */
    smsUsageDetails?: {
        [month: string]: {
            outboundSmsSegments?: number;
            inboundSmsSegments?: number;
            outboundMmsCount?: number;
            inboundMmsCount?: number;
            providerCostUsd?: number;
            customerChargeUsd?: number;
        };
    };
    /** Tracks periods where usage has already been billed to Stripe invoices for idempotency. */
    usageBilledPeriods?: {
        [periodKey: string]: {
            billedAt: string;
            invoiceId?: string;
            smsChargeUsd: number;
            emailChargeUsd: number;
            emailCount: number;
            emailBlocks: number;
        };
    };

    /**
     * Optional paid Voice Calling add-on entitlement.
     */
    voiceAddOn?: {
        enabled: boolean;
        stripeItemId?: string | null;
        subscribedAt?: number;
        canceledAt?: number;
        comped?: boolean;
    };

    /**
     * @deprecated Legacy SMS add-on subscriptions (replaced by pay-as-you-go usage billing).
     */
    smsAddOns?: {
        quantity: number;
        /** Stripe subscription item ID — used to update/remove the add-on line item. */
        stripeItemId?: string;
    };

    metricsSettings?: { 
        showCensusWidgets?: boolean; 
        showCityPenetration?: boolean; 
        showMissionalGap?: boolean; 
        dashboardOrder?: string[]; 
        youtubeChannelId?: string;
        showYoutubeWidgets?: boolean;
        youtubeChannelName?: string;
        youtubeChannelAvatar?: string;
        youtubeSubscribers?: number;
        youtubeViews?: number;
        youtubeVideos?: number;
        youtubeLastSynced?: number;
        youtubeLatestVideo?: {
            id: string;
            title: string;
            thumbnail: string;
            views: number;
            likes: number;
            comments: number;
            publishedAt: string;
        };
        youtubeLivestream?: {
            isLiveNow?: boolean;
            title?: string;
            videoId?: string;
            thumbnail?: string;
            concurrentViewers?: number;
            totalReach?: number;
            replayViews?: number;
            liveDate?: string;
        };
        youtubeTopVideos?: Array<{
            id: string;
            title: string;
            thumbnail: string;
            views: number;
            likes: number;
            comments: number;
            publishedAt: string;
            engagementScore: number;
        }>;
        youtubeVelocity?: {
            subscribers7dDelta?: number;
            subscribers30dDelta?: number;
            views7dDelta?: number;
            views30dDelta?: number;
            avgViewsPerVideo?: number;
        };
    };
    address?: string;
    city?: string;
    state?: string;
    zip?: string;
    phone?: string;
    website?: string;
    email?: string;
    /** Default timezone for the organization/tenant, e.g. "America/Chicago" */
    timezone?: string;
    trialEndsAt?: number;
    primaryContact?: string;
    metricsSharingEnabled?: boolean;
    allowSignups?: boolean;
    scheduledSyncTime?: string;
    communityLocations?: CommunityLocation[];
    /** SMS settings for this church (SignalWire) */
    smsSettings?: SmsSettings;
    /** Church-wide logo URL (stored in Firebase Storage, used as default in email templates) */
    logoUrl?: string;
    /** Church-wide Email Brand Kit defaults automatically applied to new email campaigns & sections */
    emailBrandKit?: TemplateSettings;
    /** PCO List ID used to identify regular attenders of the church */
    regularAttendersListId?: string;
    /** Display name of the selected regular attenders PCO list */
    regularAttendersListName?: string;
    emailSettings?: {
        /** 'shared' = send from @pastoralcare.barnabassoftware.com; 'custom' = tenant's own domain */
        mode: 'shared' | 'custom';
        /** For 'shared' mode: the prefix before @pastoralcare.barnabassoftware.com, e.g. "grace" */
        sharedPrefix?: string;
        /** Full From email (computed): e.g. grace@pastoralcare.barnabassoftware.com or contact@mychurch.org */
        fromEmail?: string;
        /** Display name for the From field */
        fromName?: string;
        /** Additional authorized sender identities */
        additionalSenders?: { name: string; email: string }[];
        // Custom domain fields
        /** e.g. "mychurch.org" */
        customDomain?: string;
        /** SendGrid Domain Authentication ID for status checking */
        domainAuthId?: string;
        /** The 3 CNAME records the pastor must add to their DNS */
        cnameRecords?: { host: string; type: 'CNAME'; data: string }[];
        /** True once SendGrid confirms DNS has propagated */
        domainVerified?: boolean;
        // SendGrid Subuser isolation
        /** SendGrid Subuser username (for reputation isolation) */
        sendGridSubuserId?: string;
        /** SendGrid API key scoped to this church's Subuser */
        sendGridSubuserApiKey?: string;
        // Postmark Server isolation
        /** Postmark Server API token — used as X-Postmark-Server-Token for all sends */
        postmarkServerToken?: string;
        /** Postmark Server ID — used for server management via Account API */
        postmarkServerId?: number;
        /** Postmark Domain ID — used for domain verification and management */
        postmarkDomainId?: number;
        /** DNS records to display to the admin (provider-agnostic: CNAME or TXT records) */
        dnsRecords?: { host: string; type: 'CNAME' | 'TXT'; data: string; label?: string }[];
        /** Public newsletter signup page & widget preferences */
        newsletterSettings?: {
            title?: string;
            description?: string;
            headerImageUrl?: string;
            successMessage?: string;
            redirectUrl?: string;
            requireName?: boolean;
            requirePhone?: boolean;
        };
    };
    /** PCO sync & display preferences */
    pcoSettings?: {
        /** If true, archived groups/registrations/check-ins are hidden and excluded from counts */
        hideArchivedItems?: boolean;
        /** If true, people whose PCO status is 'inactive' are hidden throughout the app */
        hideInactiveMembers?: boolean;
    };
    /** Permissions mapping for SMS/Email Broadcasts to Lists and Groups */
    broadcastPermissions?: {
        allowedAccess: Record<string, { roles: string[]; userIds: string[] }>;
    };
    /** Grow integration settings */
    growSettings?: {
        growTracksEnabled?: boolean;
        bibleStudiesEnabled?: boolean;
        dailyEmailsEnabled?: boolean;
        collectionsEnabled?: boolean;
        /**
         * Shared secret used to authenticate requests from the Grow Application.
         * The Grow App must send this value as `PASTORAL_CARE_API_SECRET` in its
         * integration settings. Generate a new one from System Settings ? Tenants
         * or approve a pending access request from the Grow Integration tab.
         */
        growIntegrationSecret?: string;
        /**
         * Tracks a pending access-request from the Grow Application.
         * Set when Grow calls POST /api/integrations/grow/request-access.
         * Cleared (with a generated secret) when the admin approves it.
         */
        growPendingRequest?: {
            /** Human-readable name the Grow App sent to identify itself */
            appName: string;
            /** ISO timestamp when the request was received */
            requestedAt: string;
            /** 'pending' | 'approved' | 'rejected' */
            status: 'pending' | 'approved' | 'rejected';
        } | null;
    };
}

export interface AttendanceData {
    date: string;
    attendance: number;
    newComers?: number;
}

export interface GivingData {
    month: string;
    amount: number;
    donors: number;
}

export interface DemographicData {
    name: string;
    value: number;
}

export interface RiskProfile {
    score: number;
    category: 'Healthy' | 'At Risk' | 'Disconnected';
    factors: string[];
    attendanceBreakdown?: {
        directCheckIns: number;
        childCheckIns: number;
        effectiveCheckIns: number;
        attributedFromChildren: boolean;
    };
}

export interface PcoPerson {
    id: string;
    churchId: string;
    name: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    primary_email?: string;
    phone?: string;
    primary_phone?: string;
    e164Phone?: string | null;
    avatar?: string | null;
    membership?: string | null;
    membershipStatus?: string | null;
    membership_status?: string | null;
    status?: string | null;
    doNotContact?: boolean;
    doNotContactAt?: number | null;
    risk_level?: string;
    gender?: string | null;
    birthdate?: string | null;
    anniversary?: string | null;
    needsGeocoding?: boolean;
    salvationDate?: string | null;
    baptismDate?: string | null;
    createdAt: string;
    child?: boolean;
    addresses?: { city?: string, state?: string, zip?: string, street?: string, location?: string, lat?: number, lng?: number }[];
    checkInCount?: number;
    effectiveCheckInCount?: number;
    childCheckInCount?: number;
    attendanceStats?: { count?: number; lastAttended?: string };
    attendanceHistory?: { date: string; [key: string]: any }[];
    householdId?: string;
    householdName?: string;
    groupIds?: string[];
    lastUpdated?: number;
    riskProfile?: RiskProfile;
    historicRiskCategory?: string;
    historicRiskScore?: number;
    isDonor?: boolean;
    engagementStatus?: string;
    spiritualMilestones?: {
        salvationDate?: string | null;
        baptismDate?: string | null;
        isBaptizedAfterSalvation?: boolean;
    };
    age?: number;
    givingStats?: {
        weekly: number;
        monthly: number;
        quarterly: number;
        ytd: number;
        lastUpdated: number;
    };
    servingStats?: {
        last90DaysCount: number;
        timesPerWeek?: number;
        riskLevel: 'Low' | 'Medium' | 'High';
        nextServiceDate?: string;
        recentServices?: { date: string, planId?: string, teamName?: string, serviceTypeName?: string }[];
    };
    field_data?: { field_definition: { name: string }, value: string }[];
    primaryCampusId?: string | null;
    primaryCampusName?: string | null;
    /** PCO school grade: 0 = Kindergarten, 1–12 = grades 1–12. null if not set. */
    grade?: number | null;
    /** PCO graduation year (4-digit). Populated for older youth / young adults. */
    graduationYear?: number | null;
}

export interface PcoGroup {
    id: string;
    churchId: string;
    name: string;
    groupTypeName: string;
    membersCount: number;
    isPublic: boolean;
    createdAt: string;
    archivedAt?: string | null;
    lastUpdated: number;
    leaderIds?: string[];
    memberIds?: string[];
    /** Per-member join dates (YYYY-MM-DD) from PCO GroupMembership.joined_at — for tenure/new-member analytics. */
    memberJoins?: { id: string, joinedAt: string }[];
    attendanceHistory?: { eventId: string, date: string, count: number, members: number, visitors: number, attendeeIds: string[] }[];
    campusId?: string | null;
    campusName?: string | null;
}

export interface ProgressStats {
    thisMonth: number;
    lastMonth: number;
}

export interface PeopleDashboardData {
    stats: { total: number, members: number, nonMembers: number, newThisMonth: number, households: number };
    genderData: DemographicData[];
    membershipData: DemographicData[];
    ageData: { range: string, count: number }[];
    engagementData: DemographicData[];
    upcomingBirthdays: PcoPerson[];
    upcomingAnniversaries: PcoPerson[];
    recentPeople: PcoPerson[];
    geoData: { byCity: {name: string, value: number}[], byZip: {name: string, value: number}[] };
    allPeople: PcoPerson[];
    householdStats?: { totalHouseholds: number, pcoHouseholds: number, avgSize: number, sizeDistribution: any[], composition: any[], householdList: any[] };
    progressStats?: ProgressStats;
    recentRiskChanges?: RiskChangeRecord[];
    recentStatusChanges?: StatusChangeRecord[];
    nextGenStats?: {
        totalNextGen: number;
        gradeBreakdown: { grade: string; count: number }[];
        ageGroupAttendance: { ageGroup: string; avgCheckIns: number; totalCheckIns: number; withCheckInPct: number }[];
        /** People in PCO Services scheduled plans */
        servingCount: number;
        servingByAgeGroup: { ageGroup: string; count: number }[];
        /** NextGen individuals who have given directly (in their own name) */
        directGivingCount: number;
        directGivingYtd: number;
        /** Households with a NextGen member where at least one adult is a donor */
        givingHouseholdCount: number;
        givingHouseholdTotal: number;
        newNextGenThisMonth: number;
        /** % of NextGen records that have a birthdate (data quality) */
        withBirthdatePct: number;
        milestones: { salvations: number; baptisms: number };
        retentionByGrade: { grade: string; healthy: number; atRisk: number; disconnected: number }[];
        guardianEngagement: { bothEngaged: number; oneEngaged: number; neitherEngaged: number };
    };
}


export interface NewEngagementSummary {
    thisMonthCount: number;
    lastMonthCount: number;
    growthRate: string;
    monthlyTrend: { month: string; count: number }[];
}

export interface GroupsDashboardData {
    stats: { totalGroups: number, totalEnrollment: number, averageGroupSize: number, publicGroups: number, averageAttendance: number };
    groupsByType: { name: string, value: number }[];
    groupsByDay: any[];
    allGroups: PcoGroup[];
    recentGroups: PcoGroup[];
    genderDistribution?: DemographicData[];
    progressStats?: ProgressStats;
    newEngagementsStats?: NewEngagementSummary;
}

export interface LifecycleDonor {
    id: string;
    name: string;
    totalAmount: number;
    avgMonthlyAmount: number;
    firstGiftDate?: string;
    lastGiftDate: string;
    avatar?: string | null;
    riskProfile?: RiskProfile;
}

export interface GivingAnalytics {
    totalGiving: number;
    previousTotalGiving: number;
    contributingPeople: number;
    previousContributingPeople: number;
    recurringGivers: number;
    previousRecurringGivers: number;
    averageGift: number;
    previousAverageGift: number;
    medianGift: number;
    givingByFund: { name: string, value: number }[];
    trends: { date: string, amount: number }[];
    comparisonTrends: { label: string, current: number, previous: number }[];
    donorLifecycle: { new: number, active: number, lapsed: number, recovered: number, occasional: number, inactive: number, secondTime: number };
    lists: { new: LifecycleDonor[], active: LifecycleDonor[], lapsed: LifecycleDonor[], recovered: LifecycleDonor[], occasional: LifecycleDonor[], inactive: LifecycleDonor[], secondTime: LifecycleDonor[] };
    topGiversList: any[];
    atRiskGiversList: any[];
    topGiverConcentration: number;
    progressStats?: ProgressStats;
    timePeriodLabel?: string;
    currentLabel?: string;
    previousLabel?: string;
}

export interface ServicePlanSnapshot {
    id: string;
    churchId: string;
    serviceTypeId?: string;
    sortDate: string;
    seriesTitle?: string;
    serviceTypeName?: string;
    teamMembers?: { 
        teamName: string; 
        teamId?: string; 
        personId: string; 
        status: string; 
        teamPositionName?: string;
        name?: string;
        photoThumbnail?: string;
    }[];
    title?: string;
    items?: { type: string; title: string; author?: string; item_type?: string; description?: string; sequence?: number }[];
    planTimes?: { id: string; startsAt: string; endsAt: string }[];
    positionsFilled?: number;
    positionsNeeded?: number;
    isUnderstaffed?: boolean;
    neededPositions?: { teamName: string; quantity: number }[];
    planNotes?: { category: string; content: string }[];
    campusId?: string | null;
    campusName?: string | null;
}

export interface ServicesTeam {
    id: string;
    churchId: string;
    name: string;
    serviceTypeId?: string;
    serviceTypeName?: string;
    memberIds: string[];
    leaderPersonIds: string[];
    leaderCount: number;
    scheduledMemberIds?: string[];
    positionCount?: number;
    campusId?: string | null;
    campusName?: string | null;
}

export type TeamHealthStatus = 'Healthy' | 'Moderate' | 'Struggling' | 'Critical';

export interface TeamHealthDiagnostic {
    teamId: string;
    teamName: string;
    serviceTypeName?: string;
    healthScore: number; // 0 - 100
    status: TeamHealthStatus;
    fillRate: number; // 0 - 100
    openSlotsCount: number; // in upcoming window
    filledSlotsCount: number;
    rosterSize: number;
    activeVolunteersCount: number;
    burnoutCount: number;
    burnoutRate: number; // % of active volunteers with high serving risk
    leaderCount: number;
    leaderPersonIds: string[];
    leaderNames: string[];
    riskReasons: string[];
    urgency: 'Low' | 'Medium' | 'High' | 'Critical';
}

export interface TeamCandidateSuggestion {
    personId: string;
    personName: string;
    email?: string;
    phone?: string;
    avatar?: string;
    matchScore: number; // 0 - 100
    primaryGift?: string;
    discStyle?: string;
    mbtiType?: string;
    isCurrentlyServing: boolean;
    currentTeams: string[];
    matchingReasons: string[];
    temperamentSummary: string;
    suggestedRoles: string[];
}

export interface TeamFitReallocation {
    personId: string;
    personName: string;
    email?: string;
    phone?: string;
    avatar?: string;
    currentTeamId: string;
    currentTeamName: string;
    currentFitLevel: 'Low' | 'Moderate';
    currentFitReason: string;
    recommendedTeamId?: string;
    recommendedTeamName: string;
    recommendedFitReason: string;
    primaryGift?: string;
    discStyle?: string;
    mbtiType?: string;
    riskLevel?: string;
}

export interface TeamLeaderOutreachPayload {
    churchId: string;
    teamId: string;
    teamName: string;
    leaderPersonId: string;
    leaderName: string;
    leaderPhone?: string;
    leaderEmail?: string;
    channel: 'sms' | 'email';
    subject?: string;
    messageBody: string;
    candidateName: string;
    candidatePersonId?: string;
    candidateGift?: string;
    candidateDisc?: string;
    isReallocation?: boolean;
}

export interface SongUsage {
    id: string;
    title: string;
    author: string;
    count: number;
}

export interface ServicesDashboardData {
    stats: { totalPlans: number, uniqueVolunteers: number, positionsFilled: number, positionsOpen: number, fillRate: number };
    topSongs: SongUsage[];
    /** Full song rotation (capped at 50), most-used first — for the Song Rotation widget. */
    allSongs?: SongUsage[];
    songStats?: { uniqueSongs: number, totalPlays: number, avgRepeats: number, top5Share: number, singles: number };
    teamStats: any;
    teams: ServicesTeam[];
    checkIns: { totalCheckIns: number, uniqueAttendees: number, breakdown: any, trends: any[] };
    futurePlans: ServicePlanSnapshot[];
    recentPlans?: ServicePlanSnapshot[];
    plans?: ServicePlanSnapshot[];
    progressStats?: ProgressStats;
    newEngagementsStats?: NewEngagementSummary;
}

export interface CensusStats {
    locationName: string;
    totalPopulation: number;
    economics?: { medianHouseholdIncome: number, povertyRate: number, unemploymentRate: number };
    demographics?: { medianAge: number, marriedPop: number, nonEnglishPrimary: number };
    ethnicity?: { white: number, black: number, hispanic: number, asian: number, other: number };
    gender?: { male: number, female: number };
    age?: { under18: number, youngAdults: number, adults: number, seniors: number };
    housing?: { ownerOccupied: number, vacancyRate: number, totalHousing: number, totalHouseholds: number };
    education?: { bachelorsPlus: number };
    commute?: { longCommuteRate: number, veryLongCommuteRate: number };
    families?: { totalFamilies: number, singleParentRate: number, singleMotherRate: number, singleFatherRate: number };
}

export interface GeoInsight {
    text: string;
    mapLinks: { title: string, uri: string }[];
}

export interface BudgetRecord {
    id: string;
    churchId: string;
    year: number;
    fundName: string;
    totalAmount: number;
    monthlyAmounts: number[];
    isActive: boolean;
}

export interface PcoFund {
    id: string;
    churchId: string;
    name: string;
}

export interface DetailedDonation {
    id: string;
    churchId: string;
    amount: number;
    date: string;
    fundName: string;
    fundId?: string;
    donorId: string;
    donorName: string;
    isRecurring: boolean;
    labels?: string[];
    paymentSource?: string;
    /** Payment method type, e.g. "card", "ach", "cash", "check" */
    paymentMethod?: string;
    /** Payment status, e.g. "succeeded", "pending", "failed" */
    paymentStatus?: string;
    /** PCO Batch ID this donation belongs to (from giving/v2/batches) */
    batchId?: string;
    /** Human-readable PCO batch name, e.g. "Sunday Offering 6/8" */
    batchName?: string;
    /** Processing fee in dollars (e.g. Stripe card/ACH fee) */
    fee?: number;
    /** Campus ID where the donation was made / attributed */
    campusId?: string | null;
    /** Campus name where the donation was made / attributed */
    campusName?: string | null;
    /** Date the donation was paid out by Stripe / processor (YYYY-MM-DD or ISO string) */
    paid_out_date?: string;
    paidOutDate?: string;
    payoutDate?: string;
    /** Stripe Payout / Transfer ID (e.g. po_xxx or dep_xxx) */
    stripe_payout_id?: string;
    stripePayoutId?: string;
}

export interface GivingBatchFundBreakdown {
    fundId: string;
    fundName: string;
    campusId?: string | null;
    campusName?: string | null;
    grossAmount: number;
    feeAmount: number;
    netAmount: number;
    donationCount: number;
}

export interface GivingBatch {
    id: string;
    churchId: string;
    name: string;
    date: string;
    batchType: 'manual' | 'stripe' | 'tithely' | 'mixed';
    status: 'open' | 'committed' | 'synced_to_qbo';
    totalGross: number;
    totalFees: number;
    totalNet: number;
    donationCount: number;
    fundsBreakdown: GivingBatchFundBreakdown[];
    /** Stripe Payout ID if this batch corresponds to a Stripe payout */
    stripePayoutId?: string;
    /** Date this batch was paid out to the bank account */
    paidOutDate?: string;
    quickbooksDepositId?: string;
    quickbooksDepositDocNumber?: string;
    quickbooksDepositBankAccountId?: string;
    quickbooksDepositBankAccountName?: string;
    quickbooksDepositIntuitTid?: string;
    quickbooksFeeExpenseAccountId?: string;
    quickbooksFeeExpenseAccountName?: string;
    quickbooksFeeVendorId?: string;
    quickbooksFeeVendorName?: string;
    syncedAt?: string;
    syncedBy?: string;
    notes?: string;
    readyNotifiedAt?: string;
    syncedNotifiedAt?: string;
}

export interface QuickbooksAccount {
    id: string;
    name: string;
    accountType: string;
    accountSubType?: string;
    classification: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';
    currentBalance?: number;
    active: boolean;
}

export interface QuickbooksClass {
    id: string;
    name: string;
    active: boolean;
}

export interface QuickbooksVendor {
    id: string;
    displayName: string;
    active: boolean;
}

export interface FundQuickbooksMapping {
    qboAccountId: string;
    qboAccountName: string;
    qboClassId?: string;
    qboClassName?: string;
}

export interface QuickbooksMappingConfig {
    churchId: string;
    depositBankAccountId: string;
    depositBankAccountName?: string;
    stripeFeeExpenseAccountId: string;
    stripeFeeExpenseAccountName?: string;
    stripeVendorId?: string;
    stripeVendorName?: string;
    /** Tithely processing fee expense account (optional, falls back to stripeFeeExpenseAccountId) */
    tithelyFeeExpenseAccountId?: string;
    tithelyFeeExpenseAccountName?: string;
    /** Tithely payee / vendor in QuickBooks (optional, e.g. Tithe.ly) */
    tithelyVendorId?: string;
    tithelyVendorName?: string;
    defaultIncomeAccountId?: string;
    defaultIncomeAccountName?: string;
    fundMappings: Record<string, FundQuickbooksMapping>;
    /** Enable multi-campus fund & location mapping */
    enableCampusMapping?: boolean;
    /** Per-campus fund mappings: [campusId]: { [pcoFundId]: FundQuickbooksMapping } */
    campusFundMappings?: Record<string, Record<string, FundQuickbooksMapping>>;
    /** Optional cutoff date (YYYY-MM-DD). Batches before this date are hidden from QuickBooks deposit views */
    cutoffDate?: string;
    /** Stripe online payout deposit cadence (default: 'manual') */
    stripePayoutCadence?: 'daily' | 'weekly' | 'transaction' | 'manual';
    /** Day of the week for weekly Stripe payout grouping (0=Sunday, 1=Monday, ..., 3=Wednesday, ..., 6=Saturday). Default: 3 (Wednesday) */
    stripePayoutDayOfWeek?: number;
    /** Enable email notifications for giving batches */
    emailNotificationsEnabled?: boolean;
    /** Send email when a batch is ready to be synced to QuickBooks (default true if notifications enabled) */
    notifyOnBatchReady?: boolean;
    /** Send email when a batch has been synced to QuickBooks (default true if notifications enabled) */
    notifyOnBatchSynced?: boolean;
    /** Notification recipient type: single/multiple email addresses or a Planning Center People list */
    notificationRecipientType?: 'email' | 'pco_list';
    /** Direct recipient email address(es), comma or semicolon separated */
    notificationEmail?: string;
    /** Planning Center People List ID to notify */
    notificationPcoListId?: string;
    /** Name of the Planning Center People List for display */
    notificationPcoListName?: string;
    updatedAt?: number;
    updatedBy?: string;
}

export interface QuickbooksStatusResponse {
    connected: boolean;
    companyName?: string;
    realmId?: string;
    lastConnected?: string;
    hasMapping: boolean;
    needsReconnect?: boolean;
    errorReason?: string;
}

export interface QuickbooksDepositResult {
    depositId: string;
    docNumber?: string;
    txnDate: string;
    totalAmount: number;
    qboUrl?: string;
    depositBankAccountId?: string;
    depositBankAccountName?: string;
    intuitTid?: string;
    feeExpenseAccountId?: string;
    feeExpenseAccountName?: string;
    feeVendorId?: string;
    feeVendorName?: string;
    netDepositAmount?: number;
}

export interface AttendanceEventSummary {
    id: string;
    name: string;
    startsAt: string;
    guests: number;
    regulars: number;
    volunteers: number;
    headcount: number;
    digitalCheckins: number;
    customHeadcounts: { name: string; total: number }[];
    total: number;
}

export interface CheckInRecord {
    id: string;
    churchId: string;
    personId: string;
    eventId: string;
    date: string;
    createdAt: string;
    checkedInAt: string;
    securityCode?: string;
    kind: 'Regular' | 'Guest' | 'Volunteer';
}

export interface AttendanceRecord {
    id: string;
    churchId: string;
    date: string;
    count: number;          // Grand total: digital check-ins + all headcounts
    guests?: number;        // Standard: Guest headcount
    regulars?: number;      // Standard: Regular headcount
    volunteers?: number;    // Standard: Volunteer headcount
    headcount?: number;     // Legacy / unlabeled manual headcount
    digitalCheckins?: number; // People who actually checked in via PCO Check-Ins app
    customHeadcounts?: { name: string; total: number }[]; // Custom attendance types
    events?: AttendanceEventSummary[];
    campusId?: string | null;
    campusName?: string | null;
}

/** Weather conditions for a specific date and church location */
export interface WeatherRecord {
    id: string;              // `${churchId}_${date}`
    churchId: string;
    date: string;            // YYYY-MM-DD
    // Conditions
    tempHigh: number;        // °F
    tempLow: number;         // °F
    feelsLikeHigh?: number;  // °F
    humidity?: number;       // %
    precipProb: number;      // 0–100%
    precipAmount: number;    // inches
    precipType?: string;     // 'rain' | 'snow' | 'ice' | null
    snowDepth?: number;      // inches
    windSpeed?: number;      // mph
    windGust?: number;       // mph
    visibility?: number;     // miles
    cloudCover?: number;     // %
    uvIndex?: number;
    conditions: string;      // "Clear", "Rain", "Snow", etc.
    icon?: string;           // Visual Crossing icon key
    // Metadata
    source: 'visual_crossing';
    fetchedAt: number;       // epoch ms
}

/** Attendance record enriched with weather correlation data */
export interface AttendanceWeatherCorrelation {
    date: string;
    attendance: number;
    weather: WeatherRecord | null;
}

/** Predicted attendance output */
export interface AttendancePrediction {
    date: string;
    predictedAttendance: number;
    confidenceRange: { low: number; high: number };
    weatherForecast: WeatherRecord | null;
    factors: string[];       // e.g., ["Rain expected (-12%)", "Holiday weekend (-8%)"]
}

export interface GivingRecord {
    id: string;
    churchId: string;
    month: string;
    amount: number;
    donors: number;
}

export interface SystemSettings {
    apiBaseUrl?: string;
    youtubeApiKey?: string;
    pcoClientId?: string;
    pcoClientSecret?: string;
    googleMapsApiKey?: string;
    censusApiKey?: string;
    stripePublishableKey?: string;
    stripeSecretKey?: string;
    stripeWebhookSecret?: string;
    stripePriceIds?: { starter?: string, growth?: string, kingdom?: string, voiceAddon?: string };
    voiceOutboundCostUsd?: number;
    voiceInboundCostUsd?: number;
    // -- Apple PushKit / VoIP Push Credentials (for iOS CallKit background ringing) --
    apnsKeyId?: string;
    apnsTeamId?: string;
    apnsAuthKey?: string;
    iosBundleId?: string;
    enabledModules?: { pastoral: boolean, people: boolean, groups: boolean, services: boolean, giving: boolean, metrics: boolean, communication: boolean };
    allowSignups?: boolean;
    scheduledSyncTime?: string;
    // AI Features
    geminiApiKey?: string;
    // Email Delivery — provider-agnostic fields
    /** Which email provider is active. Defaults to 'sendgrid' if not set. Change this flag
     *  in Firestore (system/settings.emailProvider) to switch providers live without a deploy. */
    emailProvider?: 'sendgrid' | 'postmark';
    // SendGrid Email Delivery
    sendGridApiKey?: string;
    sendGridFromEmail?: string; // Must be a verified sender in SendGrid (e.g. hello@mychurch.org)
    sendGridFromName?: string;  // Default "From Name" if campaign doesn't specify one
    // Postmark Email Delivery
    /** Postmark Account API token — used for Server provisioning and domain management.
     *  Find in postmarkapp.com → Account → API Tokens. NOT the server token. */
    postmarkApiKey?: string;
    /** Default From email when sending via Postmark (must be on a verified domain or the shared domain). */
    postmarkFromEmail?: string;
    /** Default From name when sending via Postmark. */
    postmarkFromName?: string;
    // -- SignalWire SMS ---------------------------------------------------------
    /** SignalWire Project ID (UUID) � from Dashboard ? API ? API Tokens */
    signalwireProjectId?: string;
    /** SignalWire API Token � from Dashboard ? API ? API Tokens */
    signalwireApiToken?: string;
    /** SignalWire Space URL, e.g. "barnabassoftware.signalwire.com" */
    signalwireSpaceUrl?: string;
    /**
     * Base URL where the backend is reachable for SignalWire webhook callbacks.
     * Defaults to apiBaseUrl.  Example: https://api.pastoralcare.barnabassoftware.com
     */
    smsWebhookBaseUrl?: string;
    /** Cost per outbound SMS segment in USD (SignalWire base + carrier surcharge, default 0.0079) */
    smsSegmentCostUsd?: number;
    /** Cost per outbound SMS segment in USD (SignalWire base + carrier surcharge, default 0.0079) */
    smsOutboundCostUsd?: number;
    /** Cost per inbound SMS segment in USD (SignalWire base + carrier surcharge, default 0.00715) */
    smsInboundCostUsd?: number;
    /** Cost per outbound MMS in USD (SignalWire base + carrier surcharge, default 0.0280) */
    smsMmsSegmentCostUsd?: number;
    /** Cost per outbound MMS in USD (SignalWire base + carrier surcharge, default 0.0280) */
    mmsOutboundCostUsd?: number;
    /** Cost per inbound MMS in USD (SignalWire base + carrier surcharge, default 0.0150) */
    mmsInboundCostUsd?: number;
    /** Customer markup percentage over SignalWire cost (default 20 for +20%) */
    smsMarkupPercent?: number;
    /** Customer price per started 1,000-email block in USD (default 3.00) */
    emailBlockPriceUsd?: number;
    /**
     * SignalWire Webhook Signing Key � from Dashboard ? API ? API Credentials ? Signing Key.
     * Used to verify the HMAC-SHA256 signature on all inbound webhook requests.
     */
    signalwireSigningKey?: string;
    /**
     * 10DLC Campaign ID (TCR) � from SignalWire Dashboard ? Messaging Campaigns.
     * Newly provisioned church numbers are auto-assigned to this campaign for carrier approval.
     */
    signalwireCampaignId?: string;
    /**
     * Name of the Planning Center note category to use when logging sent messages.
     * Must exactly match a category created in PCO: People → Note Categories.
     * Leave blank to write uncategorized notes.
     */
    pcoNoteCategory?: string;
    // -- Weather (Visual Crossing) -----------------------------------------------
    /** Visual Crossing Weather API key — used for attendance prediction feature */
    weatherApiKey?: string;
    // -- Canva Integration -------------------------------------------------------
    /** Canva Connect API Client ID — from developers.canva.com */
    canvaClientId?: string;
    /** Canva Connect API Client Secret — from developers.canva.com */
    canvaClientSecret?: string;
    // -- QuickBooks Online Integration ------------------------------------------
    /** QuickBooks OAuth Client ID — from developer.intuit.com */
    quickbooksClientId?: string;
    /** QuickBooks OAuth Client Secret — from developer.intuit.com */
    quickbooksClientSecret?: string;
    /** QuickBooks Environment ('sandbox' | 'production') */
    quickbooksEnvironment?: 'sandbox' | 'production';
    /** Custom OAuth Redirect URI (defaults to /api/quickbooks/callback) */
    quickbooksRedirectUri?: string;
    // -- AI Church Website Builder (Website Studio) -----------------------------
    /** Cloudflare API Token (Zone -> SSL & Certificates: Edit, Cache Purge: Purge, Zone: Read) */
    cloudflareApiToken?: string;
    /** Cloudflare Zone ID for the SaaS base domain (e.g. barnabassites.com) */
    cloudflareZoneId?: string;
    /** Base domain for instant tenant subdomains (default: barnabassites.com) */
    siteSubdomainBase?: string;
    /** Fallback Origin CNAME target shown to churches (default: sites.<siteSubdomainBase>) */
    siteCnameTarget?: string;
    /** Cloud Run base URL for the dedicated multi-tenant public website renderer (church-sites) */
    churchSitesRendererUrl?: string;
    /** Cloud Run base URL for the isolated Playwright Chromium crawler worker (site-scanner-worker) */
    siteScannerWorkerUrl?: string;
    /** Shared secret sent as X-Scanner-Secret header when calling site-scanner-worker */
    siteScannerWorkerSecret?: string;
}

export interface TemplateSettings {
    primaryColor: string;
    textColor?: string;
    backgroundColor?: string;
    canvasColor?: string;
    linkColor?: string;
    fontFamily?: string;
    font?: string;
    /** 'cards' = Butter-style stacked white rounded cards on a soft canvas; 'flat' = classic single white sheet */
    cardStyle?: 'cards' | 'flat';
    /** 'minimal' = small circular logo + church name; 'centered' = centered logo; 'banner' = primary-colored header bar */
    headerStyle?: 'minimal' | 'centered' | 'banner';
    /** Optional church name override shown in minimal/banner email headers */
    churchName?: string;
    /** Optional physical church address shown in email footer */
    churchAddress?: string;
    header?: string;
    headerText?: string;
    footer?: string;
    footerText?: string;
    // Church logo (shown in email header)
    /** Whether to display the church logo in the email header. Defaults to true when logoUrl is present. */
    showLogo?: boolean;
    /** Per-campaign logo URL override. Falls back to Church.logoUrl when not set. */
    logoUrl?: string;
    // Social media
    showSocialLinks?: boolean;
    facebookUrl?: string;
    youtubeUrl?: string;
    instagramUrl?: string;
    twitterUrl?: string;
}

/** Tracks an individual who unsubscribed from a church's email list. */
export interface EmailUnsubscribe {
    id: string;           // `{churchId}_{base64sender}_{base64email}` or legacy `{churchId}_{base64email}`
    churchId: string;
    email: string;        // stored lowercase
    senderEmail?: string; // specific sender address (e.g. pastor@grace.org), or '*' / undefined for all
    senderName?: string;  // display name of sender at time of unsubscribe
    unsubscribedAt: number; // epoch ms
    campaignId?: string;
    campaignName?: string;
    reason?: 'user_action' | 'hard_bounce' | 'spam_complaint' | 'manual' | string;
    detail?: string;
    source?: string;
}

/** Tracks a subscriber who joined a church's newsletter or email list. */
export interface NewsletterSubscriber {
    id: string;
    churchId: string;
    widgetId?: string;
    widgetName?: string;
    email: string;
    firstName?: string;
    lastName?: string;
    name?: string;
    phone?: string;
    pcoPersonId?: string | null;
    isNewPcoPerson?: boolean;
    subscribedAt: number;
    unsubscribedAt?: number | null;
    senders?: string[];   // Array of sender email addresses subscribed to
    status: 'active' | 'unsubscribed';
    source?: 'landing_page' | 'widget' | 'manual' | 'qr_code' | 'pco' | string;
    notes?: string;
    submittedData?: Record<string, any>;
    actionsExecuted?: {
        pcoSynced?: boolean;
        workflowEnrolled?: boolean;
        welcomeEmailSent?: boolean;
        staffNotified?: boolean;
        error?: string | null;
    };
}

export interface PcoList {
    id: string;
    name: string;
    totalPeople: number;
    status: string;
}

export type EmailCampaignStatus = 'draft' | 'scheduled' | 'sent' | 'failed';

export interface EmailAbTestVariant {
    id: string; // 'variant_a', 'variant_b', etc.
    subject: string;
    style?: string; // 'curiosity' | 'direct' | 'urgent' | 'benefit' | string
    sentCount?: number;
    openCount?: number;
    clickCount?: number;
    uniqueClickCount?: number;
    clickRate?: number; // uniqueClickCount / (sentCount || 1)
}

export interface EmailAbTestConfig {
    enabled: boolean;
    variants: EmailAbTestVariant[];
    testPercent: number; // default 20
    waitMinutes: number; // default 240 (4 hours)
    winnerMetric: 'click_rate';
    status: 'pending' | 'testing' | 'winner_selected' | 'completed' | 'cancelled';
    winnerVariantId?: string;
    phase1SentAt?: number | null;
    phase2SentAt?: number | null;
    totalRecipients?: number;
    testRecipientCount?: number;
    remainingRecipientCount?: number;
    remainingRecipientEmails?: string[];
}

export interface EmailCampaign {
    id: string;
    churchId: string;
    name: string;
    status: EmailCampaignStatus;
    // Recipients
    toListId?: string;
    toListName?: string;
    toGroupId?: string;   // PCO Group ID (alternative to toListId)
    toGroupName?: string; // PCO Group display name
    // Sender
    fromName?: string;
    fromEmail?: string;
    replyTo?: string;
    // Content
    subject?: string;
    /** Inbox preheader / preview text displayed next to the subject line in email clients */
    previewText?: string;
    blocks?: any[];
    contentType?: 'blocks' | 'text' | 'html';
    content?: string;
    templateSettings?: TemplateSettings;
    // A/B Subject-Line Testing
    abTest?: EmailAbTestConfig;
    // Scheduling
    sendAt?: string | null;         // ISO string display value set by UI
    scheduledAt?: number | null;    // Epoch ms  authoritative trigger for the scheduler
    sentAt?: number | null;
    recurringFrequency?: 'daily' | 'weekly' | 'monthly' | null;
    lastSentAt?: number | null;
    sentHistory?: { sentAt: number; recipientCount: number }[];
    // Analytics refresh tracking
    analyticsRefreshedAt?: number | null;
    // Retry logic
    retryCount?: number;            // How many send attempts have been made
    lastError?: string | null;      // Last failure message (shown in UI)
    // Public Newsletter Archive
    /** When true, sent campaign appears in the church's public Newsletter Archive */
    publishToArchive?: boolean;
    // Metadata
    createdAt: number;
    updatedAt: number;
}

/** Reusable church-scoped email template saved by staff in `email_templates`. */
export interface SavedEmailTemplate {
    id: string;
    churchId: string;
    name: string;
    category?: string;
    description?: string;
    subject?: string;
    previewText?: string;
    blocks?: any[];
    contentType?: 'blocks' | 'text' | 'html';
    content?: string;
    templateSettings?: TemplateSettings;
    createdBy?: string;
    createdAt: number;
    updatedAt: number;
}

export interface Ministry {
    id: string;
    churchId: string;
    name: string;
    isActive: boolean;
}

export interface MetricDefinition {
    id: string;
    churchId: string;
    ministryId: string;
    name: string;
    type: 'number' | 'currency';
    isActive: boolean;
}

export interface MetricEntry {
    id: string;
    churchId: string;
    date: string;
    ministryId: string;
    values: Record<string, number>;
    updatedAt: number;
    updatedBy: string;
}

export interface LogEntry {
    id: string;
    churchId: string;
    timestamp: number;
    level: 'info' | 'warn' | 'error';
    /** Which subsystem generated this log: sync, webhook, proxy, auth, app, system, forms, quickbooks */
    source?: 'sync' | 'webhook' | 'proxy' | 'auth' | 'app' | 'system' | 'forms' | 'quickbooks';
    message: string;
    /** JSON-serialized context object for quick display */
    details?: string;
    /** Structured metadata for programmatic filtering (e.g. { endpoint, statusCode, retryCount }) */
    context?: Record<string, any>;
}

export interface GlobalStats {
    churchId: string;
    updatedAt: number;
    metrics: { 
        avgWeeklyGiving: number; 
        avgHouseholdSize: number; 
        avgGroupAttendance: number; 
        maleFemaleRatio: number; 
        serviceTeamSize: number; 
        ageDistribution: Record<string, number>;
        avgGiftByAge: Record<string, number>;
    };
}

export type AggregatedChurchStats = GlobalStats;

export interface WidgetDefinition {
    id: string;
    label: string;
    icon: string;
    /**
     * Layout width in the shared 4-column widget grid.
     * sm = 1 col, md/lg = 2 cols, full = 4 cols. Defaults to `md` when omitted.
     */
    size?: 'sm' | 'md' | 'lg' | 'full';
    /** One-line explanation shown in the welcome modal and Customize Layout drawer. */
    description?: string;
}

export interface CareFollowUpLog {
    /** `${churchId}_${personId}` */
    id: string;
    churchId: string;
    personId: string;
    /** Epoch ms when a message was sent or ✓ was clicked. Null if not yet followed up. */
    followedUpAt: number | null;
    /** Epoch ms when the person was manually dismissed from the widget. */
    dismissedAt: number | null;
    /** Signal type that was active when dismissed — allows re-appearance if signal changes. */
    dismissedSignal: string | null;
}

export interface PastoralNote {

    id: string;
    churchId: string;
    personId: string;
    personName: string;
    authorId: string;
    authorName: string;
    date: string;
    type: 'Visit' | 'Call' | 'Meeting' | 'Note' | 'Crisis' | 'Hospital';
    content: string;
    followUpDate?: string;
    followUpNeeded?: boolean;
    isCompleted: boolean;
    tags?: string[];
    isOutreach?: boolean;
}

export interface PrayerRequest {
    id: string;
    churchId: string;
    personId?: string;
    personName: string;
    request: string;
    date: string;
    status: 'Active' | 'Answered' | 'Archived';
    isPublic: boolean;
    isConfidential?: boolean;
    category?: string;
}

export type ServicesFilter = 'Week' | 'Month' | 'Quarter' | 'Year' | 'Next Week' | 'Next Month';
export type GivingFilter = 'Week' | 'This Week' | 'Last Week' | 'Month' | 'This Month' | 'Last Month' | 'Quarter' | 'This Quarter' | 'Year' | 'This Year' | 'Custom';

export interface AggregatedGivingMetric {
    churchId: string;
    month: string; // YYYY_MM format
    totalAmount: number;
    donationCount: number;
    funds: Record<string, number>;
    lastUpdated?: any;
}

/** Synced from PCO Registrations /v2/events */
export interface PcoRegistrationEvent {
    id: string;                    // `${churchId}_${pcoEventId}`
    pcoId: string;                 // raw PCO event ID
    churchId: string;
    name: string;
    description?: string | null;   // HTML description
    logoUrl?: string | null;
    publicUrl?: string | null;
    visibility?: string | null;    // 'public' | 'private' | 'link_only'
    registrationType?: string | null; // 'detailed' | 'simple'
    // Dates
    startsAt?: string | null;      // ISO  first event date
    endsAt?: string | null;
    openAt?: string | null;        // when registration opens
    closeAt?: string | null;       // when registration closes
    // Counts
    signupCount: number;           // confirmed attendee count (active_attendees_count)
    signupLimit?: number | null;
    openSignup: boolean;
    // Aggregated signup data (populated from /registrations sub-resource)
    totalRegistrations?: number;   // distinct registrations (checkouts)
    totalAttendees?: number;       // total attendee records
    waitlistedCount?: number;
    canceledCount?: number;
    // Campus
    campusId?: string | null;
    campusName?: string | null;
    // Sync metadata
    lastSynced: number;
}

/** A single attendee record for a Registration event (from /events/{id}/registrations?include=attendees) */
export interface PcoRegistrationAttendee {
    id: string;                    // `${churchId}_${pcoAttendeeId}`
    pcoId: string;
    churchId: string;
    eventId: string;               // ref to PcoRegistrationEvent.id
    pcoEventId: string;            // raw PCO event ID
    registrationId?: string | null; // PCO registration (checkout) ID
    // Person details
    name: string;
    status: string;                // 'confirmed' | 'waitlisted' | 'canceled'
    isWaitlisted: boolean;
    isCanceled: boolean;
    attendeeTypeName?: string | null; // e.g. 'Adult', 'Child', 'Volunteer'
    // Linked PCO Person
    personId?: string | null;      // PCO People person ID
    // Emergency contact (if collected)
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    // Financial
    totalCostCents?: number | null;
    balanceDueCents?: number | null;
    // Metadata
    createdAt?: string | null;
    lastSynced: number;
}

/** Core Campus from PCO People /v2/campuses */
export interface PcoCampus {
    id: string;                    // `${churchId}_${pcoCampusId}`
    pcoId: string;
    churchId: string;
    name: string;
    active: boolean;
    createdAt?: string | null;
    updatedAt?: string | null;
    lastSynced: number;
}

/** Campus from PCO Registrations /v2/campuses */
export interface PcoRegistrationCampus {
    id: string;                    // `${churchId}_${pcoCampusId}`
    pcoId: string;
    churchId: string;
    name: string;
    createdAt?: string | null;
    updatedAt?: string | null;
    lastSynced: number;
}

// --- Poll Module --------------------------------------------------------------

export type PollQuestionType = 'single_choice' | 'multiple_choice' | 'text' | 'rating' | 'yes_no' | 'thumbs_up_down';

export interface PollQuestion {
    id: string;
    type: PollQuestionType;
    text: string;
    required: boolean;
    /** Answer choices  used for single_choice and multiple_choice */
    options?: string[];
    /** Maximum value for rating questions (e.g. 5 or 10) */
    ratingMax?: number;
    /** Display order (0-based index) */
    order: number;
    /** Optional image attached to the question */
    imageUrl?: string;
}

export type PollStatus = 'draft' | 'active' | 'closed';

export interface Poll {
    id: string;
    churchId: string;
    title: string;
    description?: string;
    /** Optional banner/header image for the poll */
    imageUrl?: string;
    status: PollStatus;
    questions: PollQuestion[];
    /** If false, the session token check is skipped (open responses) */
    allowMultipleSubmissions: boolean;
    /** Prompt respondent for their name */
    requireName: boolean;
    /** Prompt respondent for their email address */
    requireEmail: boolean;
    /** Show aggregated results to the respondent after submitting */
    showResultsToRespondents: boolean;
    /** Optional epoch ms timestamp at which the poll auto-closes */
    closesAt?: number | null;
    /** Denormalized total response count  incremented on each submission */
    totalResponses: number;
    createdAt: number;
    updatedAt: number;
    createdBy: string;

    // --- Live Projector Display ---------------------------------------------
    /**
     * Index (0-based) of the question currently displayed on the live projector.
     * Admin can advance this via the projector control overlay.
     * A value of -1 hides all questions (e.g. title screen or end screen).
     */
    activeQuestionIndex?: number;

    // --- SMS Text-to-Vote --------------------------------------------------
    /** When true, respondents can text a number (1, 2, 3�) to vote on the first choice question */
    smsVotingEnabled?: boolean;
    /**
     * Optional SMS keyword to activate this poll's text-to-vote mode.
     * When someone texts this keyword, they receive a numbered prompt.
     * Must be uppercase with no spaces (e.g. "VOTE", "SURVEY").
     */
    smsVoteKeyword?: string;
    /**
     * The Twilio E.164 phone number displayed for SMS text-to-vote.
     * Populated from the church's smsSettings when smsVotingEnabled is turned on.
     */
    smsVoteNumber?: string;
}

export interface PollResponse {
    id: string;
    pollId: string;
    churchId: string;
    respondentName?: string;
    respondentEmail?: string;
    /** Map of PollQuestion.id ? answer value or array of values */
    answers: Record<string, string | string[]>;
    submittedAt: number;
    /** Random token generated client-side; stored in localStorage to surface to admin */
    sessionToken: string;
}

export interface RiskChangeRecord {
    id: string;             // e.g. `${churchId}_${personId}_${timestamp}`
    churchId: string;
    personId: string;
    personName: string;
    date: string;           // ISO date string
    oldCategory: string;    // 'Healthy' | 'At Risk' | 'Disconnected'
    newCategory: string;
    oldScore?: number;
    newScore?: number;
    reasons?: string[];
    timestamp: number;
}

export interface StatusChangeRecord {
    id: string;             // e.g. `${churchId}_${personId}_${timestamp}`
    churchId: string;
    personId: string;
    personName: string;
    date: string;           // ISO date string
    type: 'status' | 'membership';
    oldValue: string | null;
    newValue: string | null;
    timestamp: number;
}

export type MembershipTimeFilter = '3m' | '6m' | '1y' | '3y' | 'all';

export interface MembershipMonthlyPoint {
    month: string;           // e.g. 'Jan 2026'
    isoMonth: string;        // e.g. '2026-01'
    totalMembers: number;    // Cumulative active members at end of month
    joined: number;          // Added in that month
    departed: number;        // Departed/transitioned away in that month
    netChange: number;       // joined - departed
}

export interface MembershipTransitionItem {
    id: string;
    personId: string;
    personName: string;
    date: string;
    type: 'joined' | 'departed' | 'status_change';
    oldValue: string | null;
    newValue: string | null;
    timestamp: number;
}

export interface MembershipTransitionBreakdown {
    name: string;
    count: number;
    type: 'inflow' | 'outflow' | 'internal';
}

export interface MembershipHistoryData {
    timeFilter: MembershipTimeFilter;
    chartPoints: MembershipMonthlyPoint[];
    stats: {
        currentMembers: number;
        joinedInPeriod: number;
        departedInPeriod: number;
        netGrowthInPeriod: number;
        netGrowthRatePercent: number;
        retentionRatePercent: number;
    };
    breakdowns: MembershipTransitionBreakdown[];
    transitions: MembershipTransitionItem[];
}

// --- Notes Module ---------------------------------------------------------------

export type NoteStatus = 'draft' | 'published';

export interface ChurchNote {
    id: string;
    churchId: string;
    title: string;
    /** HTML or plain-text content */
    content: string;
    authorId: string;
    authorName: string;
    status: NoteStatus;
    createdAt: number;
    updatedAt: number;
}

// --- SMS / Messaging Module ---------------------------------------------------

export interface ServicesReminderSchedule {
    daysBefore: number;
    messageTemplate: string;
}

export interface EscalationContact {
    name: string;
    phone: string; // E.164 or raw digits
}

export interface EscalationRule {
    daysBefore: number;
    messageTemplate: string;
    contacts: EscalationContact[];
}

export interface SmsServicesReminders {
    enabled: boolean;
    remindOnlyUnconfirmed: boolean;
    leaderReminderEnabled: boolean;
    leaderDaysBefore: number;
    leaderMessageTemplate: string;
    memberReminderEnabled: boolean;
    memberDaysBefore: number;
    memberMessageTemplate: string;
    
    leaderReminders?: ServicesReminderSchedule[];
    memberReminders?: ServicesReminderSchedule[];
    
    // Scheduling Reminder for Leaders (remind leader to schedule the team in advance)
    leaderSchedulingReminderEnabled?: boolean;
    leaderSchedulingReminders?: ServicesReminderSchedule[];
    leaderSchedulingReminderTemplate?: string; // legacy single template fallback

    // Escalation Contacts for Understaffed Teams
    escalationEnabled?: boolean;
    escalationRules?: EscalationRule[];

    // Warnings for Leaders
    leaderWarningUnderstaffedEnabled?: boolean;
    leaderWarningUnderstaffedTemplate?: string;
    
    leaderWarningOverScheduledEnabled?: boolean;
    leaderWarningOverScheduledThreshold?: number; // e.g. scheduled more than X times in 30 days
    leaderWarningOverScheduledTemplate?: string;
}

export interface SmsSettings {
    /** Automated reminders for upcoming service plans */
    servicesReminders?: SmsServicesReminders;
    /** Whether SMS module is enabled for this tenant */
    smsEnabled?: boolean;
    /** E.164 phone number assigned to this church, e.g. +15551234567 */
    smsPhoneNumber?: string;
    /** SignalWire Phone Number SID */
    smsPhoneSid?: string;

    // -- Opt-Out / Sender ID Settings ------------------------------------------
    /** Display name used as sender context in message headers */
    senderName?: string;
    /** Custom opt-out reply (STOP keyword auto-response). If blank, provider default is used. */
    optOutMessage?: string;
    /** Custom opt-in / double-opt-in reply (START keyword) */
    optInMessage?: string;
    /** Custom help reply (HELP keyword) */
    helpMessage?: string;
    /**
     * TCPA opt-in compliance message sent automatically after the very first outbound SMS
     * to any phone number for this church. Fires once per phone+church pair (tracked via
     * the smsOptInConfirmations Firestore collection). Leave blank to disable.
     * Example: "You'll now receive communications from Grace Church (frequency varies).
     * Msg & data rates may apply. Reply STOP to cancel or HELP for help."
     */
    firstMessageConfirmation?: string;
    /** Whether to prepend the church name to every outbound message */
    prefixMessagesWithName?: boolean;
    /** Footer text appended to every outbound SMS (e.g. "Reply STOP to unsubscribe") */
    messageFooter?: string;
    /** Whether the SMS AI Agent is enabled for this tenant */
    smsAgentEnabled?: boolean;
    /** Whether the SMS sending hours restriction is enabled */
    smsHoursEnabled?: boolean;
    /** The start of allowed sending hours, e.g. "09:00" */
    smsHoursStart?: string;
    /** The end of allowed sending hours, e.g. "21:00" */
    smsHoursEnd?: string;
    /** The timezone for the allowed sending hours, e.g. "America/New_York" */
    smsHoursTimeZone?: string;
    
    // -- Executive AI Auto-Responder -------------------------------------------
    /** Whether the Executive AI Auto-Responder is enabled */
    executiveAiAgentEnabled?: boolean;
    /** The keyword required at the beginning of the SMS to trigger the Executive AI. Default: "AI Agent" */
    executiveAiAgentKeyword?: string;
    /** PCO List ID for the Executive AI Auto-Responder. Only members of this list can use it. */
    executiveAiAgentListId?: string;
    /** Display name of the selected PCO list */
    executiveAiAgentListName?: string;

    // -- Prayer Request Detection (NLP) ----------------------------------------
    /**
     * When true, inbound messages are scanned for natural-language prayer request
     * patterns. Matching conversations are automatically tagged "Needs Prayer".
     */
    prayerDetectionEnabled?: boolean;
    /**
     * The clarifying reply sent when a *generic* prayer ask is detected
     * (e.g. "Will you pray for me?"). Defaults to "What would you like prayer for?"
     */
    prayerClarifyingReply?: string;

    // -- Terms of Service acceptance -------------------------------------------
    /** Epoch ms when an admin accepted the SMS Terms of Service and Privacy Policy */
    termsAcceptedAt?: number;
    /** User ID of the admin who accepted the terms */
    termsAcceptedByUserId?: string;

    // -- 10DLC Brand Registration (per-tenant) ----------------------------------
    /** TCR Brand UUID returned by SignalWire after POST /brands */
    brandId?: string;
    /** Current brand approval status */
    brandStatus?: 'pending' | 'approved' | 'failed';
    /** Legal organization name submitted for brand registration */
    brandLegalName?: string;
    /** EIN / Tax ID */
    brandEin?: string;
    /** Legal entity type */
    brandLegalEntityType?: 'private' | 'public' | 'non_profit' | 'government' | 'sole_proprietor';
    /** Contact email address for the brand */
    brandContactEmail?: string;
    /** Contact phone number for the brand */
    brandContactPhone?: string;
    /** Church website URL */
    brandWebsite?: string;
    /** Street address */
    brandAddress?: string;
    brandCity?: string;
    brandState?: string;
    brandZip?: string;
    /** Epoch ms when brand was submitted to TCR */
    brandSubmittedAt?: number;

    // -- 10DLC Campaign Registration (per-tenant) -------------------------------
    /** TCR Campaign UUID returned by SignalWire after POST /brands/:id/campaigns */
    campaignId?: string;
    /** Current campaign approval status */
    campaignStatus?: 'pending' | 'approved' | 'failed';
    /** TCR use-case code, e.g. 'MIXED', 'CUSTOMER_CARE', '2FA' */
    campaignUsecase?: string;
    /** Sub use cases (required if usecase is MIXED or LOW_VOLUME) */
    campaignSubUsecases?: string[];
    /** Campaign description submitted to TCR */
    campaignDescription?: string;
    /** Sample message 1 */
    campaignSample1?: string;
    /** Sample message 2 */
    campaignSample2?: string;
    /** How subscribers opt-in (required by TCR) */
    campaignMessageFlow?: string;
    /** Epoch ms when campaign was submitted */
    campaignSubmittedAt?: number;


}

// ─── Port-In Request ──────────────────────────────────────────────────────────
/** Firestore document shape for a number porting request (`portingRequests` collection) */
export interface PortingRequest {
    id: string;
    churchId: string;
    submittedByUserId: string;
    submittedByName: string;
    submittedAt: number;                   // epoch ms
    status: 'pending' | 'in_review' | 'approved' | 'rejected';

    // Step 1 — Contact & Numbers
    contactName: string;
    contactEmail: string;
    numbersToPort: string;                 // raw textarea; one per line or comma-separated
    servicesToPort: 'voice_and_messaging' | 'messaging_only' | 'voice_only';

    // Step 2 — Current Provider
    providerName: string;
    providerAccountNumber: string;         // or 'N/A'
    accountType: 'Business' | 'Residential';
    campaignId: string;                    // 10DLC Campaign ID or 'N/A'

    // Step 3 — Account details on record with current provider
    authorizedName: string;
    billingPhone: string;
    endUserName: string;
    serviceAddress: string;
    pin: string;                           // or 'N/A'

    // Step 4 — Documents & destination
    destinationProjectId: string;          // auto-set from system/settings.signalwireProjectId
    attachmentUrls: string[];              // Firebase Storage download URLs
}

export type SmsDirection = 'inbound' | 'outbound';
export type SmsStatus =
    | 'queued'
    | 'sent'
    | 'delivered'
    | 'failed'
    | 'undelivered'
    | 'received';

export interface SmsMessage {
    id: string;
    conversationId: string;
    churchId: string;
    direction: SmsDirection;
    body: string;
    mediaUrls?: string[];
    status: SmsStatus;
    errorCode?: string | null;
    messageSid?: string | null;
    /** userId of the staff member who sent it (outbound), or null for inbound / auto-reply */
    sentBy?: string | null;
    sentByName?: string | null;
    /** Campaign that triggered this message, if any */
    campaignId?: string | null;
    createdAt: number;          // epoch ms
    deliveredAt?: number | null;
}

export interface SmsConversation {
    id: string;                 // `${churchId}_${e164phone_no_plus}`
    churchId: string;
    /** Linked PCO People person ID, if we found a match by phone */
    personId?: string | null;
    personName?: string | null;
    personAvatar?: string | null;
    /** E.164 phone number of the contact */
    phoneNumber: string;
    lastMessageAt: number;
    lastMessageBody?: string;
    lastMessageDirection?: SmsDirection;
    /** Unread count for inbox badge */
    unreadCount: number;
    /** True if the contact replied STOP or was manually opted out */
    isOptedOut: boolean;
    /** True if this contact's phone number is currently blocked by the church */
    isBlocked?: boolean;
    /** Staff user ID assigned to handle this thread */
    assignedTo?: string | null;
    /** Denormalized display name of the assigned staff user */
    assignedToName?: string | null;
    /** Epoch ms when this thread was last assigned */
    assignedAt?: number | null;
    /** Staff user ID who performed the assignment */
    assignedBy?: string | null;
    tags?: string[];
    /** ID of the TwilioPhoneNumber doc this conversation belongs to */
    twilioNumberId?: string | null;
    /** The Twilio E.164 number that received / will send messages in this thread */
    toPhoneNumber?: string | null;
    /** Named inbox this conversation belongs to (legacy � same value as twilioNumberId) */
    inboxId?: string | null;
    /**
     * Prayer detection follow-up state.
     * Set to 'awaiting_prayer_detail' after the system sends the clarifying reply
     * "What would you like prayer for?" for a generic ask.
     * The next inbound message from this contact will be treated as the prayer detail
     * and will trigger the "Needs Prayer" tag.
     */
    prayerFollowUpState?: 'awaiting_prayer_detail' | null;
}

export type SmsCampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';

export interface SmsCampaign {
    id: string;
    churchId: string;
    name: string;
    status: SmsCampaignStatus;
    channelType?: 'sms' | 'email';
    emailSubject?: string;
    body: string;
    blocks?: any[];
    mediaUrls?: string[];
    attachVcard?: boolean;
    // Recipients  one of listId, groupId, or toPhones
    toListId?: string | null;
    toListName?: string | null;
    toGroupId?: string | null;
    toGroupName?: string | null;
    /** Flat array of E.164 numbers for ad-hoc sends */
    toPhones?: string[];
    /** The Twilio phone number ID to send from */
    twilioNumberId?: string | null;
    // Scheduling
    sendAt?: string | null;       // ISO string for UI display
    scheduledAt?: number | null;  // epoch ms  authoritative trigger for the scheduler
    sentAt?: number | null;
    recurringFrequency?: 'daily' | 'weekly' | 'monthly' | null;
    lastSentAt?: number | null;
    sentHistory?: { sentAt: number; recipientCount: number }[];
    // Sending number override
    /** TwilioPhoneNumber doc ID to use for this campaign. Falls back to the church default number. */
    // Analytics
    recipientCount?: number;
    deliveredCount?: number;
    failedCount?: number;
    optOutCount?: number;
    // Retry
    retryCount?: number;
    lastError?: string | null;
    // Event Registration options
    campaignType?: string;
    pcoSignupId?: string;
    // Metadata
    sentBy?: string | null;
    sentByName?: string | null;
    createdAt: number;
    updatedAt: number;
}

export interface SmsTag {
    id: string;
    churchId: string;
    /** Display name, e.g. "Prayer Request" */
    name: string;
    /** Optional emoji prefix, e.g. "??" */
    emoji?: string;
    /** Color theme for tag chip UI */
    color: 'violet' | 'blue' | 'emerald' | 'amber' | 'red' | 'pink';
    /**
     * Optional auto-reply message sent when this tag is applied to a conversation.
     * Fires on manual tag application from the inbox, or when a keyword's autoTagIds
     * includes this tag's ID. Only fires once per conversation per tag application.
     */
    autoReplyMessage?: string;
    /**
     * When true, incoming SMS messages are scanned for detectionPhrases.
     * If matched, this tag is auto-applied � similar to Prayer Request Detection.
     */
    detectionEnabled?: boolean;
    /**
     * Comma-separated phrases or words to scan for in inbound message bodies.
     * Case-insensitive substring match. e.g. "counseling,mental health,struggling"
     */
    detectionPhrases?: string;
    /**
     * Optional clarifying reply sent when the message matches detectionPhrases
     * but the tag needs follow-up context (like "generic" prayer requests).
     * If set, the conversation enters a follow-up state and the tag is applied
     * on the next inbound reply.
     * Leave blank to apply the tag immediately without sending a reply.
     */
    clarifyingReply?: string;
    /**
     * Restricts auto-detection to specific phone line IDs (TwilioPhoneNumber doc IDs).
     * Empty array or undefined = detection runs on ALL phone numbers for this church.
     * Populated = detection only fires when the inbound message arrives on one of these lines.
     */
    detectionNumberIds?: string[];
    createdAt: number;
}

export type SmsKeywordAction = 'static' | 'registration_events' | 'small_groups' | 'giving_ytd' | 'event_registration';

export interface SmsKeyword {
    id: string;
    churchId: string;
    /** The trigger word (stored uppercase), e.g. "YOUTH" */
    keyword: string;
    /** Auto-reply message body. Acts as a prefix if an actionType is set. */
    replyMessage: string;
    /** Action to take when this keyword matches */
    actionType?: SmsKeywordAction;
    /** Planning Center event registration signup ID for conversational flow */
    pcoSignupId?: string;
    /** Optionally add the replying contact to this PCO list */
    addToListId?: string | null;
    addToListName?: string | null;
    /** The Twilio phone number ID this keyword applies to */
    twilioNumberId?: string | null;
    /** Tag IDs (SmsTag.id) to automatically apply to the conversation when this keyword matches */
    autoTagIds?: string[];
    /**
     * Optional restriction to specific TwilioPhoneNumber doc IDs.
     * Empty / absent = applies to all numbers for the church.
     */
    numberIds?: string[];
    /**
     * Optional: link this keyword to a Poll.
     * When matched, the poll share URL is automatically appended to replyMessage.
     * Stored as the Poll document ID.
     */
    linkedPollId?: string | null;
    linkedPollTitle?: string | null;
    isActive: boolean;
    matchCount: number;
    createdAt: number;
}

/**
 * Tracks a person's subscription to an SMS keyword.
 * Written to Firestore whenever a keyword matches an inbound SMS (or manually by staff).
 * Also used to drive the PCO "Pastoral Care" tab checkbox field.
 *
 * Document ID: `{churchId}_{pcoPersonId}_{keywordId}`
 */
export interface SmsKeywordSubscription {
    id: string;                 // `{churchId}_{personId}_{keywordId}`
    churchId: string;
    personId: string;           // PCO People person ID
    personName?: string | null;
    phoneNumber: string;        // E.164 — the number that originally texted in
    keyword: string;            // Stored uppercase, e.g. "YOUTH"
    keywordId: string;          // smsKeywords Firestore doc ID
    subscribedAt: number;       // epoch ms — first subscription
    source: 'sms_inbound' | 'manual';
}

/**
 * Temporary queue record for keyword matches where the sender's phone number
 * is not yet linked to a PCO person in the local `people` collection.
 * The sync scheduler processes and resolves these after each PCO people sync.
 *
 * Document ID: `{churchId}_{e164phone_no_plus}_{keywordId}`
 */
export interface PendingSmsSubscription {
    id: string;
    churchId: string;
    phoneNumber: string;        // E.164
    keyword: string;
    keywordId: string;
    matchedAt: number;          // epoch ms
}

export interface SmsOptOut {
    id: string;               // `${churchId}_${e164phone_no_plus}`
    churchId: string;
    phoneNumber: string;      // E.164
    optedOutAt: number;
    campaignId?: string | null;
    source: 'STOP_reply' | 'manual' | 'admin';
}

export interface SmsBlockedNumber {
    id: string;               // `${churchId}_${e164phone_no_plus}`
    churchId: string;
    phoneNumber: string;      // E.164
    personName?: string | null;
    reason?: string | null;
    blockedAt: number;
    blockedBy?: string | null;
    blockedByName?: string | null;
    blockedCount?: number;
    lastBlockedAt?: number | null;
}

export interface SmsInbox {
    id: string;
    churchId: string;
    /** Display name, e.g. "Youth Ministry" or "Main Office" */
    name: string;
    assignedUserIds: string[];
    isDefault: boolean;
}

/**
 * A Twilio phone number owned by a church tenant.
 * Stored in the top-level `twilioNumbers` collection (one doc per number).
 * Replaces the single-number pattern in Church.smsSettings.
 */
export interface SmsPhoneNumber {
    id: string;                   // Firestore doc ID (auto)
    churchId: string;
    /** E.164 phone number, e.g. "+15551234567" */
    phoneNumber: string;
    /** Twilio IncomingPhoneNumber SID */
    phoneSid: string;
    /** Admin-assigned label, e.g. "Main Office", "Youth Line" */
    friendlyLabel: string;
    /** True for the number used by campaigns/workflows when no override is set */
    isDefault: boolean;
    smsEnabled: boolean;
    /**
     * IDs of users who can see this inbox.
     * Empty array = visible to all users in the church.
     * Church Admins always bypass this restriction.
     */
    allowedUserIds: string[];
    /** Webhook URL configured on this number in SignalWire */
    webhookUrl?: string;
    /** Sender name prefix shown to recipients */
    senderName?: string;
    /** Campaign assignment status for this number */
    campaignAssigned?: boolean;
    campaignAssignmentStatus?: 'not_configured' | 'pending' | 'approved' | 'error';
    campaignAssignmentOrderId?: string;
    campaignId?: string;
    campaignAssignedAt?: number;
    campaignAssignmentError?: string;
    createdAt: number;
    updatedAt: number;

    // -- Per-number feature permissions ----------------------------------------
    /**
     * Granular access controls for this number's features.
     * Absent = all Messaging users have access (backwards-compatible default).
     * Church Admins always bypass these restrictions.
     */
    permissions?: SmsNumberPermissions;

    smsAgentEnabled?: boolean;
    executiveAiAgentEnabled?: boolean;
    executiveAiAgentKeyword?: string;
    executiveAiAgentListId?: string;
    executiveAiAgentListName?: string;

    // -- Voice Calling (opt-in per number; requires Church.voiceAddOn.enabled) --
    voiceEnabled?: boolean;
    voiceFlowId?: string | null;
    voiceRingTimeoutSec?: number;
    voiceForwardingNumber?: string;
    voicemailEnabled?: boolean;
    voicemailGreetingText?: string;
    recordCalls?: boolean;
}

export interface VoiceCall {
    id: string; // SignalWire CallSid
    churchId: string;
    smsNumberId: string;
    personId?: string | null;
    callerName?: string | null;
    direction: 'inbound' | 'outbound';
    from: string;
    to: string;
    status: 'initiated' | 'ringing' | 'in-progress' | 'completed' | 'busy' | 'no-answer' | 'failed' | 'canceled';
    durationSec?: number;
    recordingUrl?: string | null;
    handledByUserId?: string | null;
    targetUserId?: string | null;
    isVoicemail?: boolean;
    voicemailListenedAt?: number | null;
    voicemailTranscript?: string | null;
    voicemailSummary?: string | null;
    voicemailUrgent?: boolean;
    routingPath?: string[];
    createdAt: number;
    endedAt?: number;
}

export interface VoipDevice {
    id: string;
    platform: 'ios' | 'android';
    voipToken?: string;
    fcmToken?: string;
    churchId: string;
    updatedAt: number;
}

/**
 * Per-number feature-level access control.
 * Each field restricts which user IDs can use that feature on this number.
 * An empty array or absent field means "all users with Messaging role can access".
 */
export interface SmsNumberPermissions {
    /** User IDs who can read and reply to inbox conversations on this number */
    inboxUserIds?: string[];
    /** User IDs who can send broadcast campaigns from this number */
    broadcastUserIds?: string[];
    /** User IDs who can view analytics for this number */
    analyticsUserIds?: string[];
    /** User IDs who can manage keywords tied to this number */
    keywordsUserIds?: string[];
    /** User IDs who can use the AI Agent on this number */
    aiAgentUserIds?: string[];
}

export interface SmsUsageRecord {
    id: string;
    churchId: string;
    campaignId?: string | null;
    conversationId?: string | null;
    toPhone: string;
    fromPhone?: string | null;
    direction?: SmsDirection;
    segments: number;
    isMms: boolean;
    /** SignalWire provider cost in USD (base + carrier surcharge) */
    costUsd: number;
    /** Customer price in USD (costUsd + 20% markup) */
    customerChargeUsd?: number;
    twilioSid: string;
    source?: 'inbox' | 'campaign' | 'workflow' | 'inbound' | 'auto-reply' | 'opt-in';
    createdAt: number;
}

export interface SmsUsageSummary {
    id: string;             // `${churchId}_${YYYY_MM}`
    churchId: string;
    month: string;          // e.g. "2026_04"
    totalMessages: number;
    totalSegments: number;
    totalCostUsd: number;
    lastUpdated: number;
}

// --- SMS AI Agent -----------------------------------------------------------

/**
 * Church-specific knowledge base used to ground the SMS AI Agent.
 * One document per church, stored at smsAgentKnowledge/{churchId}.
 */
export interface SmsAgentKnowledge {
    id: string;           // churchId
    churchId: string;
    /** Physical address of the main campus */
    address?: string;
    /** Service schedule, e.g. "Sundays 9am & 11am, Wednesdays 7pm" */
    serviceTimes?: string;
    /** Lead pastor name and bio snippet */
    pastor?: string;
    /** Ministries offered (prose or bullet list) */
    ministries?: string;
    /** Classes, small groups, discipleship programs */
    classes?: string;
    /** Additional campus or meeting locations */
    locations?: string;
    /** Church website URL */
    website?: string;
    /** Main phone number */
    phone?: string;
    /** Catch-all freeform facts the admin wants the agent to know */
    customFacts?: string;
    updatedAt: number;
    updatedBy: string;
}

/**
 * An AI-suggested reply stored in the
 * smsConversations/{convId}/aiSuggestions sub-collection.
 * Staff can accept (pre-fills compose box) or dismiss.
 */
export interface SmsAiSuggestion {
    id: string;
    conversationId: string;
    churchId: string;
    /** The inbound message ID this suggestion was generated for */
    inboundMessageId: string;
    /** The AI-generated reply body */
    suggestedBody: string;
    /** pending = not yet acted on | accepted = staff sent it | dismissed = staff dismissed */
    status: 'pending' | 'accepted' | 'dismissed';
    createdAt: number;
}

// --- Workflows ---------------------------------------------------------------

/** Channel used for a single workflow step. */
export type WorkflowChannelType = 'sms' | 'mms' | 'email' | 'staff_sms' | 'staff_email';

export interface SmsWorkflowStep {
    id: string;             // uuid
    order: number;
    /** Days to wait after the previous step (0 = send immediately). Only used when scheduleType = 'relative'. */
    delayDays: number;
    /** Hours to wait after the previous step. Only used when scheduleType = 'relative'. */
    delayHours?: number;
    /**
     * Timing mode for this step (default = 'relative').
     * - 'relative'     ? fire delayDays after the previous step completes.
     * - 'day_of_week'  ? fire on the next occurrence of scheduleDayOfWeek after the previous step.
     * - 'day_of_month' ? fire on the next calendar date matching scheduleDayOfMonth.
     */
    scheduleType?: 'relative' | 'day_of_week' | 'day_of_month' | 'specific_date';
    /** 0 = Sunday  6 = Saturday. Used when scheduleType = 'day_of_week'. Default: 1 (Monday). */
    scheduleDayOfWeek?: number;
    /** 131. Used when scheduleType = 'day_of_month'. */
    scheduleDayOfMonth?: number;
    /** YYYY-MM-DD. Used when scheduleType = 'specific_date'. */
    scheduleDate?: string;
    /** Send time in 'HH:MM' 24-hour format. Used for day_of_week, day_of_month, and specific_date modes. Default '09:00'. */
    scheduleTime?: string;
    /** Channel type for this step. Defaults to 'sms'. */
    channelType: WorkflowChannelType;
    // -- SMS / MMS --------------------------------------------------------------
    message: string;
    mediaUrls?: string[];   // MMS attachments
    // -- Email ------------------------------------------------------------------
    emailSubject?: string;
    emailBody?: string;     // HTML or plain text body for the email step
    emailPreviewText?: string;
    emailTemplateId?: string;
    emailTemplateName?: string;
    emailBlocks?: any[];
    emailTemplateSettings?: TemplateSettings;
    // -- Staff Reminder (staff_sms | staff_email) -----------------------------------------
    /** How the staff recipients are resolved. 'individuals' = named list, 'list' = PCO List, 'group' = PCO Group */
    staffTargetType?: 'individuals' | 'list' | 'group';
    /** Explicit staff recipients when staffTargetType = 'individuals' */
    staffRecipients?: { name: string; phone?: string; email?: string }[];
    /** PCO List ID for bulk staff target */
    staffListId?: string | null;
    staffListName?: string | null;
    /** PCO Group ID for bulk staff target */
    staffGroupId?: string | null;
    staffGroupName?: string | null;
}

export type SmsWorkflowTrigger = 'keyword' | 'manual' | 'list_add' | 'birthday' | 'anniversary' | 'event_registration' | 'form_submission';

export interface SmsWorkflow {
    id: string;
    churchId: string;
    name: string;
    description?: string;
    trigger: SmsWorkflowTrigger;
    /** When trigger = 'keyword', the keyword doc id that fires this workflow */
    triggerKeywordId?: string | null;
    triggerKeywordWord?: string | null;
    /** When trigger = 'list_add', the PCO list id */
    triggerListId?: string | null;
    triggerListName?: string | null;
    /** Optional PCO Group id — used by the daily re-sync scanner and manual workflows */
    triggerGroupId?: string | null;
    triggerGroupName?: string | null;
    /** When trigger = 'event_registration', the PCO Signup/Event ID (PcoRegistrationEvent.pcoId) */
    triggerEventId?: string | null;
    triggerEventName?: string | null;
    /** When trigger = 'form_submission', the Barnabas form doc ID (pco_forms) */
    triggerFormId?: string | null;
    triggerFormName?: string | null;
    /** Epoch ms of the last successful PCO list/group re-sync */
    lastListSyncAt?: number | null;
    /**
     * For 'birthday' and 'anniversary' triggers:
     * Number of days BEFORE the event to send Step 1.
     * 0 = send on the event day (default), 7 = send 1 week early, etc.
     */
    triggerDayOffset?: number;
    /** The time of day to trigger the workflow, format HH:MM. Default 09:00 */
    triggerTime?: string;
    /** The specific Twilio number ID to send from. If null, uses the church's default number. */
    twilioNumberId?: string | null;
    /** Legacy flat step array  kept in sync by the editor for the scheduler */
    steps: SmsWorkflowStep[];
    /**
     * New node-based workflow structure used by the editor.
     * Includes Action, Delay, and Branch nodes.
     * When present, takes precedence over `steps` for the UI.
     */
    nodes?: WorkflowNode[];
    isActive: boolean;
    enrolledCount: number;
    completedCount: number;
    createdAt: number;
    updatedAt: number;
    allowReentry?: boolean;
}

export interface SmsWorkflowEnrollment {
    id: string;          // `${workflowId}_${e164phone}`
    churchId: string;
    workflowId: string;
    phoneNumber: string;
    personName?: string | null;
    personEmail?: string | null;
    personId?: string | null;
    currentStep: number;
    nextSendAt: number;  // epoch ms
    completed: boolean;
    enrolledAt: number;
    lastStepSentAt?: number | null;
    enrollSource?: string | null;
    enrollSourceId?: string | null;
    enrollSourceName?: string | null;
    submissionId?: string | null;
    formSummary?: string | null;
}

// --- New Node-Based Workflow Model --------------------------------------------

/**
 * Condition types available in a branch node.
 * The scheduler currently executes the 'then' path by default;
 * full runtime evaluation is a future enhancement.
 */
export type WorkflowBranchConditionType = 'replied' | 'email_opened' | 'tag_applied' | 'custom';

/**
 * An *action* node  sends a message to the contact (or staff).
 * Equivalent to the legacy SmsWorkflowStep but without timing fields
 * (timing lives in a separate DelayNode that precedes this node).
 */
export interface WorkflowActionNode {
    nodeType: 'action';
    id: string;
    order: number;
    channelType: WorkflowChannelType;
    // -- SMS / MMS ----------------------------------------------------------
    message: string;
    mediaUrls?: string[];
    // -- Email --------------------------------------------------------------
    emailSubject?: string;
    emailBody?: string;
    emailPreviewText?: string;
    emailTemplateId?: string;
    emailTemplateName?: string;
    emailBlocks?: any[];
    emailTemplateSettings?: TemplateSettings;
    // -- Staff Reminder -----------------------------------------------------
    staffTargetType?: 'individuals' | 'list' | 'group';
    staffRecipients?: { name: string; phone?: string; email?: string }[];
    staffListId?: string | null;
    staffListName?: string | null;
    staffGroupId?: string | null;
    staffGroupName?: string | null;
}

/**
 * A *delay* node � a pure wait period; no message is sent.
 * Sits in the timeline between action nodes to control timing.
 */
export interface WorkflowDelayNode {
    nodeType: 'delay';
    id: string;
    order: number;
    /** Days to wait in 'relative' mode. */
    delayDays: number;
    /** Hours to wait in 'relative' mode. */
    delayHours?: number;
    scheduleType?: 'relative' | 'day_of_week' | 'day_of_month' | 'specific_date';
    /** 0 = Sunday  6 = Saturday. Used when scheduleType = 'day_of_week'. */
    scheduleDayOfWeek?: number;
    /** 131. Used when scheduleType = 'day_of_month'. */
    scheduleDayOfMonth?: number;
    /** YYYY-MM-DD. Used when scheduleType = 'specific_date'. */
    scheduleDate?: string;
    /** 'HH:MM' 24-hour send time for day_of_week / day_of_month / specific_date modes. */
    scheduleTime?: string;
    // -- Recurrence ---------------------------------------------------------
    /** 'none' = fire once; 'weekly' = repeat on selected days of week; 'monthly' = repeat on selected dates */
    repeatType?: 'none' | 'weekly' | 'monthly';
    /**
     * Days on which the action repeats.
     * For repeatType 'weekly'  : day-of-week values (0�6, Sunday = 0).
     * For repeatType 'monthly' : day-of-month values (1�31).
     * Leave empty for a single-occurrence send.
     */
    repeatDays?: number[];
    /**
     * Optional end date (epoch ms) after which recurrence stops.
     * Undefined / null means repeat indefinitely.
     */
    repeatUntil?: number | null;
    /** Maximum number of times this recurrence fires (overrides repeatUntil if both set). */
    repeatCount?: number | null;
}

/**
 * A *branch* node  evaluates a condition and routes the enrollment
 * to either the `thenNodes` (condition true) or `elseNodes` (condition false) path.
 * Single-level only; no nested branches.
 */
export interface WorkflowBranchNode {
    nodeType: 'branch';
    id: string;
    order: number;
    /** Short label shown in the timeline, e.g. "Did they reply?" */
    conditionLabel?: string;
    conditionType: WorkflowBranchConditionType;
    /** Tag ID when conditionType = 'tag_applied'. */
    conditionTagId?: string | null;
    conditionTagName?: string | null;
    /** Freeform description when conditionType = 'custom'. */
    conditionCustom?: string;
    /** Action nodes executed when the condition is TRUE. */
    thenNodes: WorkflowActionNode[];
    /** Action nodes executed when the condition is FALSE. */
    elseNodes: WorkflowActionNode[];
}

/** Discriminated union of all workflow node types. */
export type WorkflowNode = WorkflowActionNode | WorkflowDelayNode | WorkflowBranchNode;

// --- Multi-Number Support ----------------------------------------------------

/**
 * A Twilio phone number provisioned for a specific church.
 * One church may own multiple numbers (e.g. main line, youth line).
 * Stored in the `twilioNumbers` Firestore collection.
 */
export interface TwilioPhoneNumber {
    id: string;
    churchId: string;
    /** E.164 phone number, e.g. "+16155550100" */
    phoneNumber: string;
    /** Twilio SID for this number */
    phoneSid: string;
    /** Human-friendly label shown in the inbox switcher (e.g. "Main Line", "Youth Ministry") */
    friendlyLabel: string;
    /** Whether this is the church's primary/default number */
    isDefault: boolean;
    /** Whether SMS is enabled for this number */
    smsEnabled: boolean;
    /**
     * User IDs allowed to see and send from this number.
     * Empty array = visible to all users in the church.
     */
    allowedUserIds: string[];
    senderName?: string;
    /** Granular feature-level permissions */
    permissions?: SmsNumberPermissions;
    createdAt: number;
    updatedAt: number;

    smsAgentEnabled?: boolean;
    executiveAiAgentEnabled?: boolean;
    executiveAiAgentKeyword?: string;
    executiveAiAgentListId?: string;
    executiveAiAgentListName?: string;

    // -- Voice Calling (opt-in per number; requires Church.voiceAddOn.enabled) --
    voiceEnabled?: boolean;
    voiceFlowId?: string | null;
    voiceRingTimeoutSec?: number;
    voiceForwardingNumber?: string;
    voicemailEnabled?: boolean;
    voicemailGreetingText?: string;
    recordCalls?: boolean;
}

export interface VoiceCall {
    id: string; // SignalWire CallSid
    churchId: string;
    smsNumberId: string;
    personId?: string | null;
    callerName?: string | null;
    direction: 'inbound' | 'outbound';
    from: string;
    to: string;
    status: 'initiated' | 'ringing' | 'in-progress' | 'completed' | 'busy' | 'no-answer' | 'failed' | 'canceled';
    durationSec?: number;
    recordingUrl?: string | null;
    handledByUserId?: string | null;
    targetUserId?: string | null;
    isVoicemail?: boolean;
    voicemailListenedAt?: number | null;
    voicemailTranscript?: string | null;
    voicemailSummary?: string | null;
    voicemailUrgent?: boolean;
    routingPath?: string[];
    createdAt: number;
    endedAt?: number;
}

export interface VoipDevice {
    id: string;
    platform: 'ios' | 'android';
    voipToken?: string;
    fcmToken?: string;
    churchId: string;
    updatedAt: number;
}

// --- Tenant File Storage (GCS) ---

export interface TenantFile {
    id: string;             // Firestore doc ID
    churchId: string;       // Tenant ID
    uploaderUid: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    publicUrl?: string;     // If publicly accessible
    gcsPath: string;        // e.g. tenants/{churchId}/uploads/{id}
    createdAt: number;
    folder?: string;        // Virtual folder path or name
    tags?: string[];        // Array of organizational tags
    processingStatus?: 'processing' | 'completed' | 'failed';
    // Photo Albums, Calendar Week & Event Tagging
    albumId?: string;
    eventDate?: string;     // YYYY-MM-DD (capture, event, or upload date)
    weekendKey?: string;    // YYYY-MM-DD Sunday starting that calendar week
    eventId?: string;       // Linked PCO Registration / Event ID
    eventName?: string;     // Linked or custom event display name
    caption?: string;
    thumbnailUrl?: string;
    thumbnailGcsPath?: string;
    // Guest Uploads & Approval Queue
    uploadSource?: 'team' | 'guest';
    guestUploaderName?: string;
    guestUploaderEmail?: string;
    approvalStatus?: 'approved' | 'pending' | 'rejected';
    reviewedByUid?: string;
    reviewedAt?: number;
    // AI Visual Search Metadata
    aiDescription?: string;
    aiTags?: string[];
    aiIndexedAt?: number;
}

export interface PhotoAlbum {
    id: string;
    churchId: string;
    title: string;
    description?: string;
    coverFileId?: string;
    coverUrl?: string;
    eventDate: string;      // YYYY-MM-DD
    weekendKey: string;     // YYYY-MM-DD Sunday starting that calendar week
    eventId?: string;
    eventName?: string;
    tags: string[];
    // Team Access
    allowAllTeamUpload: boolean;
    allowedUploaderUserIds?: string[];
    allowedUploaderRoles?: string[];
    // Guest Uploads (QR & Link)
    guestUploadEnabled: boolean;
    guestUploadToken?: string;
    guestUploadExpiresAt?: number;
    guestUploadPrompt?: string;
    requireApproval: boolean;
    // Shareable Public Gallery
    publicGalleryEnabled: boolean;
    publicGalleryToken?: string;
    allowPublicDownloads: boolean;
    // Counts & Audit
    photoCount: number;
    pendingCount: number;
    createdByUid: string;
    createdAt: number;
    updatedAt: number;
}

export interface PhotoSearchResult {
    file: TenantFile;
    score: number;
    matchReason?: string;
    albumTitle?: string;
}

export interface BillingUsage {
    id: string;             // e.g. {churchId}_{YYYY_MM_DD}
    churchId: string;
    date: string;           // YYYY-MM-DD
    storageBytes: number;   // Daily snapshot of storage used
    egressBytes: number;    // Accumulated egress for this day
}

export function hasBroadcastAccess(currentUser: User | undefined, targetId: string, church?: Church): boolean {
    if (!currentUser) return false;
    if (currentUser.roles?.includes('System Administration') || currentUser.roles?.includes('Church Admin')) {
        return true;
    }
    const accessMap = church?.broadcastPermissions?.allowedAccess || {};
    const access = accessMap[targetId];
    if (!access) return false; // Default restricted

    if (access.userIds?.includes(currentUser.id)) return true;
    if (access.roles?.some(r => currentUser.roles?.includes(r as UserRole))) return true;
    
    return false;
}

// --- Cohort Tracking & Retention Curves ---

export interface PcoCheckInRecord {
    id: string; // `${churchId}_${pcoCheckInId}`
    pcoId: string;
    churchId: string;
    personId: string;
    createdAt: string; // YYYY-MM-DD
    campusId?: string | null;
    campusName?: string | null;
}

export interface CohortRetentionPoint {
    monthIndex: number; // 0 = first month, 1 = second month, etc.
    activeCount: number;
    percentage: number;
    monthLabel: string;
}

export interface CohortData {
    cohortName: string; // e.g. "Jan 2026"
    startDate: string; // YYYY-MM
    cohortSize: number;
    retention: CohortRetentionPoint[];
    peopleIds: string[];
}

// ─── Care Contact / Outreach Call Center ──────────────────────────────────────

/**
 * A saved outreach campaign created by an admin.
 * Each session has its own shareable URL and QR code.
 */
export interface OutreachSession {
    id: string;
    churchId: string;
    /** Human-readable campaign name, e.g. "June At-Risk Outreach" */
    name: string;
    /** Filter criteria for which people appear in this session's queue */
    filters: {
        /** Which risk categories to include (empty array = all) */
        riskCategories: ('Healthy' | 'At Risk' | 'Disconnected')[];
        /** Which membership statuses to include (empty array = all) */
        membershipStatuses: string[];
        /** Which group IDs to target for absentees */
        absenteeGroupIds?: string[];
        /** Unix timestamp of the date since which they haven't attended */
        absenteeSince?: number;
    };
    /**
     * Denormalized list of eligible people for this session.
     * Stored in Firestore so unauthenticated volunteers can read it.
     * Sorted: primary (never-contacted) by risk score asc, then by name.
     */
    eligiblePeople?: {
        id: string;
        name: string;
        phone?: string | null;
        email?: string | null;
        riskScore: number;
        riskCategory?: 'Healthy' | 'At Risk' | 'Disconnected';
        membership?: string | null;
        status?: string | null;
    }[];
    /**
     * Phone-number → member-name lookup for all non-inactive church members.
     * Allows unauthenticated volunteer pages to resolve a phone number to a name.
     * Key is the normalised E.164-ish digits string (no formatting).
     */
    memberDirectory?: { phone: string; name: string }[];
    /** Persisted stats snapshot — updated every time a slot outcome is recorded */
    stats?: {
        contactedCount: number;
        noAnswerCount: number;
        pendingCount: number;
        totalEligible: number;
        lastUpdatedAt: number;
    };
    /**
     * Optional custom call script & talking points configured by church admins.
     * Displayed to volunteers on the live Outreach Contact view.
     */
    customScript?: string;
    /** Optional tenant church name for dynamic script template population */
    churchName?: string;
    /**
     * How many contacts to pre-assign to each volunteer at once.
     * Higher = fewer round trips, less responsive queue for other volunteers.
     * Default: 3
     */
    batchSize?: number;
    createdAt: number;
    createdBy: string; // userId
    isActive: boolean;
    /**
     * Set when an admin formally closes the session.
     * A closed session is read-only: the volunteer page shows "This session has ended."
     * and no new slots can be claimed.
     */
    closedAt?: number | null;
    /** userId of the admin who closed the session */
    closedBy?: string | null;
}

/**
 * A single volunteer's contact attempt within an OutreachSession.
 * One slot per (volunteer phone, assigned person) pair.
 */
export interface OutreachSlot {
    id: string;
    sessionId: string;
    churchId: string;
    /** Volunteer's phone number — used as their unique identity within the session */
    volunteerPhone: string;
    /** Resolved name of the volunteer (looked up from church member directory at assignment time) */
    volunteerName?: string | null;
    /** The church member being contacted */
    assignedPersonId: string;
    assignedPersonName: string;
    assignedPersonPhone?: string | null;
    assignedPersonEmail?: string | null;
    assignedPersonRiskCategory?: 'Healthy' | 'At Risk' | 'Disconnected';
    assignedPersonRiskScore?: number | null;
    assignedPersonMembership?: string | null;
    assignedPersonStatus?: string | null;
    assignedAt: number;
    /**
     * pending   = pre-assigned, volunteer has this in their batch
     * contacted = volunteer successfully reached the person
     * no-answer = volunteer could not reach the person (24h cooldown applies)
     * released  = volunteer ended their session before working this slot;
     *             person is returned to the queue immediately
     */
    status: 'pending' | 'contacted' | 'no-answer' | 'released';
    notes: string;
    completedAt?: number | null;
    /**
     * For no-answer slots: timestamp before which this person should NOT
     * be re-assigned to another volunteer (24-hour cooldown).
     */
    noAnswerUntil?: number | null;
    /** Follow-up notes added after the initial contact attempt */
    followUpNotes?: { note: string; addedAt: number }[];
}

// ─── Group Care ───────────────────────────────────────────────────────────────

/**
 * A saved group care campaign created by an admin or group coordinator.
 * Targeted at specific PCO Groups so group leaders can reach out to members.
 */
export interface GroupCareSession {
    id: string;
    churchId: string;
    /** Human-readable campaign name, e.g. "Fall Small Group Check-in" */
    name: string;
    /** Targeted PCO Group IDs */
    groupIds: string[];
    /** Denormalized summary of target groups */
    groupDetails?: { id: string; name: string; leaderIds: string[] }[];
    /**
     * Denormalized list of eligible group members for this session.
     * Stored in Firestore so unauthenticated leaders can read it.
     */
    eligiblePeople?: {
        id: string;
        name: string;
        phone?: string | null;
        email?: string | null;
        groupId: string;
        groupName: string;
        isLeader?: boolean;
    }[];
    /**
     * Phone-number → leader info lookup for group leaders.
     * Key is normalized E.164 digits string.
     */
    leaderDirectory?: { phone: string; name: string; personId: string; groupIds: string[] }[];
    /** Persisted stats snapshot */
    stats?: {
        contactedCount: number;
        noAnswerCount: number;
        pendingCount: number;
        totalEligible: number;
        lastUpdatedAt: number;
    };
    /** Talking points & call script configured by church admin */
    customScript?: string;
    /** How many group members to pre-assign to leader at once (default 3) */
    batchSize?: number;
    createdAt: number;
    createdBy: string;
    isActive: boolean;
    closedAt?: number | null;
    closedBy?: string | null;
}

/**
 * A single group leader's contact attempt within a GroupCareSession.
 */
export interface GroupCareSlot {
    id: string;
    sessionId: string;
    churchId: string;
    groupId: string;
    groupName: string;
    /** Leader's phone number */
    volunteerPhone: string;
    /** Resolved name of the leader */
    volunteerName?: string | null;
    /** The group member being contacted */
    assignedPersonId: string;
    assignedPersonName: string;
    assignedPersonPhone?: string | null;
    assignedPersonEmail?: string | null;
    assignedAt: number;
    /** pending | contacted | no-answer | released */
    status: 'pending' | 'contacted' | 'no-answer' | 'released';
    notes: string;
    completedAt?: number | null;
    noAnswerUntil?: number | null;
    followUpNotes?: { note: string; addedAt: number }[];
}

// ─── Digital Bulletin ──────────────────────────────────────────────────────────

export type BulletinStatus = 'draft' | 'published';

export interface DigitalBulletin {
    id: string;                           // `bulletin_${Date.now()}_${random}`
    churchId: string;
    title: string;                        // e.g. "Sunday Bulletin – July 13, 2026"
    status: BulletinStatus;
    /** Block content — reuses EmailBlock[] from EmailBuilder.
     *  Embedded items use block types: 'embedded_note' | 'embedded_poll' | 'embedded_form'
     *  with content: { itemId: string; title?: string }
     */
    blocks: any[];
    templateSettings?: TemplateSettings;  // same branding controls as EmailCampaign
    /** Which email campaign was used as the starting point (if any) */
    sourceCampaignId?: string | null;
    publishedAt?: number | null;
    createdBy: string;                    // userId
    createdAt: number;
    updatedAt: number;
}

export interface CollapsibleSectionContent {
    title: string;
    subtitle?: string;
    defaultExpanded?: boolean;
    headerBgColor?: string;
    headerTextColor?: string;
    icon?: string;
    blocks: any[];
}

// ─── Spiritual Gifts Test ───────────────────────────────────────────────────

export type SpiritualGiftType = 'Helps' | 'Teaching' | 'Encouragement' | 'Administration' | 'Mercy' | 'Giving';

export interface SpiritualGiftsScore {
    helps: number;
    teaching: number;
    encouragement: number;
    administration: number;
    mercy: number;
    giving: number;
}

export interface GiftsTestResponse {
    id: string;
    churchId: string;
    personId?: string | null;
    personName?: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
    answers: Record<number, number>; // 1-42 question ID -> 1-5 score
    scores: SpiritualGiftsScore;
    primaryGift: SpiritualGiftType;
    secondaryGift: SpiritualGiftType;
    rankedGifts: {
        gift: SpiritualGiftType;
        score: number;
        percentage: number;
    }[];
    submittedAt: number; // epoch ms
    syncedToPco?: boolean;
    syncedNoteId?: string;
}

// ─── Myers-Briggs Type Indicator (MBTI) ─────────────────────────────────────

export interface MbtiDimensionScore {
    eScore: number;
    iScore: number;
    sScore: number;
    nScore: number;
    tScore: number;
    fScore: number;
    jScore: number;
    pScore: number;
}

export interface MbtiTraitPercentages {
    energy: { type: 'E' | 'I'; percent: number; ePercent: number; iPercent: number };
    information: { type: 'S' | 'N'; percent: number; sPercent: number; nPercent: number };
    decisions: { type: 'T' | 'F'; percent: number; tPercent: number; fPercent: number };
    structure: { type: 'J' | 'P'; percent: number; jPercent: number; pPercent: number };
}

export interface MbtiTestResponse {
    id: string;
    churchId: string;
    personId?: string | null;
    personName?: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
    answers: Record<number, number>; // 1-28 question ID -> 1-5 score
    mbtiType: string; // e.g. "ENFJ"
    typeName: string; // e.g. "The Mentor / Protagonist"
    temperament: 'Analyst' | 'Diplomat' | 'Sentinel' | 'Explorer';
    dimensionScores: MbtiDimensionScore;
    traitPercentages: MbtiTraitPercentages;
    submittedAt: number; // epoch ms
    syncedToPco?: boolean;
}

// ─── Faith-Based DISC Personality Assessment Types ───────────────────────────
export interface DiscDimensionScores {
    D: number; // 0-35
    I: number; // 0-35
    S: number; // 0-35
    C: number; // 0-35
}

export interface DiscDimensionPercentages {
    D: number; // 0-100%
    I: number; // 0-100%
    S: number; // 0-100%
    C: number; // 0-100%
}

export interface DiscTestResponse {
    id: string;
    churchId: string;
    personId?: string | null;
    personName?: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
    answers: Record<number, number>; // 1-28 statement ID -> 1-5 score
    styleCode: string; // e.g. "D", "DI", "SC"
    styleName: string; // e.g. "The Bold Pioneer (High Dominance)"
    primaryDimension: 'D' | 'I' | 'S' | 'C';
    secondaryDimension?: 'D' | 'I' | 'S' | 'C';
    scores: DiscDimensionScores;
    percentages: DiscDimensionPercentages;
    submittedAt: number; // epoch ms
    syncedToPco?: boolean;
}

// ─── Church Helper (People Info Update Agent) Types ─────────────────────────
export interface InfoFieldSpec {
    key: string;
    label: string;
    required?: boolean;
    pcoPath?: string;
    fieldType?: 'standard' | 'custom';
    pcoFieldDefId?: string;
}

export interface ChildSessionData {
    pcoPersonId: string;
    personName: string;
    firstName: string;
    remainingFields: string[];
    existingPcoData: Record<string, string>;
    collectedData: Record<string, string>;
    pcoWriteResult?: { success: boolean; errors: string[] } | null;
}

export interface InfoCampaign {
    id: string;
    name: string;
    churchId: string;
    pcoListId: string;
    pcoListName?: string;
    status: 'active' | 'paused' | 'complete' | 'draft';
    targetScope?: 'adults_only' | 'children_only' | 'household_all';
    fieldsToCollect: InfoFieldSpec[];
    childFieldsToCollect?: InfoFieldSpec[];
    fieldBehavior?: 'confirm_all' | 'only_blank';
    mode?: 'conversational' | 'form_link';
    existingFieldValues?: Record<string, Record<string, string>>;
    channels: { sms: boolean; email: boolean; smsNumberId?: string };
    schedule: { startDate?: string; intervalDays: number; maxAttempts: number; sendWindowStart: string; sendWindowEnd: string };
    messaging?: { introMessage?: string };
    stats: { total: number; pending: number; inProgress: number; complete: number; maxAttempts: number };
    createdAt: number;
    completedAt?: number;
}

export interface InfoSession {
    id: string;
    campaignId: string;
    churchId: string;
    pcoPersonId: string;
    personName: string;
    phoneE164?: string | null;
    emailAddress?: string | null;
    status: 'pending' | 'in_progress' | 'complete' | 'max_attempts' | 'failed';
    attemptCount: number;
    lastContactedAt?: number | null;
    nextScheduledAt?: number | null;
    completedAt?: number | null;
    remainingFields: string[];
    existingPcoData?: Record<string, string>;
    collectedData: Record<string, string>;
    children?: ChildSessionData[];
    conversationHistory: { role: string; text: string; channel: string; ts: number }[];
    pcoWriteResult?: { success: boolean; errors: string[] } | null;
}

// ─── Newsletter Widget & Subscription Types ─────────────────────────────────

export type NewsletterFieldType = 'text' | 'email' | 'phone' | 'select' | 'checkbox' | 'date';
export type NewsletterPcoMapping = 'email' | 'firstName' | 'lastName' | 'phone' | 'birthday' | 'customField' | 'note' | 'none';

export interface NewsletterFieldConfig {
    id: string;
    label: string;
    type: NewsletterFieldType;
    required: boolean;
    placeholder?: string;
    options?: string[];
    mapToPco: NewsletterPcoMapping;
    pcoCustomFieldId?: string;
    pcoCustomFieldName?: string;
}

export interface NewsletterActionConfig {
    syncToPco: boolean;
    pcoWorkflowId?: string;
    pcoWorkflowName?: string;
    pcoWorkflowStepId?: string;
    pcoWorkflowStepName?: string;
    pcoGroupId?: string;
    pcoGroupName?: string;
    pcoCustomFieldValues?: Record<string, string>;
    sendWelcomeEmail: boolean;
    welcomeEmailCampaignId?: string;
    welcomeEmailSubject?: string;
    welcomeEmailBody?: string;
    notifyStaff: boolean;
    staffNotificationEmails?: string[];
    staffNotificationPhones?: string[];
}

export interface NewsletterThemeConfig {
    primaryColor: string;
    backgroundColor: string;
    textColor: string;
    borderRadius: number;
    fontFamily: string;
    headline: string;
    description: string;
    buttonText: string;
    successMessage: string;
    redirectUrl?: string;

    // Image & Media customization
    imageUrl?: string;
    imagePosition?: 'top_banner' | 'header_logo' | 'left_side';
    imageAlt?: string;
    imageHeight?: number;

    // Header & Content styling
    badgeText?: string;
    textAlign?: 'left' | 'center' | 'right';
    cardMaxWidth?: number;

    // Button & Form styling
    buttonTextColor?: string;
    buttonStyle?: 'rounded' | 'pill' | 'square';
    buttonIcon?: string;

    // Trust & Social Proof
    footerNote?: string;
    showSubscriberCount?: boolean;

    // Card Appearance
    borderColor?: string;
    shadowStyle?: 'none' | 'subtle' | 'elevated' | 'glow';
}

export interface NewsletterBubbleConfig {
    enabled: boolean;
    buttonText: string;
    buttonIcon?: string;
    position: 'right' | 'left';
    triggerMode: 'button_only' | 'timed' | 'scroll';
    delaySeconds?: number;
    scrollPercent?: number;
    bubbleBgColor?: string;
    bubbleTextColor?: string;
    pulseAnimation?: boolean;
}

export interface NewsletterWidgetConfig {
    id: string;
    churchId: string;
    name: string;
    displayType: 'inline' | 'popup_bubble' | 'both';
    theme: NewsletterThemeConfig;
    bubbleConfig?: NewsletterBubbleConfig;
    fields: NewsletterFieldConfig[];
    actions: NewsletterActionConfig;
    isActive: boolean;
    createdAt: number;
    updatedAt: number;
}

// ─── Church Voice Profile (AI writer) ───────────────────────────────────────

/** Per-church writing style used by the AI campaign writer. Stored at churchVoice/{churchId}. */
export interface ChurchVoice {
    id: string;                 // churchId
    churchId: string;
    /** Style adjectives, e.g. ["warm", "direct", "playful"] */
    adjectives: string[];
    wordsToUse: string[];
    wordsToAvoid: string[];
    /** Example sign-offs, e.g. "Grace & peace, Pastor Dan" */
    signOffs: string[];
    /** Short sample messages the church likes (max 5) */
    sampleMessages: string[];
    /** Target US reading grade (default 8) */
    targetGrade?: number;
    /** Allow emoji in SMS drafts */
    allowEmoji?: boolean;
    /** Free-form extra guidance */
    notes?: string;
    updatedAt: number;
    updatedBy?: string;
}

// ─── Internal Team Chat & Interactive Widget Collaboration ──────────────────

export type TeamChannelType = 'department' | 'custom_channel' | 'direct' | 'widget_thread';

export type TeamChatArea = 'giving' | 'care' | 'people' | 'groups' | 'services' | 'admin';

export interface TeamChannel {
    id: string;
    churchId: string;
    type: TeamChannelType;
    /** Display name for channels/threads (for 1:1 DMs, dynamically resolves the other participant's name) */
    name?: string;
    description?: string;
    icon?: string;
    /** If set, ONLY users who pass canReadArea(user, requiredArea) can see or access this channel */
    requiredArea?: TeamChatArea;
    /** Explicit participant User IDs (used for DMs and private/invite-only channels) */
    participantIds: string[];
    /** If true, anyone who passes requiredArea (or all staff if no requiredArea) can view/join */
    isAutoJoinedByRole?: boolean;
    /** Optional multi-campus scoping */
    campusId?: string | null;
    /** Widgets pinned to the top of this channel for ongoing team reference */
    pinnedWidgets?: ChatWidgetAttachment[];
    createdBy: string;
    createdAt: number;
    lastMessageAt: number;
    lastMessagePreview?: string;
    lastMessageSenderId?: string;
    lastMessageSenderName?: string;
    /** Map of userId -> epoch ms when the user last read this channel */
    lastReadAt?: Record<string, number>;
    /** Last ISO week key (e.g. '2026-W45') when an automated weekly briefing was posted */
    lastBriefingWeekKey?: string;
    /** Users who opted into a native push for EVERY message in this channel ("Notify me for all messages") */
    notifyUserIds?: string[];
    /** Users who muted this channel — suppresses their notifyUserIds pushes (DMs and @mentions still notify) */
    mutedUserIds?: string[];
}

export interface ChatFileAttachment {
    id: string;
    kind: 'image' | 'video' | 'document';
    name: string;
    mimeType: string;
    sizeBytes: number;
    url: string;
    gcsPath: string;
    /** Optional reference to TenantFile in FileManager */
    tenantFileId?: string;
}

export interface ChatWidgetItemClaim {
    claimedByUserId: string;
    claimedByUserName: string;
    claimedAt: number;
    status?: 'claimed' | 'contacted';
}

export interface ChatWidgetSnapshotItem {
    id: string;
    name: string;
    avatar?: string | null;
    primaryStat: string;
    secondaryStat?: string;
    riskCategory?: 'Healthy' | 'At Risk' | 'Disconnected' | 'Critical';
    phone?: string;
    email?: string;
}

export interface ChatWidgetAttachment {
    /** Widget ID from constants/widgetRegistry.ts (e.g. 'lifecycleLapsed', 'lapsed_at_risk', 'atRiskList') */
    widgetId: string;
    /** Module area used for permission enforcement ('giving' | 'people' | 'groups' | 'services' | 'care') */
    area: TeamChatArea;
    title: string;
    icon?: string;
    contextFilters?: {
        campusId?: string;
        givingFilter?: string;
        dateRange?: { start: string; end: string };
    };
    snapshot: {
        capturedAt: number;
        headlineValue?: string;
        subtitle?: string;
        summaryMetrics?: { label: string; value: string; tone?: 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate' }[];
        items?: ChatWidgetSnapshotItem[];
    };
    /** Real-time map of item.id (donorId / personId) -> claim state for Idea 1 ("Claim & Care") */
    claims?: Record<string, ChatWidgetItemClaim>;
}

export interface ChatPersonMention {
    id: string;
    name: string;
    avatar?: string | null;
    membership?: string;
    riskCategory?: 'Healthy' | 'At Risk' | 'Disconnected' | 'Critical';
}

export interface TeamMessage {
    id: string;
    channelId: string;
    churchId: string;
    senderId: string;
    senderName: string;
    senderRoles?: UserRole[];
    isAiResponse?: boolean;
    isAutomatedBriefing?: boolean;
    text: string;
    createdAt: number;
    editedAt?: number;
    replyToMessageId?: string;
    replyPreview?: { id: string; senderName: string; text: string };
    attachments?: ChatFileAttachment[];
    widget?: ChatWidgetAttachment;
    /** Inline #Person mentions resolved to mini profile cards */
    mentionedPeople?: ChatPersonMention[];
    /** @Staff user IDs mentioned */
    mentionedUserIds?: string[];
    /** Emoji -> array of userIds */
    reactions?: Record<string, string[]>;
    /** Epoch ms when the server sent native push notifications for this message (idempotency guard) */
    pushNotifiedAt?: number;
}

// --- Recipe Library (1-Click Importable Workflows, Care Forms, Custom Reports) -

export type RecipeKind = 'workflow' | 'form' | 'report';

export type RecipeCategory = 'Assimilation' | 'Pastoral Care' | 'Retention' | 'Volunteers' | 'Data Health';

export interface CustomReportFilter {
    statusIn?: string[];
    membershipIn?: string[];
    riskCategoryIn?: string[];
    createdWithinDays?: number;
    notAttendedInDays?: number;
    noGroup?: boolean;
    missingAnyOf?: ('phone' | 'email' | 'birthdate')[];
    adultsOnly?: boolean;
}

export type CustomReportColumnKey =
    | 'name'
    | 'phone'
    | 'email'
    | 'membership'
    | 'status'
    | 'riskCategory'
    | 'lastAttended'
    | 'groupCount'
    | 'birthdate'
    | 'createdAt';

export interface CustomReportDefinition {
    id: string;
    churchId: string;
    name: string;
    description?: string;
    category?: RecipeCategory;
    filters: CustomReportFilter;
    columns: CustomReportColumnKey[];
    sortBy: 'name' | 'createdAt' | 'lastAttended' | 'riskCategory';
    sortDir: 'asc' | 'desc';
    recipeId?: string;
    createdAt: number;
    updatedAt: number;
}

export interface RecipeBase {
    id: string;
    kind: RecipeKind;
    title: string;
    subtitle: string;
    category: RecipeCategory;
    churchSizeFit: 'Small (<150)' | 'All Churches';
    estimatedSetupMinutes: number;
    highlights: string[];
    isShared?: boolean;
    publishedByUid?: string;
    publishedByName?: string;
    sourceChurchId?: string;
    createdAt?: number;
}

export interface WorkflowRecipe extends RecipeBase {
    kind: 'workflow';
    trigger: SmsWorkflowTrigger;
    allowReentry?: boolean;
    triggerDayOffset?: number;
    triggerTime?: string;
    nodes: WorkflowNode[];
}

export interface FormRecipeField {
    id: string;
    type: 'text' | 'paragraph' | 'checkboxes' | 'checkbox_single' | 'date' | 'select' | 'section_heading' | 'text_block';
    label: string;
    required: boolean;
    mapToPco: string;
    placeholder?: string;
    options?: string[];
}

export interface FormRecipe extends RecipeBase {
    kind: 'form';
    formName: string;
    formDescription: string;
    customFields: FormRecipeField[];
    syncToPco: boolean;
    primaryColor?: string;
}

export interface ReportRecipe extends RecipeBase {
    kind: 'report';
    reportName: string;
    reportDescription: string;
    filters: CustomReportFilter;
    columns: CustomReportColumnKey[];
    sortBy: CustomReportDefinition['sortBy'];
    sortDir: CustomReportDefinition['sortDir'];
}

export type Recipe = WorkflowRecipe | FormRecipe | ReportRecipe;


// ============================================================================
// Holmes-Rahe Stress Scale & Pastoral Care Types
// ============================================================================

export type LifeStressCategory =
    | 'loss_grief'
    | 'family_marriage'
    | 'health'
    | 'work_finance'
    | 'legal_crisis'
    | 'transitions'
    | 'lifestyle_church';

export type LifeStressTier = 'low' | 'moderate' | 'priority' | 'urgent';

export type LifeStressEventSource =
    | 'staff'
    | 'self_assessment'
    | 'ai_suggested'
    | 'pco_detected';

export interface HolmesRaheEventDefinition {
    id: string;
    rank: number;
    label: string;
    lcu: number;
    category: LifeStressCategory;
    defaultImmediateCare: boolean;
    isSensitive: boolean;
    householdPropagatable: boolean;
    isModernExtension?: boolean;
    /** Day offsets for Grief & Milestone "Echo" reminders on PastoralCalendar (e.g. [14, 30, 90, 365]). */
    echoFollowUpDays?: number[];
    /** Practical pastoral care playbook steps suggested when this event is logged. */
    carePlaybook?: string[];
}

export interface LifeStressSettings {
    enabled: boolean;
    /** Rolling window in months (standard Holmes-Rahe is 12). */
    windowMonths: number;
    /** 'rolling' = full LCU within window; 'gradual_decay' = 100% first half, 50% second half. */
    decayMode: 'rolling' | 'gradual_decay';
    /** Default 150 (Moderate Risk). */
    moderateThreshold: number;
    /** Default 300 (High Risk). */
    highThreshold: number;
    /** Include modern & ministry-specific extensions alongside classic 43 items. */
    enableModernExtensions: boolean;
    /** Event IDs that immediately trigger Priority Pastoral Care even if rolling LCU < moderateThreshold. */
    immediateCareEventIds: string[];
    notifyOnCareRequest?: boolean;
    notifyOnHighTier?: boolean;
    /** Custom default SMS template for Life Season Check-In invites. Supports {firstName}, {churchName}, {link}. */
    defaultSmsMessage?: string;
    /** Custom default Email subject for Life Season Check-In invites. Supports {firstName}, {churchName}. */
    defaultEmailSubject?: string;
    /** Custom default Email body for Life Season Check-In invites. Supports {firstName}, {churchName}, {link}. */
    defaultEmailBody?: string;
    /** Default check-in length when sending links: 'quick' (15 key events), 'custom' (church-picked subset), or 'full' (all 49). */
    defaultCheckInMode?: 'quick' | 'full' | 'custom';
    /** Event IDs included when defaultCheckInMode or selected send mode is 'custom'. */
    customCheckInEventIds?: string[];
}

export interface LifeStressEvent {
    id: string;
    churchId: string;
    personId: string;
    personName: string;
    eventId: string;
    eventLabel: string;
    lcu: number;
    category: LifeStressCategory;
    /** YYYY-MM-DD when the life event occurred */
    occurredAt: string;
    /** Epoch ms when logged */
    loggedAt: number;
    updatedAt?: number;
    loggedByUserId: string;
    loggedByName: string;
    source: LifeStressEventSource;
    notes?: string;
    isConfidential: boolean;
    careRequested?: boolean;
    preferredContactMethod?: 'sms' | 'call' | 'visit' | 'prayer_only';
    assessmentId?: string;
    propagatedFromPersonId?: string;
    status: 'active' | 'resolved' | 'archived';
}

export interface LifeStressAssessment {
    id: string;
    churchId: string;
    personId?: string | null;
    name: string;
    email?: string | null;
    phone?: string | null;
    selectedEventIds: string[];
    totalLcu: number;
    tier: LifeStressTier;
    wantsPastoralCare: boolean;
    preferredContactMethod?: 'sms' | 'call' | 'visit' | 'prayer_only';
    memberNote?: string | null;
    submittedAt: number;
    reviewedBy?: string | null;
    reviewedAt?: number | null;
    convertedToEvents?: boolean;
}

export interface PersonStressSummary {
    personId: string;
    personName: string;
    rollingLcu: number;
    tier: LifeStressTier;
    needsPastoralCare: boolean;
    hasImmediateCareEvent: boolean;
    hasCareRequest: boolean;
    immediateEventLabels: string[];
    activeEventCount: number;
    activeEvents: LifeStressEvent[];
    latestEventDate: string | null;
    recommendedPlaybook: string[];
}

export interface CongregationalStressSummary {
    totalCongregationCount: number;
    trackedPeopleCount: number;
    flaggedPeopleCount: number;
    totalActiveEvents: number;
    averageLcuOfTracked: number;
    tierCounts: Record<LifeStressTier, number>;
    categoryCounts: Record<LifeStressCategory, number>;
    topEvents: Array<{ eventId: string; label: string; count: number; lcu: number }>;
    windowMonths: number;
}

export interface GriefEchoReminder {
    id: string;
    sourceEventId: string;
    personId: string;
    personName: string;
    eventLabel: string;
    milestoneLabel: string;
    offsetDays: number;
    date: string; // YYYY-MM-DD
    lcu: number;
    isOverdue: boolean;
}
