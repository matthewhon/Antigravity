import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
// import * as admin from 'firebase-admin';
import { createCheckoutSession } from './backend/createCheckoutSession';
import { cancelSubscription } from './backend/cancelSubscription';
import { handleStripeWebhook } from './backend/stripeWebhook';
import { addSmsAddon, removeSmsAddon } from './backend/smsAddon';
import { addVoiceAddon, removeVoiceAddon } from './backend/voiceAddon';
import { pcoTokenExchange } from './backend/pcoTokenExchange';
import { pcoProxy } from './backend/pcoProxy';
import { pcoRequest } from './backend/pcoApi';
(globalThis as any).__pcoServerRequest = pcoRequest;
import { handlePcoWebhook } from './backend/pcoWebhookHandler';
import { sendEmail, getEmailStats, pickWinnerAndSendRemainder } from './backend/sendEmail';
import { startEmailScheduler } from './backend/emailScheduler';
import { startSyncScheduler } from './backend/syncScheduler';
import { startBillingScheduler } from './backend/billingScheduler';
import { getDb } from './backend/firebase';
import { FieldValue } from 'firebase-admin/firestore';
// Register Firebase Admin SDK helpers on globalThis so shared services (firestoreCompat, pcoSyncCore)
// transparently use the Admin SDK when running on the Node.js server instead of the unauthenticated Web SDK.
(globalThis as any).__getAdminFirestoreDb = getDb;
(globalThis as any).__adminFieldValue = FieldValue;
import { requireAuth, requireSystemAdmin, requireChurchMember, requireChurchRole } from './backend/authMiddleware';
import { generateBillingReport } from './backend/billingReportService';
import { handleGeminiProxy } from './backend/geminiProxy';
import { handleCampaignWriter } from './backend/campaignWriter';
import { handleCallFlowArchitect } from './backend/callFlowArchitect';
import { handleChurchVoiceLearn } from './backend/churchVoice';
import { handleContentRecommendations } from './backend/contentRecommender';
import { provisionSubuser, authenticateDomain, verifyDomain, diagnoseDomain } from './backend/emailProvisioning';
import { handlePostmarkWebhook } from './backend/postmarkWebhook';
import { 
  getPublicGroups, 
  getPublicRegistrations, 
  getPublicEvents, 
  serveWidgetScript, 
  getPublicForms, 
  setFeaturedEvent, 
  getFeaturedEvent,
  getPublicPledgeCampaigns,
  getPublicPledgeCampaign,
  submitPublicPledge,
  savePledgeCampaignConfig,
  getPledgeSubmissions,
  syncPledgeSubmissionToPco,
  invalidatePledgeCampaignCache
} from './backend/publicApi.js';
import { getAvailableNumbers, provisionSmsNumber, releaseSpecificNumber, addSmsNumber, updateNumberSettings, setDefaultNumber, registerSmsBrand, registerSmsCampaign, getSmsRegistrationStatus, handleCampaignStatusWebhook, handleAssignmentStatusWebhook, backfillVoiceWebhooks } from './backend/smsProvisioning';
import {
    mintVoiceToken,
    registerVoipDevice,
    handleVoiceInbound,
    handleVoiceOutbound,
    handleVoiceNoAnswer,
    handleVoiceRecordingStatus,
    handleVoiceStatus,
    logClientCall,
    handleVoiceFlowStep,
    handleVoiceWhisper,
    handleMarkVoicemailRead,
    handleDeleteVoicemail
} from './backend/voiceWebhooks';
import { handleUploadVoiceAudio, handleGenerateVoiceAudio } from './backend/voiceAudioService';
import { handleInboundSms } from './backend/smsInbound';
import { fetchSignalWireMedia } from './backend/signalwireClient';
import { sendIndividual, sendBulk } from './backend/smsSend';
import {
    handleDeleteConversation,
    handleBlockNumber,
    handleUnblockNumber,
    handleListBlockedNumbers,
} from './backend/smsModeration';
import { handleStatusCallback } from './backend/smsWebhookStatus';
import { startSmsCampaignScheduler } from './backend/smsCampaignScheduler';
import { startServicesReminderScheduler, runServicesReminderScanner } from './backend/servicesReminderScheduler';
import { workflowEnrollList, workflowEnrollPreview, workflowForceScan, getWorkflowStepCounts, workflowReSyncHandler } from './backend/workflowEnrollEndpoint';
import { handleGrowDailyEmail, setupGrowIntegration, requestGrowAccess, getGrowStatus } from './backend/growIntegration';
import { handleCanvaOAuthCallback, handleGetCanvaDesigns, handleTriggerCanvaExport, handlePollCanvaExport } from './backend/canvaIntegration.js';
import { getVapidPublicKey, savePushSubscription, removePushSubscription, sendPushToUser } from './backend/webPushService';
import { notifyTeamChatMessage } from './backend/teamChatNotify';
import { handleFileProxy } from './backend/fileProxy';
import {
  getGroupAttendancePublicInfo,
  lookupGroupAttendanceLeader,
  getLeaderSessionData,
  getGroupAttendanceRoster,
  getGroupEventAttendance,
  searchPeopleForVisitor,
  submitGroupEventAttendance,
  getGroupAttendanceSettings,
  saveGroupAttendanceSettings,
  listGroupAttendanceWorkflows,
  listGroupAttendanceSubmissions,
  retryGroupAttendanceSync
} from './backend/groupAttendance.js';
import { videoProcessingQueue } from './services/jobQueue.js';
import { listForms, saveForm, deleteForm, getPublicForm, submitForm, syncAllSubmissions } from './backend/pcoForms.js';
import { emailServicePlan } from './backend/servicePlanEmail.js';
import { startInfoUpdateScheduler } from './backend/infoUpdateScheduler';
import { startSiteYoutubeSyncScheduler } from './backend/siteYoutubeSyncScheduler';
import { createServerLogger } from './services/logService';
import { quickbooksRouter } from './backend/quickbooksRoutes';
import {
  listNewsletterWidgets,
  saveNewsletterWidget,
  deleteNewsletterWidget,
  getPublicNewsletterWidget,
  subscribeNewsletter,
  listNewsletterSubscribers,
  updateNewsletterSubscriberStatus,
  deleteNewsletterSubscriber
} from './backend/newsletterService';
import { serveNewsletterWidgetScript } from './backend/newsletterWidgetScript';
import {
  getPublicAlbumUploadInfo,
  uploadGuestPhoto,
  getPublicGallery,
  downloadPublicGalleryPhoto,
  downloadPublicGalleryZip,
  listPhotoAlbums,
  savePhotoAlbumEndpoint,
  deletePhotoAlbumEndpoint,
} from './backend/photoAlbums';
import {
  handleIndexPhoto,
  handleBackfillPhotoIndex,
  handleSearchPhotos,
} from './backend/photoSearch';
import { registerSiteBuilderRoutes } from './backend/siteBuilderApi';

// Fix for bundled CJS environment
const __dirname = process.cwd();
const __filename = path.join(__dirname, 'server.js');

console.log("Pre-initialization: Checking Firebase Admin (DISABLED)...");

async function startServer() {
  try {
    const app = express();
    const PORT = Number(process.env.PORT) || 8080;

    // 1. Middlewares FIRST (must come before all routes)
    const allowedOrigins = new Set([
      'https://pastoralcare.barnabassoftware.com',
      'https://pastoral-care-for-pco.web.app',
      'https://pastoral-care-for-pco.firebaseapp.com',
      'capacitor://pastoralcare.app',
      'https://pastoralcare.app',
      'capacitor://pastoralcarecompanion.app',
      'https://pastoralcarecompanion.app',
      'capacitor://localhost',
      'http://localhost',
      'https://localhost',
      'http://localhost:3000',
      'http://localhost:5173',
      'http://localhost:8080',
      ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : []),
    ]);

    const PUBLIC_CORS_PREFIXES = ['/api/public/', '/widget.js', '/widget/newsletter.js'];
    app.use(cors((req, callback) => {
      const reqPath = (req.url || '').split('?')[0];
      const isPublicEndpoint = PUBLIC_CORS_PREFIXES.some(prefix => reqPath.startsWith(prefix));
      const origin = req.headers.origin;
      // Allow public widget endpoints from any origin, plus requests with no Origin or in allowedOrigins
      if (isPublicEndpoint || !origin || allowedOrigins.has(origin)) {
        return callback(null, {
          origin: true,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization'],
        });
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    }));

    // Handle preflight for PCO API routes
    app.options('/pco/token', cors());
    app.options('/pco/proxy', cors());
    app.options('/pco/webhook', cors());

    // Security headers middleware
    const EMBEDDABLE_PATH_PREFIXES = [
      '/embed', '/widget', '/form/', '/poll/', '/calendar/', '/newsletter/',
      '/bulletin/', '/note/', '/contact/', '/stress-check/', '/life-check/',
      '/disc/', '/disc-test/', '/mbti/', '/mbti-test/', '/gifts/', '/gifts-test/',
      '/album-upload/', '/gallery/',
    ];
    app.use((req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(self)');
      if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
      const isEmbeddable =
        req.query.embedded === 'true' ||
        req.query.widget === 'true' ||
        EMBEDDABLE_PATH_PREFIXES.some(prefix => req.path.startsWith(prefix));
      if (!isEmbeddable) {
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      }
      const frameAncestors = isEmbeddable ? 'frame-ancestors *' : "frame-ancestors 'self'";
      res.setHeader(
        'Content-Security-Policy-Report-Only',
        `default-src 'self'; base-uri 'self'; object-src 'none'; ${frameAncestors}; img-src 'self' data: blob: https:; font-src 'self' https://fonts.gstatic.com data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' 'unsafe-inline' https://js.stripe.com https://apis.google.com; connect-src 'self' https: wss:; frame-src 'self' https://js.stripe.com https://*.firebaseapp.com https://accounts.google.com;`
      );
      next();
    });


    // 2. Immediate Health Check (For Cloud Run + App Config Test button)
    app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
    app.get('/health', (req, res) => res.json({ status: 'ok', service: 'pastoral-care-for-pco' }));

    // ── Stripe Billing ──────────────────────────────────────────────────────
    // Raw body required for Stripe webhook signature verification
    app.post('/stripe/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);
    app.post('/createCheckoutSession', express.json(), createCheckoutSession);
    app.post('/cancelSubscription',    express.json(), cancelSubscription);
    // SMS add-on purchase/removal (Growth plan)
    app.post('/api/billing/add-sms-addon',    express.json(), addSmsAddon);
    app.post('/api/billing/remove-sms-addon', express.json(), removeSmsAddon);
    app.post('/api/billing/add-voice-addon',    express.json(), addVoiceAddon);
    app.post('/api/billing/remove-voice-addon', express.json(), removeVoiceAddon);
    app.get('/api/admin/billing-report', requireSystemAdmin, async (req: any, res: any) => {
        try {
            const period = req.query.period || (() => {
                const d = new Date();
                return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            })();
            const report = await generateBillingReport(period);
            res.json(report);
        } catch (e: any) {
            console.error('[billing-report] Error:', e.message);
            res.status(500).json({ error: e.message || 'Failed to generate billing report' });
        }
    });

    // ── QuickBooks Online Integration ──────────────────────────────────────
    app.use('/api/quickbooks', express.json(), quickbooksRouter);

    // PCO Webhook Endpoint
    // We use express.raw to ensure we can verify the HMAC signature based on the raw body
    app.post('/pco/webhook', express.raw({ type: 'application/json' }), handlePcoWebhook);

    // PCO Token Exchange
    app.post('/pco/token', express.json(), pcoTokenExchange);

    // PCO Proxy
    app.post('/pco/proxy', express.json(), requireChurchMember, pcoProxy);

    // PCO Sync — trigger a full or per-area sync from the UI
    app.post('/pco/sync', express.json(), requireChurchMember, async (req: any, res: any) => {
      const { churchId, area } = req.body || {};
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      if (process.env.NODE_ENV !== 'production' && churchId === 'c1') {
        await new Promise(resolve => setTimeout(resolve, 1500)); // simulate sync latency
        return res.json({ success: true, area: area || 'all' });
      }

      try {
        const {
          syncAllData,
          syncPeopleData,
          syncGroupsData,
          syncServicesData,
          syncRecentGiving,
          syncCheckInCounts,
          syncCheckInsData,
          syncRegistrationsData,
        } = await import('./services/pcoSyncService.js');

        const areaMap: Record<string, () => Promise<void>> = {
          people:           () => syncPeopleData(churchId),
          groups:           () => syncGroupsData(churchId),
          services:         () => syncServicesData(churchId),
          giving:           () => syncRecentGiving(churchId),
          pledges:          () => syncRecentGiving(churchId),
          pledge_campaigns: () => syncRecentGiving(churchId),
          checkins:         () => Promise.all([syncCheckInCounts(churchId), syncCheckInsData(churchId)]).then(() => {}),
          registrations:    () => syncRegistrationsData(churchId),
        };

        if (area && areaMap[area]) {
          await areaMap[area]();
          invalidatePledgeCampaignCache(churchId);
          res.json({ success: true, area });
        } else {
          await syncAllData(churchId);
          invalidatePledgeCampaignCache(churchId);
          res.json({ success: true, area: 'all' });
        }
      } catch (e: any) {
        res.status(500).json({ error: e.message || 'Sync failed' });
      }
    });

    // Geocode addresses on-demand (without full sync) — useful after first deploy
    app.post('/geocode/run', express.json(), async (req: any, res: any) => {
      const { churchId } = req.body || {};
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
      try {
        const { geocodePeopleAddresses } = await import('./services/pcoSyncService.js');
        await geocodePeopleAddresses(churchId, true);
        res.json({ success: true, message: 'Geocoding complete.' });
      } catch (e: any) {
        res.status(500).json({ error: e.message || 'Geocoding failed' });
      }
    });

    // ── Weather Sync & Prediction ─────────────────────────────────────────────
    app.post('/api/weather/sync', express.json(), async (req: any, res: any) => {
        const { churchId } = req.body || {};
        if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
        try {
            const { syncWeatherData } = await import('./services/pcoSyncService.js');
            await syncWeatherData(churchId);
            res.json({ success: true });
        } catch (e: any) {
            res.status(500).json({ error: e.message || 'Weather sync failed' });
        }
    });

    app.post('/api/weather/predict', express.json(), async (req: any, res: any) => {
        const { churchId } = req.body || {};
        if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
        try {
            const db = getDb();
            // Get attendance records
            const attendanceSnap = await db.collection('attendance').where('churchId', '==', churchId).get();
            const attendance = attendanceSnap.docs.map((d: any) => d.data());
            // Get all weather records
            const weatherSnap = await db.collection('weather').where('churchId', '==', churchId).get();
            const allWeather = weatherSnap.docs.map((d: any) => d.data());
            // Split into historical and forecast
            const today = new Date().toISOString().split('T')[0];
            const historicalWeather = allWeather.filter((w: any) => w.date <= today);
            const forecastWeather = allWeather.filter((w: any) => w.date > today);
            // Run prediction
            const { predictAttendance } = await import('./services/attendancePredictionService.js');
            const predictions = predictAttendance(attendance, historicalWeather, forecastWeather);
            res.json({ success: true, predictions });
        } catch (e: any) {
            res.status(500).json({ error: e.message || 'Prediction failed' });
        }
    });
    // PCO Registrations Diagnostic — shows exactly what PCO returns for this church's token
    app.post('/pco/diagnose-registrations', express.json(), async (req: any, res: any) => {
      const { churchId } = req.body || {};
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      if (churchId === 'c1') {
        return res.json({
          pcoStatus: 200,
          pcoStatusText: 'OK',
          hasRegistrationsScope: true,
          body: { data: [] },
          tokenPrefix: 'mock_token...',
          churchId,
        });
      }
      try {
        const db = getDb();
        const churchDoc = await db.collection('churches').doc(churchId).get();
        if (!churchDoc.exists) return res.status(404).json({ error: 'Church not found' });
        const church = churchDoc.data()!;
        const token = church.pcoAccessToken;
        if (!token) return res.status(401).json({ error: 'No PCO access token for this church' });

        // PCO Registrations API v2 uses /signups (not /events) as the top-level resource
        const pcoRes = await fetch('https://api.planningcenteronline.com/registrations/v2/signups?per_page=1', {
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
        });
        const body = await pcoRes.text();
        let parsed: any;
        try { parsed = JSON.parse(body); } catch { parsed = body; }

        res.json({
          pcoStatus: pcoRes.status,
          pcoStatusText: pcoRes.statusText,
          hasRegistrationsScope: pcoRes.status === 200,
          body: parsed,
          tokenPrefix: token.substring(0, 8) + '...',
          churchId,
        });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });


    // PCO Pastoral Care Tab Checker
    // Called by the Setup Wizard in Settings -> Planning Center
    app.post('/api/pco/check-pastoral-care-tab', express.json(), async (req: any, res: any) => {
      const { churchId } = req.body || {};
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      if (churchId === 'c1') {
        return res.json({
          tabFound: true,
          fieldFound: true,
          smsFieldDefId: 'mock_sms_field',
          dateFieldDefId: 'mock_date_field',
          tabId: 'mock_tab',
        });
      }
      try {
        const db = getDb();
        const churchDoc = await db.collection('churches').doc(churchId).get();
        if (!churchDoc.exists) return res.status(404).json({ error: 'Church not found' });
        const church = churchDoc.data()!;
        const token = church.pcoAccessToken;
        if (!token) return res.status(401).json({ error: 'No PCO access token. Connect Planning Center first.' });
        const pcoHeaders = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
        // 1. Fetch tabs
        const tabsRes = await fetch('https://api.planningcenteronline.com/people/v2/tabs?per_page=100', { headers: pcoHeaders });
        if (!tabsRes.ok) return res.status(502).json({ error: `PCO tabs ${tabsRes.status}` });
        const tabs: any[] = (await tabsRes.json())?.data || [];
        const pastoralTab = tabs.find((t: any) => (t.attributes?.name || '').trim().toLowerCase() === 'pastoral care');
        // 2. Fetch field definitions
        const fieldsRes = await fetch('https://api.planningcenteronline.com/people/v2/field_definitions?per_page=200', { headers: pcoHeaders });
        if (!fieldsRes.ok) return res.status(502).json({ error: `PCO fields ${fieldsRes.status}` });
        const fields: any[] = (await fieldsRes.json())?.data || [];
        const smsField = fields.find((f: any) => {
          const name = (f.attributes?.name || '').trim().toLowerCase();
          const dt = (f.attributes?.data_type || '').toLowerCase();
          const tid = f.relationships?.tab?.data?.id;
          return name === 'sms subscriptions' && dt === 'checkboxes' && (!pastoralTab || tid === pastoralTab.id);
        });
        const dateField = fields.find((f: any) => {
          const name = (f.attributes?.name || '').trim().toLowerCase();
          const dt = (f.attributes?.data_type || '').toLowerCase();
          const tid = f.relationships?.tab?.data?.id;
          return name === 'last keyword match' && dt === 'date' && (!pastoralTab || tid === pastoralTab.id);
        });
        console.log(`[PastoralCareCheck] churchId=${churchId} tabFound=${!!pastoralTab} fieldFound=${!!smsField}`);
        return res.json({
          tabFound: !!pastoralTab, fieldFound: !!smsField,
          smsFieldDefId: smsField?.id || null,
          dateFieldDefId: dateField?.id || null,
          tabId: pastoralTab?.id || null,
        });
      } catch (e: any) {
        console.error('[PastoralCareCheck]', e.message);
        return res.status(500).json({ error: e.message || 'Check failed' });
      }
    });

    // Update a person's membership or status in Planning Center People
    app.post('/api/pco/update-person', express.json(), async (req: any, res: any) => {
      const { churchId, personId, membership, status } = req.body || {};
      if (!churchId || !personId) return res.status(400).json({ error: 'Missing churchId or personId' });

      if (churchId === 'c1') {
        return res.json({ ok: true, pcoSynced: false });
      }

      try {
        const db = getDb();
        const churchDoc = await db.collection('churches').doc(churchId).get();
        if (!churchDoc.exists) return res.status(404).json({ error: 'Church not found' });
        const token = churchDoc.data()?.pcoAccessToken;
        if (!token) return res.json({ ok: true, pcoSynced: false });

        const pcoPersonId = String(personId).startsWith(`${churchId}_`)
          ? String(personId).slice(churchId.length + 1)
          : String(personId);

        const attributes: Record<string, any> = {};
        if (membership !== undefined) attributes.membership = membership;
        if (status !== undefined) attributes.status = status;

        if (Object.keys(attributes).length === 0) {
          return res.json({ ok: true, pcoSynced: false });
        }

        const pcoRes = await fetch(`https://api.planningcenteronline.com/people/v2/people/${encodeURIComponent(pcoPersonId)}`, {
          method: 'PATCH',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            'User-Agent': 'PastoralCareApp/1.0',
          },
          body: JSON.stringify({ data: { type: 'Person', id: pcoPersonId, attributes } }),
        });

        if (!pcoRes.ok) {
          const errText = await pcoRes.text().catch(() => '');
          console.warn(`[PcoUpdatePerson] PATCH failed (${pcoRes.status}) for ${pcoPersonId}: ${errText.slice(0, 200)}`);
          return res.json({ ok: true, pcoSynced: false, pcoError: `PCO returned ${pcoRes.status}` });
        }

        return res.json({ ok: true, pcoSynced: true });
      } catch (e: any) {
        console.error('[PcoUpdatePerson]', e.message);
        return res.json({ ok: true, pcoSynced: false, pcoError: e.message });
      }
    });

    // Gemini AI Proxy (key stays server-side)
    app.post('/ai/generate', express.json(), requireAuth, handleGeminiProxy);
    // Structured email/SMS/bulletin writer (subject variants, readability checks)
    app.post('/ai/campaign-writer', express.json({ limit: '1mb' }), handleCampaignWriter);
    // AI Call Flow Architect (interactive Q&A -> validated VoiceFlowGraph)
    app.post('/ai/call-flow-architect', express.json({ limit: '1mb' }), handleCallFlowArchitect);
    // Proposes a church voice profile from past messages (stateless; browser saves it)
    app.post('/ai/church-voice/learn', express.json({ limit: '1mb' }), handleChurchVoiceLearn);
    // Suggests what events, groups, and registrations to include in campaigns
    app.post('/ai/content-recommendations', express.json(), handleContentRecommendations);
    app.get('/ai/content-recommendations', handleContentRecommendations);

    // Email (SendGrid)
    app.post('/email/send', express.json(), sendEmail);
    app.post('/email/test', express.json(), sendEmail);
    app.post('/email/stats', express.json(), getEmailStats);
    app.post('/api/email/send', express.json(), sendEmail);
    app.post('/api/email/test', express.json(), sendEmail);
    app.post('/api/email/stats', express.json(), getEmailStats);

    // Email provisioning — tenant Subuser + domain authentication
    app.post('/email/provision-subuser', express.json(), provisionSubuser);
    app.post('/email/authenticate-domain', express.json(), authenticateDomain);
    app.post('/email/verify-domain', express.json(), verifyDomain);
    app.post('/email/diagnose-domain', express.json(), diagnoseDomain);

    // Postmark inbound webhooks — bounce, spam complaint, unsubscribe suppression
    // Configure this URL in: Postmark → Server → Webhooks → Bounce, SpamComplaint, SubscriptionChange
    app.post('/email/webhooks/postmark', express.json(), handlePostmarkWebhook);

    // Integrations
    app.post('/api/integrations/grow/daily-email', express.json(), handleGrowDailyEmail);
    app.post('/api/integrations/grow/setup', express.json(), setupGrowIntegration);
    // Grow permission / auto-connect flow
    app.post('/api/integrations/grow/request-access', express.json(), requestGrowAccess);
    app.get('/api/integrations/grow/status', getGrowStatus);

    // Canva Integration
    app.get('/api/canva/oauth/callback', handleCanvaOAuthCallback);
    app.get('/api/canva/designs', handleGetCanvaDesigns);
    app.post('/api/canva/exports', express.json(), handleTriggerCanvaExport);
    app.get('/api/canva/exports/:jobId', handlePollCanvaExport);

    // ─── Public Widget Sync Endpoints ───────────────────────────────
    app.get('/api/public/groups/:churchId', getPublicGroups);
    app.get('/api/public/registrations/:churchId', getPublicRegistrations);
    app.get('/api/public/events/:churchId', getPublicEvents);
    app.get('/api/public/forms/:churchId', getPublicForms);
    app.get('/api/public/featured-event/:churchId', getFeaturedEvent);
    app.post('/api/public/featured-event/:churchId', express.json(), requireChurchRole('Website'), setFeaturedEvent);
    app.get('/api/public/pledge-campaigns/:churchId', getPublicPledgeCampaigns);
    app.get('/api/public/pledge-campaign/:churchId/:campaignId', getPublicPledgeCampaign);
    app.post('/api/public/pledge-campaign/:churchId/:campaignId/pledge', express.json(), submitPublicPledge);
    app.post('/api/pledge-campaign-config/:churchId/:campaignId', express.json(), savePledgeCampaignConfig);
    app.get('/api/pledge-submissions/:churchId/:campaignId', getPledgeSubmissions);
    app.post('/api/pledge-submissions/:churchId/:submissionId/sync-pco', express.json(), syncPledgeSubmissionToPco);
    app.get('/widget.js', serveWidgetScript);

    // ─── Newsletter Widgets & Subscription Endpoints ─────────────────
    app.get('/api/newsletter-widgets/:churchId', listNewsletterWidgets);
    app.post('/api/newsletter-widgets/:churchId', express.json(), saveNewsletterWidget);
    app.delete('/api/newsletter-widgets/:churchId/:widgetId', deleteNewsletterWidget);
    app.get('/api/public/newsletter-widget/:churchId', getPublicNewsletterWidget);
    app.get('/api/public/newsletter-widget/:churchId/:widgetId', getPublicNewsletterWidget);
    app.post('/api/public/newsletter-widget/:churchId/subscribe', express.json(), subscribeNewsletter);
    app.get('/widget/newsletter.js', serveNewsletterWidgetScript);
    app.get('/api/public/newsletter-widget.js', serveNewsletterWidgetScript);

    // Newsletter Subscribers Roster
    app.get('/api/newsletter-subscribers/:churchId', listNewsletterSubscribers);
    app.patch('/api/newsletter-subscribers/:churchId/:subscriberId', express.json(), updateNewsletterSubscriberStatus);
    app.delete('/api/newsletter-subscribers/:churchId/:subscriberId', deleteNewsletterSubscriber);

    // ─── PCO Web Forms Endpoints ─────────────────────────────────────
    app.get('/api/forms/:churchId', listForms);
    app.post('/api/forms/:churchId', express.json(), saveForm);
    app.delete('/api/forms/:churchId/:formId', deleteForm);
    app.get('/api/public/form/:churchId/:formId', getPublicForm);
    app.post('/api/public/form/:churchId/:formId/submit', express.json(), submitForm);

    // ─── Group Leader Attendance & Visitor Endpoints ─────────────────
    app.get('/api/public/group-attendance/:churchId/info', getGroupAttendancePublicInfo);
    app.post('/api/public/group-attendance/:churchId/auth/lookup', express.json(), lookupGroupAttendanceLeader);
    app.get('/api/public/group-attendance/:churchId/session', getLeaderSessionData);
    app.get('/api/public/group-attendance/:churchId/groups/:groupId/roster', getGroupAttendanceRoster);
    app.get('/api/public/group-attendance/:churchId/groups/:groupId/events/:eventId/attendance', getGroupEventAttendance);
    app.get('/api/public/group-attendance/:churchId/people-search', searchPeopleForVisitor);
    app.post('/api/public/group-attendance/:churchId/groups/:groupId/events/:eventId/submit', express.json(), submitGroupEventAttendance);
    app.get('/api/group-attendance/:churchId/settings', getGroupAttendanceSettings);
    app.post('/api/group-attendance/:churchId/settings', express.json(), saveGroupAttendanceSettings);
    app.get('/api/group-attendance/:churchId/workflows', listGroupAttendanceWorkflows);
    app.get('/api/group-attendance/:churchId/submissions', listGroupAttendanceSubmissions);
    app.post('/api/group-attendance/:churchId/submissions/:submissionId/retry-sync', express.json(), retryGroupAttendanceSync);

    // ─── Church Helper — Info Update Campaigns & Sessions ────────────
    app.get('/api/info-update-campaigns', async (req: any, res: any) => {
        const db = getDb(); const { churchId } = req.query;
        if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
        try {
            const snap = await (db as any).collection('people_info_campaigns').where('churchId', '==', churchId).orderBy('createdAt', 'desc').get();
            res.json(snap.docs.map((d: any) => ({ id: d.id, ...d.data() })));
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.post('/api/info-update-campaigns', express.json(), async (req: any, res: any) => {
        const db = getDb(); const body = req.body;
        if (!body?.churchId || !body?.pcoListId) return res.status(400).json({ error: 'Missing churchId or pcoListId' });
        try {
            const id = `pic_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const campaign = { id, ...body, status: body.status || 'active', createdAt: Date.now(), stats: { total: 0, pending: 0, inProgress: 0, complete: 0, failed: 0, maxAttempts: 0 } };
            await (db as any).collection('people_info_campaigns').doc(id).set(campaign);
            res.json(campaign);
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.get('/api/info-update-campaigns/:id', async (req: any, res: any) => {
        const db = getDb();
        try {
            const snap = await (db as any).collection('people_info_campaigns').doc(req.params.id).get();
            if (!snap.exists) return res.status(404).json({ error: 'Not found' });
            res.json({ id: snap.id, ...snap.data() });
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.patch('/api/info-update-campaigns/:id', express.json(), async (req: any, res: any) => {
        const db = getDb();
        try {
            await (db as any).collection('people_info_campaigns').doc(req.params.id).update(req.body);
            res.json({ success: true });
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.post('/api/info-update-campaigns/:id/trigger', async (req: any, res: any) => {
        const db = getDb();
        try {
            const snap = await (db as any).collection('people_info_campaigns').doc(req.params.id).get();
            if (!snap.exists) return res.status(404).json({ error: 'Campaign not found' });
            const campaign = { id: snap.id, ...snap.data() };
            const { processCampaign } = await import('./backend/infoUpdateScheduler.js');
            await (processCampaign as any)(db, createServerLogger(db as any), campaign);
            res.json({ success: true });
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.delete('/api/info-update-campaigns/:id', async (req: any, res: any) => {
        const db = getDb();
        try {
            await (db as any).collection('people_info_campaigns').doc(req.params.id).delete();
            res.json({ success: true });
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.get('/api/info-update-sessions', async (req: any, res: any) => {
        const db = getDb(); const { campaignId } = req.query;
        if (!campaignId) return res.status(400).json({ error: 'Missing campaignId' });
        try {
            const snap = await (db as any).collection('people_info_sessions').where('campaignId', '==', campaignId).get();
            res.json(snap.docs.map((d: any) => ({ id: d.id, ...d.data() })));
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.get('/api/info-update-sessions/:id', async (req: any, res: any) => {
        const db = getDb();
        try {
            const snap = await (db as any).collection('people_info_sessions').doc(req.params.id).get();
            if (!snap.exists) return res.status(404).json({ error: 'Not found' });
            res.json({ id: snap.id, ...snap.data() });
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.post('/api/info-update-sessions/:id/retry', async (req: any, res: any) => {
        const db = getDb();
        try {
            await (db as any).collection('people_info_sessions').doc(req.params.id).update({ status: 'pending', nextScheduledAt: 0 });
            res.json({ success: true });
        } catch (e: any) { res.status(500).json({ error: e.message }); }
    });
    app.post('/api/forms/:churchId/:formId/sync-all', syncAllSubmissions);

    // ─── File Proxy, Photo Albums, Guest Uploads, Public Galleries & AI Search ─
    app.get('/f/:fileId', handleFileProxy);

    // Public Guest Photo Uploads (no auth — validated by album guestUploadToken)
    app.get('/api/public/album-upload/:token', getPublicAlbumUploadInfo);
    app.post(
      '/api/public/album-upload/:token/upload',
      express.json({ limit: '30mb' }),
      (err: any, _req: any, res: any, next: any) => {
        if (err?.type === 'entity.too.large' || err?.status === 413) {
          return res.status(413).json({
            error: 'Photo file is too large (max 22 MB). Please try a smaller image.',
          });
        }
        return next(err);
      },
      uploadGuestPhoto
    );

    // Public Shareable Photo Galleries (no auth — validated by album publicGalleryToken)
    app.get('/api/public/gallery/:token', getPublicGallery);
    app.get('/api/public/gallery/:token/download/:fileId', downloadPublicGalleryPhoto);
    app.get('/api/public/gallery/:token/download-all', downloadPublicGalleryZip);

    // Authenticated Photo Album CRUD
    app.get('/api/files/albums', requireChurchMember, listPhotoAlbums);
    app.post('/api/files/albums', express.json(), requireChurchMember, savePhotoAlbumEndpoint);
    app.delete('/api/files/albums/:albumId', requireChurchMember, deletePhotoAlbumEndpoint);

    // Authenticated AI Visual Photo Indexing & Semantic Search
    app.post('/api/files/index-photo', express.json(), requireChurchMember, handleIndexPhoto);
    app.post('/api/files/index-backfill', express.json(), requireChurchMember, handleBackfillPhotoIndex);
    app.post('/api/files/search', express.json(), requireChurchMember, handleSearchPhotos);

    // ─── AI Church Website Scanner, WYSIWYG Builder & Custom Domain APIs ─────
    registerSiteBuilderRoutes(app);

    app.post('/api/files/process-video', express.json(), async (req: any, res: any) => {
        const { fileId, churchId, gcsPath } = req.body || {};
        if (!fileId || !churchId || !gcsPath) {
            return res.status(400).json({ error: 'Missing fileId, churchId, or gcsPath' });
        }
        try {
            const db = getDb();
            await db.collection('tenantFiles').doc(fileId).update({
                processingStatus: 'processing'
            });
            await videoProcessingQueue.add('compress-video', { fileId, churchId, gcsPath });
            res.json({ success: true, message: 'Video queued for compression' });
        } catch (e: any) {
            console.error('[process-video]', e.message);
            res.status(500).json({ error: e.message });
        }
    });

    // ─── SMS / Messaging Endpoints ────────────────────────────────────────────
    // SignalWire webhooks — support both form-encoded (compatibility SDK) and
    // JSON (native REST API) payloads for future-proofing.
    app.post('/api/messaging/inbound', express.urlencoded({ extended: false }), express.json(), handleInboundSms);
    app.post('/api/messaging/status',  express.urlencoded({ extended: false }), express.json(), handleStatusCallback);
    // Provisioning
    app.get('/api/messaging/available-numbers', express.json(), getAvailableNumbers);
    app.post('/api/messaging/provision', express.json(), provisionSmsNumber);
    // Multi-number endpoints
    app.post('/api/messaging/add-number', express.json(), addSmsNumber);
    app.post('/api/messaging/release-number', express.json(), releaseSpecificNumber);
    app.patch('/api/messaging/number-settings', express.json(), updateNumberSettings);
    app.post('/api/messaging/set-default-number', express.json(), setDefaultNumber);
    // Sending
    app.post('/api/messaging/send-individual', express.json(), sendIndividual);
    app.post('/api/messaging/send-bulk', express.json(), sendBulk);

    // Spam moderation: delete message threads & manage church-wide blocked numbers
    app.post('/api/messaging/delete-conversation', express.json(), requireChurchMember, handleDeleteConversation);
    app.post('/api/messaging/block-number', express.json(), requireChurchMember, handleBlockNumber);
    app.post('/api/messaging/unblock-number', express.json(), requireChurchMember, handleUnblockNumber);
    app.get('/api/messaging/blocked-numbers', requireChurchMember, handleListBlockedNumbers);

    // Notify assignee when an SMS conversation thread is assigned to them
    app.post('/api/messaging/notify-assignment', express.json(), requireChurchMember, async (req: any, res: any) => {
        try {
            const { churchId, conversationId, assigneeUserId, assignedByName } = req.body || {};
            if (!churchId || !conversationId || !assigneeUserId) {
                return res.status(400).json({ error: 'Missing churchId, conversationId, or assigneeUserId' });
            }
            const callerUid: string | undefined = req.authUser?.uid;
            if (callerUid && callerUid === assigneeUserId) {
                // No push notification needed for self-assignment
                return res.json({ success: true, skipped: true });
            }

            const db = getDb();
            const [convSnap, assigneeSnap] = await Promise.all([
                db.collection('smsConversations').doc(String(conversationId)).get(),
                db.collection('users').doc(String(assigneeUserId)).get(),
            ]);

            if (!convSnap.exists || convSnap.data()?.churchId !== churchId) {
                return res.status(404).json({ error: 'Conversation not found in this church' });
            }
            if (!assigneeSnap.exists || assigneeSnap.data()?.churchId !== churchId) {
                return res.status(404).json({ error: 'Assignee user not found in this church' });
            }

            const conv = convSnap.data()!;
            const contactLabel = conv.personName || conv.phoneNumber || 'a contact';
            const numberId = conv.smsNumberId || conv.twilioNumberId || conv.inboxId || '';
            const assigner = String(assignedByName || req.authUser?.name || 'A teammate').trim();

            await sendPushToUser({
                churchId: String(churchId),
                userId: String(assigneeUserId),
                title: 'Thread assigned to you',
                body: `${assigner} assigned ${contactLabel} to you`,
                url: `/mobile/sms?tab=inbox&numberId=${encodeURIComponent(String(numberId))}&conversationId=${encodeURIComponent(String(conversationId))}`,
                tag: `sms-assign-${conversationId}`,
            });

            return res.json({ success: true });
        } catch (err: any) {
            console.error('[Messaging] notify-assignment error:', err?.message || err);
            return res.status(500).json({ error: err?.message || 'Failed to send assignment notification' });
        }
    });

    // ─── Voice Calling Endpoints (Optional Paid Add-On) ─────────────────────
    app.post('/api/voice/token',                express.json(), mintVoiceToken);
    app.post('/api/voice/register-voip-device', express.json(), registerVoipDevice);
    app.post('/api/voice/inbound',              express.urlencoded({ extended: false }), express.json(), handleVoiceInbound);
    app.post('/api/voice/outbound',             express.urlencoded({ extended: false }), express.json(), handleVoiceOutbound);
    app.post('/api/voice/no-answer',            express.urlencoded({ extended: false }), express.json(), handleVoiceNoAnswer);
    app.post('/api/voice/recording-status',     express.urlencoded({ extended: false }), express.json(), handleVoiceRecordingStatus);
    app.post('/api/voice/recording-complete',   express.urlencoded({ extended: false }), express.json(), handleVoiceRecordingStatus);
    app.post('/api/voice/status',               express.urlencoded({ extended: false }), express.json(), handleVoiceStatus);
    app.post('/api/voice/flow-step',            express.urlencoded({ extended: false }), express.json(), handleVoiceFlowStep);
    app.post('/api/voice/whisper',              express.urlencoded({ extended: false }), express.json(), handleVoiceWhisper);
    app.post('/api/voice/log-call',             express.json(), logClientCall);
    app.post('/api/voice/upload-audio',         express.json({ limit: '25mb' }), handleUploadVoiceAudio);
    app.post('/api/voice/generate-audio',       express.json(), handleGenerateVoiceAudio);
    app.post('/api/voice/mark-voicemail-read',  express.json(), handleMarkVoicemailRead);
    app.post('/api/voice/delete-voicemail',     express.json(), handleDeleteVoicemail);
    app.post('/api/admin/backfill-voice-webhooks', express.json(), backfillVoiceWebhooks);

    // Quick-send routes used by the NewMessageComposer modal (sends to a PCO List or Group
    // without creating a campaign doc first — delegates to the same bulk-send pipeline).
    app.post('/api/messaging/send-to-list', express.json(), async (req: any, res: any) => {
        const { churchId, pcoListId, listName, body, mediaUrls = [], sentBy, sentByName, smsNumberId, twilioNumberId, attachVcard } = req.body || {};
        if (!churchId || !pcoListId || !body) {
            return res.status(400).json({ error: 'Missing churchId, pcoListId, or body' });
        }
        try {
            const db = getDb();
            const { resolvePcoRecipients } = await import('./backend/smsCampaignScheduler.js');
            const { sendBulkInternal }     = await import('./backend/smsSend.js');
            const { destinations, personMap } = await resolvePcoRecipients(db, churchId, pcoListId, undefined, 'sms');
            if (!destinations.length) {
                return res.status(400).json({ error: 'No phone numbers found in this PCO list (members may be missing phone numbers).' });
            }
            const result = await sendBulkInternal({ db, churchId, phones: destinations, body, mediaUrls, sentBy, sentByName, personMap, smsNumberId: smsNumberId || twilioNumberId || null, attachVcard });
            return res.json({ success: true, listName, ...result });
        } catch (e: any) {
            console.error('[send-to-list]', e.message);
            return res.status(500).json({ error: e.message || 'Send failed' });
        }
    });
    app.post('/api/messaging/send-to-group', express.json(), async (req: any, res: any) => {
        const { churchId, pcoGroupId, groupName, body, mediaUrls = [], sentBy, sentByName, smsNumberId, twilioNumberId, attachVcard } = req.body || {};
        if (!churchId || !pcoGroupId || !body) {
            return res.status(400).json({ error: 'Missing churchId, pcoGroupId, or body' });
        }
        try {
            const db = getDb();
            const { resolvePcoRecipients } = await import('./backend/smsCampaignScheduler.js');
            const { sendBulkInternal }     = await import('./backend/smsSend.js');
            const { destinations, personMap } = await resolvePcoRecipients(db, churchId, undefined, pcoGroupId, 'sms');
            if (!destinations.length) {
                return res.status(400).json({ error: 'No phone numbers found in this PCO group (members may be missing phone numbers).' });
            }
            const result = await sendBulkInternal({ db, churchId, phones: destinations, body, mediaUrls, sentBy, sentByName, personMap, smsNumberId: smsNumberId || twilioNumberId || null, attachVcard });
            return res.json({ success: true, groupName, ...result });
        } catch (e: any) {
            console.error('[send-to-group]', e.message);
            return res.status(500).json({ error: e.message || 'Send failed' });
        }
    });
    // Workflow bulk-enrollment from a PCO List or Group
    app.post('/api/messaging/workflow-enroll-list', express.json(), workflowEnrollList);
    app.post('/api/messaging/workflow-enroll-preview', express.json(), workflowEnrollPreview);
    app.post('/api/messaging/workflow-force-scan', express.json(), workflowForceScan);
    app.get('/api/messaging/workflow-step-counts/:churchId/:workflowId', getWorkflowStepCounts);
    app.post('/api/messaging/workflow-resync', express.json(), workflowReSyncHandler);

    // ─── Services Reminders: manual trigger ───────────────────────────────────
    // Allows an admin to immediately run the reminder scanner rather than waiting
    // for the next hourly cron tick. Useful for testing configuration changes.
    app.post('/api/messaging/run-services-reminders', express.json(), async (req: any, res: any) => {
        try {
            const db = getDb();
            await runServicesReminderScanner(db as any);
            return res.json({ success: true, message: 'Services reminder scan completed.' });
        } catch (e: any) {
            console.error('[run-services-reminders]', e.message);
            return res.status(500).json({ error: e.message || 'Reminder scan failed' });
        }
    });

    // ─── Service Plan Email ────────────────────────────────────────────────────
    // Send a beautifully formatted service plan email to the entire scheduled
    // roster or to a single custom email address.
    app.post('/api/services/email-plan', express.json(), emailServicePlan);

    // 10DLC Brand & Campaign registration (per-tenant)
    app.post('/api/messaging/register-brand',       express.json(), registerSmsBrand);
    app.post('/api/messaging/register-campaign',    express.json(), registerSmsCampaign);
    app.get('/api/messaging/registration-status',   getSmsRegistrationStatus);
    app.post('/api/messaging/campaign-status',      express.json(), handleCampaignStatusWebhook);
    app.post('/api/messaging/assignment-status',    express.json(), handleAssignmentStatusWebhook);
    // Admin override: force-mark a number as campaign-active (clears stale 'pending' status)
    app.post('/api/messaging/mark-number-active', express.json(), async (req: any, res: any) => {
      const { churchId, smsNumberId } = req.body || {};
      if (!churchId || !smsNumberId) return res.status(400).json({ error: 'Missing churchId or smsNumberId' });
      try {
        const db = getDb();
        const numSnap = await db.collection('smsNumbers').doc(smsNumberId).get();
        if (!numSnap.exists) return res.status(404).json({ error: 'Number not found' });
        if (numSnap.data()?.churchId !== churchId) return res.status(403).json({ error: 'Forbidden' });
        await db.collection('smsNumbers').doc(smsNumberId).update({
          campaignAssignmentStatus: 'active',
          campaignAssigned: true,
          updatedAt: Date.now(),
        });
        return res.json({ success: true });
      } catch (e: any) {
        return res.status(500).json({ error: e.message });
      }
    });

    // ─── Outreach Contact Log → PCO Note + Firestore Pastoral Note ─────────────
    // Called fire-and-forget from the public volunteer page after marking an outcome.
    // 1. Writes a note to the person's PCO profile.
    // 2. Also creates a pastoral_notes Firestore document so the contact appears
    //    in Care & Reports under "Has Notes" without any extra pastoral staff work.
    app.post('/api/outreach/log-contact', express.json(), async (req: any, res: any) => {
      const { sessionId, slotId, outcome, notes, volunteerName, category, isUrgent } = req.body || {};
      if (!sessionId || !slotId) return res.status(400).json({ error: 'Missing sessionId or slotId' });
      try {
        const db = getDb();
        const sessionSnap = await db.collection('outreach_sessions').doc(sessionId).get();
        if (!sessionSnap.exists) return res.status(404).json({ error: 'Session not found' });
        const session = sessionSnap.data() as any;
        const churchId: string = session.churchId;
        if (!churchId) return res.status(400).json({ error: 'Session has no churchId' });

        const slotSnap = await db.collection('outreach_slots').doc(slotId).get();
        if (!slotSnap.exists) return res.status(404).json({ error: 'Slot not found' });
        const slot = slotSnap.data() as any;
        if (slot.sessionId !== sessionId) return res.status(403).json({ error: 'Slot does not belong to session' });

        const personId: string   = slot.assignedPersonId;
        const personName: string = slot.assignedPersonName || 'Unknown';
        const sessionName: string = session.name || 'Outreach Session';
        const outcomeEmoji = outcome === 'contacted' ? '✅' : '📵';
        const outcomeLabel = outcome === 'contacted' ? 'Reached' : 'No Answer';
        const dateStr = new Date().toLocaleString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
          hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short'
        });
        const urgentBanner = isUrgent ? `🚨 URGENT: PASTORAL STAFF ATTENTION REQUESTED\n` : '';
        const categoryStr = category ? ` (${category})` : '';
        const noteLines: string[] = [
          `${urgentBanner}${outcomeEmoji} Pastoral Outreach — ${outcomeLabel}${categoryStr}`,
          `Session: ${sessionName}`,
          ...(volunteerName ? [`Contacted by: ${volunteerName}`] : []),
          `Date: ${dateStr}`,
          ...(notes?.trim() ? ['', '---', notes.trim()] : []),
        ];
        const noteContent = noteLines.join('\n');

        const { writePcoNote } = await import('./backend/pcoNotes.js') as any;
        const { createServerLogger } = await import('./services/logService.js') as any;
        const log = createServerLogger(db);
        // Fire-and-forget PCO note — volunteer isn't blocked on this
        writePcoNote({ db, log, churchId, personId, noteContent })
          .catch(() => { /* already logged inside writePcoNote */ });

        // Write a pastoral_notes Firestore document so this contact appears
        // in Care & Reports ("Has Notes" filter, Last Contact column, etc.)
        const noteId = `outreach_${slotId}`;
        const todayIso = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        const tags = ['outreach', outcome === 'contacted' ? 'reached' : 'no-answer'];
        if (category) tags.push(category.toLowerCase().replace(/\s+/g, '-'));
        if (isUrgent) tags.push('urgent', 'pastoral-escalation');

        await db.collection('pastoral_notes').doc(noteId).set({
          id: noteId,
          churchId,
          personId,
          personName,
          authorId:   'outreach_system',
          authorName: volunteerName || 'Outreach Volunteer',
          date:       todayIso,
          type:       isUrgent ? 'Urgent Pastoral Call' : (category || 'Call'),
          content:    noteContent,
          isCompleted: true,
          isUrgent:   !!isUrgent,
          tags,
        }, { merge: true });

        return res.json({ success: true, personId });
      } catch (e: any) {
        console.error('[outreach/log-contact]', e.message);
        return res.status(500).json({ error: e.message });
      }
    });


    // ─── Outreach Follow-Up Note (post-session) ──────────────────────────────────
    // Allows volunteers to add follow-up notes to people they contacted,
    // even after the session has been closed.
    app.post('/api/outreach/followup-note', express.json(), async (req: any, res: any) => {
      const { sessionId, slotId, followUpNote, volunteerPhone } = req.body || {};
      if (!sessionId || !slotId || !followUpNote?.trim() || !volunteerPhone) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      try {
        const db = getDb();

        // Validate slot exists, belongs to session, and matches volunteer phone
        const slotSnap = await db.collection('outreach_slots').doc(slotId).get();
        if (!slotSnap.exists) return res.status(404).json({ error: 'Slot not found' });
        const slot = slotSnap.data() as any;
        if (slot.sessionId !== sessionId) return res.status(403).json({ error: 'Slot does not belong to session' });

        const normalizedVolunteer = volunteerPhone.replace(/\D/g, '');
        const slotVolunteer = (slot.volunteerPhone || '').replace(/\D/g, '');
        if (normalizedVolunteer !== slotVolunteer) {
          return res.status(403).json({ error: 'This contact was not assigned to you' });
        }

        // Load session for churchId and name
        const sessionSnap = await db.collection('outreach_sessions').doc(sessionId).get();
        if (!sessionSnap.exists) return res.status(404).json({ error: 'Session not found' });
        const session = sessionSnap.data() as any;
        const churchId: string = session.churchId;

        // Append to followUpNotes array on the slot
        const newEntry = { note: followUpNote.trim(), addedAt: Date.now() };
        const existingNotes: any[] = slot.followUpNotes || [];
        existingNotes.push(newEntry);
        await db.collection('outreach_slots').doc(slotId).update({
          followUpNotes: existingNotes,
        });

        // Write follow-up note to PCO and pastoral_notes (same pattern as log-contact)
        const personId: string   = slot.assignedPersonId;
        const personName: string = slot.assignedPersonName || 'Unknown';
        const sessionName: string = session.name || 'Outreach Session';
        const volunteerName: string = slot.volunteerName || 'Outreach Volunteer';
        const dateStr = new Date().toLocaleString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
          hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short'
        });
        const noteContent = [
          `📝 Follow-Up Note — Pastoral Outreach`,
          `Session: ${sessionName}`,
          `Added by: ${volunteerName}`,
          `Date: ${dateStr}`,
          '',
          '---',
          followUpNote.trim(),
        ].join('\n');

        const { writePcoNote } = await import('./backend/pcoNotes.js') as any;
        const { createServerLogger } = await import('./services/logService.js') as any;
        const log = createServerLogger(db);

        // Fire-and-forget PCO note
        writePcoNote({ db, log, churchId, personId, noteContent })
          .catch(() => { /* already logged inside writePcoNote */ });

        // Write pastoral_notes Firestore document
        const noteId = `outreach_followup_${slotId}_${Date.now()}`;
        const todayIso = new Date().toISOString().split('T')[0];
        await db.collection('pastoral_notes').doc(noteId).set({
          id: noteId,
          churchId,
          personId,
          personName,
          authorId:   'outreach_system',
          authorName: volunteerName,
          date:       todayIso,
          type:       'Call',
          content:    noteContent,
          isCompleted: true,
          tags: ['outreach', 'follow-up'],
        }, { merge: true });

        return res.json({ success: true, personId });
      } catch (e: any) {
        console.error('[outreach/followup-note]', e.message);
        return res.status(500).json({ error: e.message });
      }
    });

    app.post('/api/outreach/volunteer-note', express.json(), async (req: any, res: any) => {
      const { churchId, personId, personName, followUpNote, volunteerPhone, volunteerName, category, isUrgent } = req.body || {};
      if (!churchId || !personId || !followUpNote?.trim() || !volunteerPhone) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      try {
        const db = getDb();

        const dateStr = new Date().toLocaleString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
          hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short'
        });
        const urgentBanner = isUrgent ? `🚨 URGENT: PASTORAL STAFF ATTENTION REQUESTED\n` : '';
        const noteHeader = category ? `📝 Volunteer Note (${category})` : `📝 Volunteer History Note`;
        const noteContent = [
          urgentBanner + noteHeader,
          `Added by: ${volunteerName || volunteerPhone}`,
          `Date: ${dateStr}`,
          '',
          '---',
          followUpNote.trim(),
        ].join('\n');

        const { writePcoNote } = await import('./backend/pcoNotes.js') as any;
        const { createServerLogger } = await import('./services/logService.js') as any;
        const log = createServerLogger(db);

        // Fire-and-forget PCO note
        writePcoNote({ db, log, churchId, personId, noteContent })
          .catch(() => { /* already logged inside writePcoNote */ });

        // Write pastoral_notes Firestore document
        const noteId = `volunteer_history_${personId}_${Date.now()}`;
        const todayIso = new Date().toISOString().split('T')[0];
        const tags = ['volunteer-history', 'follow-up'];
        if (category) {
          tags.push(category.toLowerCase().replace(/\s+/g, '-'));
        }
        if (isUrgent) {
          tags.push('urgent', 'pastoral-escalation');
        }

        await db.collection('pastoral_notes').doc(noteId).set({
          id: noteId,
          churchId,
          personId,
          personName: personName || 'Unknown',
          authorId:   'volunteer_system',
          authorName: volunteerName || volunteerPhone,
          date:       todayIso,
          type:       isUrgent ? 'Urgent Pastoral Note' : (category || 'Note'),
          content:    noteContent,
          isCompleted: true,
          isUrgent:   !!isUrgent,
          tags,
        }, { merge: true });

        return res.json({ success: true, personId });
      } catch (e: any) {
        console.error('[outreach/volunteer-note]', e.message);
        return res.status(500).json({ error: e.message });
      }
    });

    // ─── Web Push Notifications ─────────────────────────────────────────────────
    app.get('/push/vapid-public-key',  getVapidPublicKey);
    app.post('/push/subscribe',        express.json(), savePushSubscription);
    app.delete('/push/subscribe',      express.json(), removePushSubscription);

    // ─── Team Chat native push (FCM) — Bearer Firebase ID token required ───────
    app.post('/api/team-chat/notify', express.json(), notifyTeamChatMessage);

    // Dynamic vCard endpoint for "Who Is This" contact card feature
    app.get('/api/messaging/vcard/:numberId', async (req: any, res: any) => {
      const { numberId } = req.params;
      try {
        const db = getDb();
        let numSnap = await db.collection('smsNumbers').doc(numberId).get();
        if (!numSnap.exists) {
          numSnap = await db.collection('twilioNumbers').doc(numberId).get();
        }
        if (!numSnap.exists) return res.status(404).send('Number not found');
        
        const numData = numSnap.data()!;
        const churchSnap = await db.collection('churches').doc(numData.churchId).get();
        const churchName = churchSnap.data()?.name || 'Church';
        const lineName = numData.friendlyLabel || 'Main Line';
        const phone = numData.phoneNumber || '';
        
        const vcard = `BEGIN:VCARD\r\nVERSION:3.0\r\nN:${churchName};${lineName};;;\r\nFN:${churchName} (${lineName})\r\nORG:${churchName}\r\nTEL;TYPE=WORK,VOICE:${phone}\r\nEND:VCARD\r\n`;
        
        res.set('Content-Type', 'text/vcard');
        res.set('Content-Disposition', 'attachment; filename="contact.vcf"');
        return res.send(vcard);
      } catch (e: any) {
        return res.status(500).send('Error generating vCard');
      }
    });

    // Media proxy endpoint for SignalWire MMS attachments (avoids 401 Unauthorized errors in browser)
    app.get('/api/messaging/media-proxy', async (req: any, res: any) => {
      const mediaUrl = req.query.url as string;
      if (!mediaUrl) return res.status(400).send('Missing url query parameter');
      try {
        if (mediaUrl.includes('signalwire.com')) {
          const { buffer, contentType } = await fetchSignalWireMedia(mediaUrl);
          res.set('Content-Type', contentType || 'application/octet-stream');
          res.set('Cache-Control', 'public, max-age=86400');
          return res.send(buffer);
        }
        return res.redirect(mediaUrl);
      } catch (e: any) {
        console.error(`[Media Proxy] Failed to fetch media (${mediaUrl}):`, e.message);
        return res.status(500).send('Failed to fetch proxy media');
      }
    });

    // ─── One-time: backfill pastoral_notes for completed outreach slots ──────────
    // Hit GET /api/admin/backfill-outreach-notes to create pastoral_notes docs for
    // all existing completed outreach slots that pre-date the auto-write fix.
    app.get('/api/admin/backfill-outreach-notes', async (req: any, res: any) => {
        try {
            const db = getDb();

            const slotsSnap = await db.collection('outreach_slots')
                .where('status', 'in', ['contacted', 'no-answer'])
                .get();

            if (slotsSnap.empty) {
                return res.json({ created: 0, skipped: 0, message: 'No completed slots found.' });
            }

            // Cache sessions
            const sessionCache = new Map<string, any>();
            const getSession = async (sessionId: string) => {
                if (sessionCache.has(sessionId)) return sessionCache.get(sessionId);
                const snap = await db.collection('outreach_sessions').doc(sessionId).get();
                const data = snap.exists ? snap.data() : null;
                sessionCache.set(sessionId, data);
                return data;
            };

            // Check which noteIds already exist (in chunks of 30)
            const noteIds = slotsSnap.docs.map(d => `outreach_${d.id}`);
            const existingSet = new Set<string>();
            const CHUNK = 30;
            for (let i = 0; i < noteIds.length; i += CHUNK) {
                const refs = noteIds.slice(i, i + CHUNK).map(id => db.collection('pastoral_notes').doc(id));
                const snaps = await db.getAll(...refs);
                snaps.forEach((s: any) => { if (s.exists) existingSet.add(s.id); });
            }

            let created = 0;
            let skipped = 0;
            const BATCH_LIMIT = 400;
            let batch = db.batch();
            let batchCount = 0;

            for (const slotDoc of slotsSnap.docs) {
                const slot = slotDoc.data() as any;
                const noteId = `outreach_${slotDoc.id}`;

                if (existingSet.has(noteId)) { skipped++; continue; }

                const session = await getSession(slot.sessionId);
                if (!session) { skipped++; continue; }

                const churchId    = session.churchId;
                const sessionName = session.name || 'Outreach Session';
                const outcome     = slot.status;
                const outcomeEmoji = outcome === 'contacted' ? '✅' : '📵';
                const outcomeLabel = outcome === 'contacted' ? 'Reached' : 'No Answer';

                const completedAt = slot.completedAt ?? slot.assignedAt ?? Date.now();
                const dateStr = new Date(completedAt).toLocaleString('en-US', {
                    month: 'short', day: 'numeric', year: 'numeric',
                    hour: 'numeric', minute: '2-digit', hour12: true,
                });
                const todayIso = new Date(completedAt).toISOString().split('T')[0];

                const noteLines: string[] = [
                    `${outcomeEmoji} Pastoral Outreach — ${outcomeLabel}`,
                    `Session: ${sessionName}`,
                    ...(slot.volunteerName ? [`Contacted by: ${slot.volunteerName}`] : []),
                    `Date: ${dateStr}`,
                    ...(slot.notes?.trim() ? ['', '---', slot.notes.trim()] : []),
                ];

                const ref = db.collection('pastoral_notes').doc(noteId);
                batch.set(ref, {
                    id:          noteId,
                    churchId,
                    personId:    slot.assignedPersonId,
                    personName:  slot.assignedPersonName || 'Unknown',
                    authorId:    'outreach_system',
                    authorName:  slot.volunteerName || 'Outreach Volunteer',
                    date:        todayIso,
                    type:        'Call',
                    content:     noteLines.join('\n'),
                    isCompleted: true,
                    tags:        ['outreach', outcome === 'contacted' ? 'reached' : 'no-answer'],
                }, { merge: true });

                created++;
                batchCount++;

                if (batchCount >= BATCH_LIMIT) {
                    await batch.commit();
                    batch = db.batch();
                    batchCount = 0;
                }
            }

            if (batchCount > 0) await batch.commit();

            return res.json({
                created,
                skipped,
                message: `Done! Created ${created} pastoral_notes, skipped ${skipped} (already existed).`,
            });
        } catch (e: any) {
            console.error('[backfill-outreach-notes]', e.message);
            return res.status(500).json({ error: e.message });
        }
    });

    // Admin endpoint to backfill SMS conversation names and avatars
    app.get('/api/admin/backfill-sms', async (req: any, res: any) => {

        try {
            const db = getDb();
            
            // Load all SMS numbers to map churchId to default/first number
            const numbersSnap = await db.collection('smsNumbers').get();
            const churchNumbersMap = new Map(); // churchId -> { id, phoneNumber }
            for (const doc of numbersSnap.docs) {
                const numData = doc.data();
                const churchId = numData.churchId;
                if (!churchId) continue;
                
                const existing = churchNumbersMap.get(churchId);
                // Prefer default number, or store if none yet
                if (!existing || numData.isDefault) {
                    churchNumbersMap.set(churchId, { id: doc.id, phoneNumber: numData.phoneNumber });
                }
            }

            const peopleSnap = await db.collection('people').get();
            const peopleMap = new Map(); // e164 -> person data
            
            // Backfill people with e164Phone and build map
            let peopleUpdates = 0;
            
            for (const doc of peopleSnap.docs) {
                const p = doc.data();
                const rawPhone = (p.phone || '').replace(/\D/g, '');
                const e164 = rawPhone.length === 10 ? `+1${rawPhone}` : rawPhone.length === 11 ? `+${rawPhone}` : null;
                
                if (e164) {
                    peopleMap.set(`${p.churchId}_${e164}`, { id: doc.id, name: p.name, avatar: p.avatar });
                    if (!p.e164Phone) {
                        await doc.ref.update({ e164Phone: e164 });
                        peopleUpdates++;
                    }
                }
            }

            const convsSnap = await db.collection('smsConversations').get();
            let convUpdates = 0;
            
            for (const convDoc of convsSnap.docs) {
                const conv = convDoc.data();
                let needsUpdate = false;
                const updatePatch: any = {};
                
                // 1. Backfill Name and Avatar if missing
                if (!conv.personName) {
                    const phone = conv.phoneNumber;
                    if (phone) {
                        const match = peopleMap.get(`${conv.churchId}_${phone}`);
                        if (match) {
                            updatePatch.personId = match.id;
                            updatePatch.personName = match.name || null;
                            updatePatch.personAvatar = match.avatar || null;
                            needsUpdate = true;
                        }
                    }
                }
                
                // 2. Backfill Routing / Line ID fields if missing
                if (!conv.smsNumberId || !conv.inboxId) {
                    const numInfo = churchNumbersMap.get(conv.churchId);
                    if (numInfo) {
                        updatePatch.smsNumberId = numInfo.id;
                        updatePatch.twilioNumberId = numInfo.id;
                        updatePatch.inboxId = numInfo.id;
                        updatePatch.toPhoneNumber = numInfo.phoneNumber || null;
                        needsUpdate = true;
                    }
                }
                
                if (needsUpdate) {
                    await convDoc.ref.update(updatePatch);
                    convUpdates++;
                }
            }
            res.send(`Updated ${peopleUpdates} people with e164Phone. Backfilled ${convUpdates} SMS conversations.`);
        } catch(e: any) {
            res.status(500).send(`Error: ${e.message}`);
        }
    });

    // ─── SMS Agent: Website Scanner ─────────────────────────────────────────────
    // Fetches a church website URL server-side, extracts visible text, and uses
    // Gemini to pull out structured church information for the knowledge base.
    app.post('/api/messaging/scan-website', express.json(), async (req: any, res: any) => {
      const { url } = req.body || {};
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'Missing url' });
      }

      // Validate the URL
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url);
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
          return res.status(400).json({ error: 'Only http and https URLs are supported.' });
        }
      } catch {
        return res.status(400).json({ error: 'Invalid URL format.' });
      }

      try {
        // 1. Fetch the page server-side (avoids browser CORS restrictions)
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000); // 10s timeout
        let html = '';
        try {
          const pageRes = await fetch(parsedUrl.toString(), {
            signal: controller.signal,
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; PastoralCareBot/1.0; +https://pastoralcare.barnabassoftware.com)',
              'Accept': 'text/html,application/xhtml+xml',
            },
          });
          clearTimeout(timeout);
          if (!pageRes.ok) {
            return res.status(400).json({ error: `Website returned HTTP ${pageRes.status}. Please check the URL.` });
          }
          html = await pageRes.text();
        } catch (fetchErr: any) {
          clearTimeout(timeout);
          if (fetchErr.name === 'AbortError') {
            return res.status(400).json({ error: 'The website took too long to respond (10s timeout).' });
          }
          return res.status(400).json({ error: `Could not reach the website: ${fetchErr.message}` });
        }

        // 2. Strip HTML to plain text — remove scripts, styles, hidden elements, then tags
        const plainText = html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<!--[\s\S]*?-->/g, ' ')
          .replace(/<[^>]+>/g, ' ')           // strip all remaining tags
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s{3,}/g, '\n')           // collapse whitespace
          .trim()
          .slice(0, 12000);                   // cap at ~12k chars to stay within token budget

        if (plainText.length < 50) {
          return res.status(400).json({ error: 'Could not extract readable text from the page. Try a different URL (e.g. the About or Contact page).' });
        }

        // 3. Use Gemini to extract structured church info
        const { GoogleGenAI } = await import('@google/genai');
        let apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
        try {
          const db = getDb();
          const snap = await db.doc('system/settings').get();
          const data = snap.data() || {};
          if (data.geminiApiKey) {
            apiKey = data.geminiApiKey.trim();
          }
        } catch (dbErr) {
          console.error('[ScanWebsite] Failed to fetch system settings:', dbErr);
        }

        if (!apiKey) {
          return res.status(500).json({ error: 'AI service not configured on server or in System Settings.' });
        }
        const ai = new GoogleGenAI({ apiKey });

        const extractPrompt = `You are extracting structured information about a church from website content.
Read the text below and extract the following fields. For each field, return the actual value found on the page.
If a field is not clearly present on the page, omit it from the JSON (do not make up data).
Return ONLY a valid JSON object with these keys (all optional):
{
  "address": "Full physical street address of the church",
  "serviceTimes": "All service times and schedules (e.g. Sundays 9am & 11am, Wednesdays 7pm)",
  "pastor": "Lead pastor or senior pastor name and any brief bio",
  "ministries": "Ministries offered (youth, worship, mens/womens groups, missions, etc.)",
  "classes": "Small groups, discipleship classes, Alpha course, Bible studies, etc.",
  "locations": "Names and addresses of all campus or meeting locations",
  "website": "${parsedUrl.origin}",
  "phone": "Main church phone number",
  "customFacts": "Any other important church info: parking, childcare, special programs, FAQs, social media, etc."
}

WEBSITE TEXT:
${plainText}

Return ONLY the JSON object, no markdown, no explanation:`;

        const aiResponse = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: extractPrompt,
        });

        const raw = (aiResponse.text || '').trim()
          .replace(/^```[a-z]*\n?/i, '')
          .replace(/\n?```$/i, '')
          .trim();

        let extracted: Record<string, string> = {};
        try {
          extracted = JSON.parse(raw);
        } catch {
          return res.status(500).json({ error: 'AI returned unexpected format. Please try again or enter details manually.' });
        }

        // Ensure website is always set
        extracted.website = extracted.website || parsedUrl.origin;

        return res.json({ success: true, extracted });
      } catch (e: any) {
        console.error('[ScanWebsite] Error:', e?.message || e);
        return res.status(500).json({ error: e?.message || 'An unexpected error occurred.' });
      }
    });


    // ─── Public Unsubscribe (no auth required) ───────────────────────────────
    // Token = base64url(churchId:email)

    app.get('/unsubscribe', async (req: any, res: any) => {
      const { token } = req.query;
      if (!token || typeof token !== 'string') {
        return res.status(400).send('<h2>Invalid unsubscribe link.</h2>');
      }
      try {
        const decoded = Buffer.from(token, 'base64url').toString('utf8');
        const parts = decoded.split(':');
        if (parts.length < 2) return res.status(400).send('<h2>Invalid token format.</h2>');
        
        const churchId = parts[0];
        const email = parts[1].toLowerCase().trim();
        const senderEmail = (parts[2] || '*').toLowerCase().trim();

        if (!churchId || !email || !email.includes('@')) {
          return res.status(400).send('<h2>Invalid unsubscribe token.</h2>');
        }

        const db = getDb();
        const churchSnap = await db.collection('churches').doc(churchId).get();
        const churchData = churchSnap.exists ? churchSnap.data() : null;
        const churchName = churchData?.name || 'the church';
        const churchLogo = churchData?.logoUrl || '';

        const docId = senderEmail && senderEmail !== '*'
          ? `${churchId}_${Buffer.from(senderEmail).toString('base64url')}_${Buffer.from(email).toString('base64url')}`
          : `${churchId}_all_${Buffer.from(email).toString('base64url')}`;

        // Save unsubscription record
        await db.collection('email_unsubscribes').doc(docId).set({
          id: docId,
          churchId,
          email,
          senderEmail,
          unsubscribedAt: Date.now(),
          reason: 'user_action'
        }, { merge: true });

        const isSpecificSender = senderEmail && senderEmail !== '*';

        res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Email Preferences — ${churchName}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Oxygen,Ubuntu,Cantarell,sans-serif;background:#f8fafc;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;color:#0f172a}
    .card{background:#fff;border-radius:20px;box-shadow:0 10px 35px -5px rgba(0,0,0,0.08),0 0 0 1px rgba(0,0,0,0.03);padding:40px;max-width:480px;width:100%;text-align:center}
    .logo{max-height:48px;max-width:180px;object-fit:contain;margin:0 auto 20px;display:block}
    .icon-box{width:60px;height:60px;background:#f0fdf4;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;color:#16a34a}
    h1{font-size:22px;font-weight:700;color:#0f172a;margin-bottom:10px;line-height:1.3}
    p{font-size:14px;color:#64748b;line-height:1.6}
    .badge{display:inline-block;padding:4px 10px;background:#f1f5f9;border-radius:6px;font-weight:600;color:#334155;font-size:13px;word-break:break-all;margin:6px 0}
    .divider{height:1px;background:#e2e8f0;margin:24px 0}
    .actions{display:flex;flex-direction:column;gap:10px;margin-top:16px}
    button{padding:12px 18px;border-radius:12px;font-size:14px;font-weight:600;cursor:pointer;transition:all 0.15s ease;border:none;outline:none}
    .btn-secondary{background:#f8fafc;color:#475569;border:1px solid #e2e8f0}
    .btn-secondary:hover{background:#f1f5f9;color:#0f172a}
    .btn-danger{background:#fff1f2;color:#e11d48;border:1px solid #ffe4e6}
    .btn-danger:hover{background:#ffe4e6;color:#be123c}
    .btn-primary{background:#4f46e5;color:#fff}
    .btn-primary:hover{background:#4338ca}
    .status-msg{margin-top:16px;font-size:13px;font-weight:500;padding:10px;border-radius:10px;display:none}
    .status-success{background:#f0fdf4;color:#15803d;display:block}
  </style>
</head>
<body>
  <div class="card">
    ${churchLogo ? `<img src="${churchLogo}" alt="${churchName}" class="logo" />` : ''}
    <div class="icon-box" id="status-icon">
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
    </div>
    <h1 id="main-heading">${isSpecificSender ? "You've been unsubscribed" : "Unsubscribed from all emails"}</h1>
    <p id="main-desc">
      <span class="badge">${email}</span> has been unsubscribed from emails sent by <span class="badge">${isSpecificSender ? senderEmail : churchName}</span>.
    </p>

    <div class="divider"></div>

    <div class="actions" id="action-buttons">
      ${isSpecificSender ? `
        <button class="btn-danger" id="btn-unsub-all" onclick="handleAction('unsubscribe_all')">
          Unsubscribe from ALL emails from ${churchName}
        </button>
        <button class="btn-secondary" id="btn-resub" onclick="handleAction('resubscribe')">
          Undo & Re-subscribe to ${senderEmail}
        </button>
      ` : `
        <button class="btn-primary" id="btn-resub" onclick="handleAction('resubscribe')">
          Re-subscribe to emails from ${churchName}
        </button>
      `}
    </div>

    <div id="status-box" class="status-msg"></div>
  </div>

  <script>
    const token = '${token}';
    async function handleAction(action) {
      const statusBox = document.getElementById('status-box');
      const buttons = document.querySelectorAll('button');
      buttons.forEach(b => b.disabled = true);
      try {
        const res = await fetch('/api/public/email/unsubscribe-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, action })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Request failed');

        statusBox.className = 'status-msg status-success';
        if (action === 'unsubscribe_all') {
          document.getElementById('main-heading').textContent = 'Unsubscribed from all emails';
          document.getElementById('main-desc').innerHTML = '<span class="badge">${email}</span> is now unsubscribed from <strong>all</strong> emails from ${churchName}.';
          statusBox.textContent = 'Preference updated: Unsubscribed from all lists.';
          document.getElementById('action-buttons').innerHTML = \`
            <button class="btn-primary" onclick="handleAction('resubscribe')">Re-subscribe to emails</button>
          \`;
        } else if (action === 'resubscribe') {
          document.getElementById('main-heading').textContent = 'Re-subscribed!';
          document.getElementById('main-desc').innerHTML = '<span class="badge">${email}</span> is re-subscribed and can receive emails again.';
          statusBox.textContent = 'Successfully re-subscribed!';
          document.getElementById('action-buttons').innerHTML = \`
            <p style="font-size:13px;color:#64748b;margin-top:8px;">You will now receive updates from ${churchName}.</p>
          \`;
        }
      } catch (err) {
        statusBox.className = 'status-msg';
        statusBox.style.display = 'block';
        statusBox.style.background = '#fef2f2';
        statusBox.style.color = '#b91c1c';
        statusBox.textContent = err.message || 'Something went wrong. Please try again.';
        buttons.forEach(b => b.disabled = false);
      }
    }
  </script>
</body>
</html>`);
      } catch (e: any) {
        console.error('[Unsubscribe] Error:', e);
        res.status(500).send('<h2>Something went wrong. Please try again later.</h2>');
      }
    });

    // POST /api/public/email/unsubscribe-action — interactive preference updates
    app.post('/api/public/email/unsubscribe-action', express.json(), async (req: any, res: any) => {
      const { token, action } = req.body || {};
      if (!token || typeof token !== 'string') {
        return res.status(400).json({ error: 'Missing token' });
      }
      try {
        const decoded = Buffer.from(token, 'base64url').toString('utf8');
        const parts = decoded.split(':');
        const churchId = parts[0];
        const email = (parts[1] || '').toLowerCase().trim();
        const senderEmail = (parts[2] || '*').toLowerCase().trim();

        if (!churchId || !email || !email.includes('@')) {
          return res.status(400).json({ error: 'Invalid token payload' });
        }

        const db = getDb();

        if (action === 'unsubscribe_all') {
          const allDocId = `${churchId}_all_${Buffer.from(email).toString('base64url')}`;
          await db.collection('email_unsubscribes').doc(allDocId).set({
            id: allDocId,
            churchId,
            email,
            senderEmail: '*',
            unsubscribedAt: Date.now(),
            reason: 'user_action_all'
          }, { merge: true });
          return res.json({ success: true, mode: 'all' });

        } else if (action === 'resubscribe') {
          // Remove all matching unsubscriptions for this recipient
          const snap = await db.collection('email_unsubscribes')
            .where('churchId', '==', churchId)
            .where('email', '==', email)
            .get();
          
          const batch = db.batch();
          snap.docs.forEach((docSnap: any) => {
            batch.delete(docSnap.ref);
          });
          // Also try legacy and standard docId directly
          const legacyDocId = `${churchId}_${Buffer.from(email).toString('base64url')}`;
          const allDocId = `${churchId}_all_${Buffer.from(email).toString('base64url')}`;
          const senderDocId = `${churchId}_${Buffer.from(senderEmail).toString('base64url')}_${Buffer.from(email).toString('base64url')}`;
          batch.delete(db.collection('email_unsubscribes').doc(legacyDocId));
          batch.delete(db.collection('email_unsubscribes').doc(allDocId));
          batch.delete(db.collection('email_unsubscribes').doc(senderDocId));
          await batch.commit();

          return res.json({ success: true, resubscribed: true });
        }

        return res.status(400).json({ error: 'Unsupported action' });
      } catch (e: any) {
        console.error('[Unsubscribe-Action] Error:', e);
        return res.status(500).json({ error: e.message || 'Internal server error' });
      }
    });

    // ─── Public Newsletter Endpoints ───────────────────────────────────────────

    // GET /api/public/newsletter/:churchId — public info for newsletter signup page
    app.get('/api/public/newsletter/:churchId', async (req: any, res: any) => {
      const { churchId } = req.params;
      try {
        const db = getDb();
        const churchDoc = await db.collection('churches').doc(churchId).get();
        if (!churchDoc.exists) {
          return res.status(404).json({ error: 'Church organization not found' });
        }
        const data = churchDoc.data()!;
        const emailSettings = data.emailSettings || {};
        
        // Build available sender channels list
        const senders: { name: string; email: string; isDefault?: boolean }[] = [];
        if (emailSettings.fromEmail) {
          senders.push({
            name: emailSettings.fromName || data.name || 'General Updates',
            email: emailSettings.fromEmail,
            isDefault: true
          });
        }
        if (Array.isArray(emailSettings.additionalSenders)) {
          emailSettings.additionalSenders.forEach((s: any) => {
            if (s.email && !senders.some(existing => existing.email.toLowerCase() === s.email.toLowerCase())) {
              senders.push({
                name: s.name || s.email,
                email: s.email,
                isDefault: false
              });
            }
          });
        }

        return res.json({
          churchId: churchDoc.id,
          churchName: data.name || 'Church',
          logoUrl: data.logoUrl || null,
          website: data.website || null,
          newsletterSettings: emailSettings.newsletterSettings || {},
          senders: senders.length > 0 ? senders : [{
            name: data.name || 'Church Announcements',
            email: emailSettings.fromEmail || 'updates@' + (data.domain || 'pastoralcare.barnabassoftware.com'),
            isDefault: true
          }]
        });
      } catch (e: any) {
        console.error('[PublicNewsletter] GET Error:', e);
        return res.status(500).json({ error: e.message || 'Internal server error' });
      }
    });

    // POST /api/public/newsletter/:churchId/subscribe — subscribe to newsletter (with PCO deduplication & actions)
    app.post('/api/public/newsletter/:churchId/subscribe', express.json(), subscribeNewsletter);

    // GET /api/public/newsletter/:churchId/archive — public archive of sent newsletters opted in via publishToArchive
    app.get('/api/public/newsletter/:churchId/archive', async (req: any, res: any) => {
      const { churchId } = req.params;
      try {
        const db = getDb();
        const snap = await db.collection('email_campaigns')
          .where('churchId', '==', churchId)
          .get();

        const issues = snap.docs
          .map(d => d.data() as any)
          .filter(c => c.status === 'sent' && c.publishToArchive === true)
          .sort((a, b) => (b.sentAt || b.updatedAt || 0) - (a.sentAt || a.updatedAt || 0))
          .slice(0, 30)
          .map(c => ({
            id: c.id,
            name: c.name || c.subject || 'Newsletter',
            subject: c.subject || c.name || 'Newsletter',
            previewText: c.previewText || '',
            fromName: c.fromName || '',
            fromEmail: c.fromEmail || '',
            sentAt: c.sentAt || c.updatedAt || c.createdAt || 0,
            blocks: Array.isArray(c.blocks) ? c.blocks : [],
            contentType: c.contentType || 'blocks',
            content: c.content || '',
            templateSettings: c.templateSettings || null,
          }));

        return res.json({ issues });
      } catch (e: any) {
        console.error('[PublicNewsletterArchive] GET Error:', e);
        return res.status(500).json({ error: e.message || 'Internal server error' });
      }
    });


    // GET /polls/:pollId — returns poll config for the public page
    app.get('/polls/:pollId', async (req: any, res: any) => {
      const { pollId } = req.params;
      try {
        const db = getDb();
        const pollDoc = await db.collection('polls').doc(pollId).get();
        if (!pollDoc.exists) return res.status(404).json({ error: 'Poll not found' });
        const poll = pollDoc.data()!;
        // Auto-close if past closesAt
        if (poll.closesAt && poll.closesAt < Date.now() && poll.status === 'active') {
          await db.collection('polls').doc(pollId).update({ status: 'closed', updatedAt: Date.now() });
          poll.status = 'closed';
        }
        // Return safe subset — no internal fields
        res.json({
          id: pollDoc.id,
          churchId: poll.churchId,
          title: poll.title,
          description: poll.description || null,
          status: poll.status,
          questions: poll.questions || [],
          requireName: !!poll.requireName,
          requireEmail: !!poll.requireEmail,
          showResultsToRespondents: !!poll.showResultsToRespondents,
          totalResponses: poll.totalResponses || 0,
        });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // POST /polls/:pollId/respond — submit a response
    app.post('/polls/:pollId/respond', express.json(), async (req: any, res: any) => {
      const { pollId } = req.params;
      const { answers, respondentName, respondentEmail, sessionToken } = req.body || {};
      if (!answers || typeof answers !== 'object') {
        return res.status(400).json({ error: 'Missing answers' });
      }
      try {
        const db = getDb();
        const pollDoc = await db.collection('polls').doc(pollId).get();
        if (!pollDoc.exists) return res.status(404).json({ error: 'Poll not found' });
        const poll = pollDoc.data()!;

        if (poll.status !== 'active') {
          return res.status(403).json({ error: 'This poll is not currently accepting responses.' });
        }
        if (poll.closesAt && poll.closesAt < Date.now()) {
          await db.collection('polls').doc(pollId).update({ status: 'closed', updatedAt: Date.now() });
          return res.status(403).json({ error: 'This poll has closed.' });
        }

        const responseId = `resp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const response = {
          id: responseId,
          pollId,
          churchId: poll.churchId,
          respondentName: respondentName || null,
          respondentEmail: respondentEmail || null,
          answers,
          submittedAt: Date.now(),
          sessionToken: sessionToken || null,
        };

        await db.collection('poll_responses').doc(responseId).set(response);
        await db.collection('polls').doc(pollId).update({
          totalResponses: (poll.totalResponses || 0) + 1,
          updatedAt: Date.now(),
        });

        // If showResultsToRespondents, fetch aggregated results
        if (poll.showResultsToRespondents) {
          const responsesSnap = await db.collection('poll_responses').where('pollId', '==', pollId).get();
          const allResponses = responsesSnap.docs.map(d => d.data());
          res.json({ success: true, totalResponses: (poll.totalResponses || 0) + 1, responses: allResponses });
        } else {
          res.json({ success: true });
        }
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // GET /polls/:pollId/live-results — aggregated vote counts for the live projector (no auth)
    app.get('/polls/:pollId/live-results', async (req: any, res: any) => {
      const { pollId } = req.params;
      try {
        const db = getDb();
        const pollDoc = await db.collection('polls').doc(pollId).get();
        if (!pollDoc.exists) return res.status(404).json({ error: 'Poll not found' });
        const poll = pollDoc.data()!;

        // Fetch all responses
        const responsesSnap = await db.collection('poll_responses').where('pollId', '==', pollId).get();
        const responses = responsesSnap.docs.map((d: any) => d.data());

        // Build per-question aggregated counts
        const questionResults: Record<string, any> = {};
        (poll.questions || []).forEach((q: any) => {
          const qAnswers = responses.map((r: any) => r.answers?.[q.id]).filter(Boolean);
          if (q.type === 'text') {
            questionResults[q.id] = { type: 'text', count: qAnswers.length, answers: qAnswers.map(String).slice(0, 100) };
          } else if (q.type === 'rating') {
            const nums = qAnswers.map(Number).filter((n: number) => !isNaN(n));
            const avg = nums.length > 0 ? (nums.reduce((s: number, n: number) => s + n, 0) / nums.length) : 0;
            const dist: Record<number, number> = {};
            for (let i = 1; i <= (q.ratingMax || 5); i++) dist[i] = 0;
            nums.forEach((n: number) => { dist[n] = (dist[n] || 0) + 1; });
            questionResults[q.id] = { type: 'rating', avg: Math.round(avg * 10) / 10, dist, count: nums.length, max: q.ratingMax || 5 };
          } else {
            const opts = q.type === 'yes_no' ? ['Yes', 'No'] : q.type === 'thumbs_up_down' ? ['Thumbs Up', 'Thumbs Down'] : (q.options || []);
            const counts: Record<string, number> = {};
            opts.forEach((o: string) => (counts[o] = 0));
            qAnswers.forEach((ans: any) => {
              if (Array.isArray(ans)) ans.forEach((a: string) => { counts[a] = (counts[a] || 0) + 1; });
              else { counts[String(ans)] = (counts[String(ans)] || 0) + 1; }
            });
            questionResults[q.id] = { type: q.type, options: opts, counts, total: qAnswers.length };
          }
        });

        res.json({
          id: pollDoc.id,
          title: poll.title,
          status: poll.status,
          activeQuestionIndex: poll.activeQuestionIndex ?? 0,
          totalResponses: poll.totalResponses || 0,
          questions: poll.questions || [],
          questionResults,
        });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // PATCH /polls/:pollId/active-question — set which question is shown on the projector
    app.patch('/polls/:pollId/active-question', express.json(), async (req: any, res: any) => {
      const { pollId } = req.params;
      const { activeQuestionIndex } = req.body || {};
      if (typeof activeQuestionIndex !== 'number') {
        return res.status(400).json({ error: 'Missing activeQuestionIndex' });
      }
      try {
        const db = getDb();
        await db.collection('polls').doc(pollId).update({ activeQuestionIndex, updatedAt: Date.now() });
        res.json({ success: true, activeQuestionIndex });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // POST /polls/:pollId/close-question — close current active question and advance to next
    app.post('/polls/:pollId/close-question', express.json(), async (req: any, res: any) => {
      const { pollId } = req.params;
      const { currentIndex } = req.body || {};
      try {
        const db = getDb();
        const pollDoc = await db.collection('polls').doc(pollId).get();
        if (!pollDoc.exists) return res.status(404).json({ error: 'Poll not found' });
        const poll = pollDoc.data()!;
        const total = (poll.questions || []).length;
        const nextIndex = typeof currentIndex === 'number' ? currentIndex + 1 : 1;
        const updates: any = { updatedAt: Date.now() };
        if (nextIndex >= total) {
          // All questions done — close the poll
          updates.status = 'closed';
          updates.activeQuestionIndex = total; // sentinel: past end
        } else {
          updates.activeQuestionIndex = nextIndex;
        }
        await db.collection('polls').doc(pollId).update(updates);
        res.json({ success: true, nextIndex: updates.activeQuestionIndex, pollClosed: updates.status === 'closed' });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // ─── Admin: Manual Subscription Patch ─────────────────────────────────────
    // Used when Stripe webhooks fail and a subscription needs to be manually synced.
    // POST /admin/patch-subscription { churchId, subscription: { status, planId, customerId, subscriptionId, currentPeriodEnd } }
    app.post('/admin/patch-subscription', express.json(), async (req: any, res: any) => {
      const { churchId, subscription } = req.body || {};
      if (!churchId || !subscription) {
        return res.status(400).json({ error: 'Missing churchId or subscription fields' });
      }
      if (!['active', 'past_due', 'canceled', 'trialing'].includes(subscription.status)) {
        return res.status(400).json({ error: 'Invalid status value' });
      }
      try {
        const db = getDb();
        const ref = db.collection('churches').doc(churchId);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: `Church ${churchId} not found` });
        await ref.update({ subscription });
        console.log(`[AdminPatch] Updated subscription for ${churchId}:`, subscription);
        res.json({ success: true, churchId, subscription });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // ─── Tenant Deletion ─────────────────────────────────────────────────────
    // ─── User Management (Admin SDK) ──────────────────────────────────────────
    // Creates a Firebase Auth user + Firestore profile without signing out the admin.
    // POST /user/create { churchId, name, email, password, roles[] }
    app.post('/user/create', express.json(), async (req: any, res: any) => {
      const { churchId, name, email, password, roles, allowedCampuses, mustChangePassword } = req.body || {};
      if (!churchId || !name || !email || !password) {
        return res.status(400).json({ error: 'Missing required fields: churchId, name, email, password' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }
      try {
        const admin = await import('firebase-admin');
        const db = getDb();

        // 1. Create the Firebase Auth user (Admin SDK — does NOT affect caller's session)
        const authUser = await admin.default.auth().createUser({
          email,
          password,
          displayName: name,
        });

        // 2. Write the Firestore user profile with the real UID
        const userDoc: any = {
          id: authUser.uid,
          churchId,
          name,
          email: email.toLowerCase().trim(),
          roles: roles || ['Pastoral Care'],
          theme: 'traditional',
          mustChangePassword: mustChangePassword !== undefined ? Boolean(mustChangePassword) : true,
          createdAt: Date.now(),
        };
        if (Array.isArray(allowedCampuses)) {
          userDoc.allowedCampuses = allowedCampuses;
        }
        await db.collection('users').doc(authUser.uid).set(userDoc, { merge: true });

        console.log(`[UserCreate] Created auth+profile for ${email} (uid=${authUser.uid}, mustChangePassword=${userDoc.mustChangePassword}) in church ${churchId}`);
        res.json({ success: true, uid: authUser.uid });
      } catch (e: any) {
        // Surface Firebase Auth error codes clearly
        const code = e.code || 'unknown';
        console.error(`[UserCreate] Failed for ${email}:`, e.message);
        res.status(400).json({ error: e.message, code });
      }
    });

    // Sets or clears the mustChangePassword requirement for a user.
    // POST /user/set-password-change-flag { userId, mustChangePassword }
    app.post('/user/set-password-change-flag', express.json(), async (req: any, res: any) => {
      const { userId, mustChangePassword } = req.body || {};
      if (!userId) {
        return res.status(400).json({ error: 'Missing userId' });
      }
      try {
        const db = getDb();
        await db.collection('users').doc(userId).update({
          mustChangePassword: Boolean(mustChangePassword)
        });
        res.json({ success: true, userId, mustChangePassword: Boolean(mustChangePassword) });
      } catch (e: any) {
        res.status(500).json({ error: e.message });
      }
    });

    // Fixes an orphaned Firestore user profile that has no Auth account.
    // POST /user/fix-orphan { firestoreUserId, email, password, name, churchId }
    app.post('/user/fix-orphan', express.json(), async (req: any, res: any) => {
      const { firestoreUserId, email, password, name, churchId } = req.body || {};
      if (!firestoreUserId || !email || !password) {
        return res.status(400).json({ error: 'Missing firestoreUserId, email, or password' });
      }
      try {
        const admin = await import('firebase-admin');
        const db = getDb();

        // 1. Create Auth user
        const authUser = await admin.default.auth().createUser({ email, password, displayName: name || email });

        // 2. Rename Firestore doc from old fake ID → real UID
        const oldRef = db.collection('users').doc(firestoreUserId);
        const oldSnap = await oldRef.get();
        const existingData = oldSnap.exists ? oldSnap.data() : {};

        const newData = {
          ...existingData,
          id:        authUser.uid,
          email:     email.toLowerCase().trim(),
          churchId:  churchId || existingData?.churchId,
          name:      name || existingData?.name,
          createdAt: Date.now(),
        };
        await db.collection('users').doc(authUser.uid).set(newData, { merge: true });

        // 3. Delete the orphaned old doc
        if (oldSnap.exists) await oldRef.delete();

        console.log(`[FixOrphan] Migrated ${firestoreUserId} → ${authUser.uid} for ${email}`);
        res.json({ success: true, oldId: firestoreUserId, newUid: authUser.uid });
      } catch (e: any) {
        res.status(400).json({ error: e.message, code: e.code });
      }
    });

    // Permanently deletes all Firebase Auth users + all Firestore data for a tenant.

    // Requires Admin SDK — must remain server-side.
    app.post('/tenant/delete', express.json(), async (req: any, res: any) => {

      const { churchId, confirmationText } = req.body || {};
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
      if (confirmationText !== 'DELETE') {
        return res.status(400).json({ error: 'Invalid confirmation. Must send confirmationText: "DELETE"' });
      }

      try {
        const admin = await import('firebase-admin');
        const db = getDb();

        // 1. Find all user records for this tenant in Firestore to get their UIDs
        const usersSnap = await db.collection('users').where('churchId', '==', churchId).get();
        const uids = usersSnap.docs.map(d => d.id);

        // 2. Delete each Firebase Auth user (Admin SDK required)
        const authErrors: string[] = [];
        for (const uid of uids) {
          try {
            await admin.default.auth().deleteUser(uid);
          } catch (authErr: any) {
            // Don't abort if one user is already gone
            if (authErr.code !== 'auth/user-not-found') {
              authErrors.push(`${uid}: ${authErr.message}`);
            }
          }
        }

        // 3. Purge all Firestore collections scoped to this churchId
        const collectionsToDelete = [
          'users',
          'attendance',
          'giving',
          'detailed_donations',
          'people',
          'groups',
          'email_campaigns',
          'email_unsubscribes',
          'sms_campaigns',
          'sms_messages',
          'sms_keywords',
          'smsNumbers',
          'smsBlockedNumbers',
          'polls',
          'poll_responses',
          'notes',
          'budgets',
          'funds',
          'pastoral_notes',
          'qr_codes',
          'workflows',
          'workflow_enrollments',
          'log_entries',
          'metrics',
          'metrics_settings',
          'registrations',
        ];

        for (const colName of collectionsToDelete) {
          const snap = await db.collection(colName).where('churchId', '==', churchId).get();
          if (snap.empty) continue;
          let batch = db.batch();
          let count = 0;
          for (const d of snap.docs) {
            batch.delete(d.ref);
            count++;
            if (count >= 450) {
              await batch.commit();
              batch = db.batch();
              count = 0;
            }
          }
          if (count > 0) await batch.commit();
        }

        // 4. Delete the church document itself
        await db.collection('churches').doc(churchId).delete();

        console.log(`[TenantDelete] Purged tenant ${churchId}. Auth users deleted: ${uids.length}. Auth errors: ${authErrors.length}`);
        res.json({
          success: true,
          deletedAuthUsers: uids.length,
          authErrors: authErrors.length > 0 ? authErrors : undefined,
        });
      } catch (e: any) {
        console.error('[TenantDelete] Error:', e?.message || e);
        res.status(500).json({ error: e?.message || 'Tenant deletion failed' });
      }
    });

    // Schedule an email campaign
    app.post('/email/schedule', express.json(), async (req: any, res: any) => {
      const { campaignId, churchId, scheduledAt, recurringFrequency } = req.body || {};
      if (!campaignId || !churchId || !scheduledAt) {
        return res.status(400).json({ error: 'Missing campaignId, churchId, or scheduledAt' });
      }
      try {
        const db = getDb();
        const updates: any = {
          status: 'scheduled',
          scheduledAt: Number(scheduledAt),
          sendAt: new Date(Number(scheduledAt)).toISOString(),
          retryCount: 0,
          lastError: null,
          updatedAt: Date.now(),
        };
        if (recurringFrequency) updates.recurringFrequency = recurringFrequency;
        else updates.recurringFrequency = null;

        await db.collection('email_campaigns').doc(campaignId).update(updates);
        res.json({ success: true, message: 'Email scheduled successfully.' });
      } catch (e: any) {
        res.status(500).json({ error: e.message || 'Failed to schedule email' });
      }
    });

    // Cancel a scheduled email (revert to draft)
    app.post('/email/cancel-schedule', express.json(), async (req: any, res: any) => {
      const { campaignId } = req.body || {};
      if (!campaignId) return res.status(400).json({ error: 'Missing campaignId' });
      try {
        const db = getDb();
        await db.collection('email_campaigns').doc(campaignId).update({
          status: 'draft',
          scheduledAt: null,
          sendAt: null,
          recurringFrequency: null,
          retryCount: 0,
          lastError: null,
          updatedAt: Date.now(),
        });
        res.json({ success: true, message: 'Schedule cancelled.' });
      } catch (e: any) {
        res.status(500).json({ error: e.message || 'Failed to cancel schedule' });
      }
    });

    // Pick winner and send remainder for A/B testing
    app.post(['/email/pick-winner', '/api/campaigns/pick-winner'], express.json(), async (req: any, res: any) => {
      const { campaignId, churchId, variantId } = req.body || {};
      if (!campaignId || !churchId) return res.status(400).json({ error: 'Missing campaignId or churchId' });
      try {
        const db = getDb();
        const result = await pickWinnerAndSendRemainder(db, campaignId, churchId, variantId);
        res.json({ success: true, ...result });
      } catch (e: any) {
        res.status(500).json({ error: e.message || 'Failed to pick winner and send remainder' });
      }
    });

    // 3. Standard Middlewares (JSON body for any other routes)
    app.use((req, res, next) => {
      if (req.path === '/webhook' || req.path === '/pco/webhook') {
        next();
      } else {
        express.json()(req, res, next);
      }
    });


    // 3. Production Static Files (MUST be before the '*' route)
    if (process.env.NODE_ENV === 'production') {
      app.use(express.static(path.join(__dirname, 'dist')));
    }

    // 4. Vite for Dev / SPA Fallback for Prod
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'custom',
      });
      app.use(vite.middlewares);
    }

    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/webhook' || req.path === '/pco/webhook') {
        return next();
      }
      try {
        if (process.env.NODE_ENV === 'production') {
          const indexPath = path.join(__dirname, 'dist', 'index.html');
          
          const bulletinMatch = req.path.match(/^\/bulletin\/(latest\/[^\/]+|[^\/]+\/[^\/]+)$/);
          if (bulletinMatch) {
            try {
              let html = await fs.promises.readFile(indexPath, 'utf-8');
              const parts = req.path.split('/').filter(Boolean);
              const db = getDb();
              let bulletinData = null;
              let churchId = '';

              if (parts[1] === 'latest') {
                churchId = parts[2];
                const snapshot = await db.collection('digital_bulletins')
                  .where('churchId', '==', churchId)
                  .where('status', '==', 'published')
                  .orderBy('publishedAt', 'desc')
                  .limit(1)
                  .get();
                if (!snapshot.empty) {
                  bulletinData = snapshot.docs[0].data();
                }
              } else {
                churchId = parts[1];
                const bulletinId = parts[2];
                if (bulletinId) {
                  const doc = await db.collection('digital_bulletins').doc(bulletinId).get();
                  if (doc.exists) {
                    const data = doc.data();
                    if (data?.churchId === churchId) {
                      bulletinData = data;
                    }
                  }
                }
              }

              if (bulletinData && churchId) {
                const churchDoc = await db.collection('churches').doc(churchId).get();
                const churchName = churchDoc.exists ? churchDoc.data()?.name || '' : '';
                const logoUrl = churchDoc.exists ? churchDoc.data()?.logoUrl || '' : '';

                const title = bulletinData.title || 'Digital Bulletin';
                const fullTitle = churchName ? `${churchName} - ${title}` : title;
                const description = 'Check out our latest updates and service plan!';
                
                const escapeAttr = (val: string) =>
                  val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const safeTitle = escapeAttr(fullTitle);
                const safeLogoUrl = /^https?:\/\/|^\//i.test(logoUrl) ? escapeAttr(logoUrl) : '';

                const ogTags = `
    <meta property="og:title" content="${safeTitle}">
    <meta property="og:description" content="${description}">
    ${safeLogoUrl ? `<meta property="og:image" content="${safeLogoUrl}">` : ''}
    <meta property="og:type" content="website">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${safeTitle}">
    <meta name="twitter:description" content="${description}">
    ${safeLogoUrl ? `<meta name="twitter:image" content="${safeLogoUrl}">` : ''}
`;
                html = html.replace('</head>', `${ogTags}</head>`);
              }
              return res.send(html);
            } catch (err) {
              console.error('Error serving dynamic index.html:', err);
              // Fallback below
            }
          }

          return res.sendFile(indexPath);
        } else {
          // Dev logic for Vite...
          next(); 
        }
      } catch (e) {
        next(e);
      }
    });

    // 5. Start Listening
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`>>> Server is listening on port ${PORT} (0.0.0.0)`);
      // Start email scheduler after server is up
      try {
        const db = getDb();
        startEmailScheduler(db as any);
      } catch (e) {
        console.warn('[EmailScheduler] Could not start scheduler:', e);
      }
      try {
        const db = getDb();
        startSyncScheduler(db as any);
      } catch (e) {
        console.warn('[SyncScheduler] Could not start scheduler:', e);
      }
      try {
        const db = getDb();
        startBillingScheduler(db as any);
        startSmsCampaignScheduler(db as any);
        startServicesReminderScheduler(db as any);
        startInfoUpdateScheduler(db as any, createServerLogger(db as any));
        startSiteYoutubeSyncScheduler(db as any);
      } catch (e) {
        console.warn('[SmsScheduler] Could not start scheduler:', e);
      }
      
      // Auto-initialize default Canva credentials in Firestore if they don't exist yet
      try {
        const db = getDb();
        const docRef = db.doc('system/settings');
        docRef.get().then((docSnap: any) => {
          const currentData = docSnap.exists ? docSnap.data() : {};
          if (!currentData.canvaClientId || !currentData.canvaClientSecret) {
            let clientId = process.env.CANVA_CLIENT_ID;
            let clientSecret = process.env.CANVA_CLIENT_SECRET;

            if (!clientId || !clientSecret) {
              try {
                // Try reading from .env.local for local dev
                const envPath = path.join(process.cwd(), '.env.local');
                if (fs.existsSync(envPath)) {
                  const envLocal = fs.readFileSync(envPath, 'utf8');
                  const idMatch = envLocal.match(/CANVA_CLIENT_ID=(.*)/);
                  const secretMatch = envLocal.match(/CANVA_CLIENT_SECRET=(.*)/);
                  if (idMatch && !clientId) clientId = idMatch[1].trim();
                  if (secretMatch && !clientSecret) clientSecret = secretMatch[1].trim();
                }
              } catch (e) {}
            }

            if (clientId && clientSecret) {
              console.log('[CanvaInit] Initializing default Canva credentials in Firestore system/settings...');
              docRef.set({
                canvaClientId: clientId,
                canvaClientSecret: clientSecret
              }, { merge: true }).then(() => {
                console.log('[CanvaInit] Default Canva credentials initialized successfully.');
              }).catch((e: any) => {
                console.error('[CanvaInit] Failed to write default Canva credentials:', e);
              });
            }
          }
        }).catch((e: any) => {
          console.error('[CanvaInit] Failed to check existing Canva credentials:', e);
        });
      } catch (e) {
        console.error('[CanvaInit] Unexpected error during Canva init:', e);
      }
    });

  } catch (error) {
    console.error("CRITICAL: Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
