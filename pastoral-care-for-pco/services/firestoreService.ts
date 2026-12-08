
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  getDoc, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  limit, 
  writeBatch,
  orderBy,
  deleteField,
  onSnapshot,
  runTransaction,
  Unsubscribe
} from './firestoreCompat';
import { db } from './firebase';
import { getAuthJsonHeaders } from './authHeaders';
import { 
    AttendanceRecord, GivingRecord, Church, User, UserRole, DetailedDonation, 
    PcoPerson, PcoGroup, PcoFund, BudgetRecord, ServicesTeam, ServicePlanSnapshot,
    ServicesDashboardData, ServicesFilter, SystemSettings, CensusStats,
    Ministry, MetricDefinition, MetricEntry, AggregatedChurchStats, LogEntry,
    PastoralNote, PrayerRequest, CheckInRecord, EmailCampaign, PcoRegistrationEvent,
    PcoRegistrationAttendee, PcoRegistrationCampus, PcoCampus,
    Poll, PollResponse, RiskChangeRecord, ChurchNote, StatusChangeRecord,
    WeatherRecord, PcoCheckInRecord, CareFollowUpLog,
    OutreachSession, OutreachSlot, DigitalBulletin,
    GroupCareSession, GroupCareSlot, GiftsTestResponse, MbtiTestResponse,
    DiscTestResponse, GivingBatch, GivingBatchFundBreakdown, QuickbooksMappingConfig,
    NewsletterWidgetConfig, NewsletterSubscriber,
    TeamChannel, TeamMessage, ChatWidgetAttachment, ChatWidgetItemClaim
} from '../types';
import { calculateServicesAnalytics, calculateAggregatedStats } from './analyticsService';

class FirestoreService {
  private handleFirestoreError(error: any) {
    console.error("Firestore Error:", error);
    throw error;
  }

  // --- Pastoral Care & Prayer Requests ---

  async getPastoralNotes(churchId: string, personId?: string): Promise<PastoralNote[]> {
    try {
      let q;
      if (personId) {
        q = query(collection(db, 'pastoral_notes'), where('churchId', '==', churchId), where('personId', '==', personId), orderBy('date', 'desc'));
      } else {
        q = query(collection(db, 'pastoral_notes'), where('churchId', '==', churchId), orderBy('date', 'desc'));
      }
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as PastoralNote);
    } catch (e) {
      return [];
    }
  }

  async savePastoralNote(note: PastoralNote) {
    try {
      await setDoc(doc(db, 'pastoral_notes', note.id), note, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async deletePastoralNote(id: string) {
    try {
      await deleteDoc(doc(db, 'pastoral_notes', id));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async getPrayerRequests(churchId: string, status?: 'Active' | 'Answered' | 'Archived'): Promise<PrayerRequest[]> {
    try {
      let q;
      if (status) {
        q = query(collection(db, 'prayer_requests'), where('churchId', '==', churchId), where('status', '==', status), orderBy('date', 'desc'));
      } else {
        q = query(collection(db, 'prayer_requests'), where('churchId', '==', churchId), orderBy('date', 'desc'));
      }
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as PrayerRequest);
    } catch (e) {
      return [];
    }
  }

  async savePrayerRequest(request: PrayerRequest) {
    try {
      await setDoc(doc(db, 'prayer_requests', request.id), request, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async deletePrayerRequest(id: string) {
    try {
      await deleteDoc(doc(db, 'prayer_requests', id));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // --- Care Follow-Up Log ---

  async getCareFollowUpLog(churchId: string): Promise<CareFollowUpLog[]> {
    try {
      const q = query(
        collection(db, 'care_followup_log'),
        where('churchId', '==', churchId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data() as CareFollowUpLog);
    } catch (e) {
      return [];
    }
  }

  async saveCareFollowUpLog(entry: CareFollowUpLog): Promise<void> {
    try {
      await setDoc(doc(db, 'care_followup_log', entry.id), entry, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // --- Church / Tenant Management ---

  async getChurch(churchId: string): Promise<Church | null> {
    try {
      const churchDoc = await getDoc(doc(db, 'churches', churchId));
      return churchDoc.exists() ? (churchDoc.data() as Church) : null;
    } catch (e) {
      this.handleFirestoreError(e);
      return null;
    }
  }

  async getAllChurches(): Promise<Church[]> {
    try {
      const snapshot = await getDocs(collection(db, 'churches'));
      return snapshot.docs.map(d => d.data() as Church);
    } catch (e) {
      this.handleFirestoreError(e);
      return [];
    }
  }

  async createChurch(id: string, name: string, subdomain: string, profileData?: Partial<Church>): Promise<Church> {
    const church: Church = {
      id,
      name,
      subdomain,
      pcoConnected: false,
      lastSyncTimestamp: 0,
      ...profileData
    };
    await setDoc(doc(db, 'churches', id), church, { merge: true });
    return church;
  }

  async updateChurch(churchId: string, updates: Partial<Church>) {
    try {
      const churchRef = doc(db, 'churches', churchId);
      await setDoc(churchRef, updates, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async disconnectCanva(churchId: string) {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'integrations', 'canva'));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  /**
   * Persists the computed active people count to the Church document.
   * Called after computeActivePeopleCount() returns a result.
   */
  async updateActivePeopleCount(churchId: string, count: number): Promise<void> {
    try {
      const churchRef = doc(db, 'churches', churchId);
      await setDoc(churchRef, {
        activePeopleCount: count,
        activePeopleLastCalculatedAt: Date.now(),
      }, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async flushSyncedData(churchId: string): Promise<void> {
    try {
        console.log(`Flushing synced PCO data for tenant: ${churchId}`);
        // Only flush collections that are populated by the PCO Sync process
        const collectionsToPurge = [
            'people', 
            'groups', 
            'attendance', 
            'detailed_donations', 
            'funds', 
            'teams', 
            'service_plans',
            'pco_registrations',
            'weather'
        ];

        for (const colName of collectionsToPurge) {
            const q = query(collection(db, colName), where('churchId', '==', churchId));
            const snapshot = await getDocs(q);
            
            if (snapshot.empty) continue;

            // Batch deletes in chunks
            const chunk = 400;
            for (let i = 0; i < snapshot.docs.length; i += chunk) {
                const batch = writeBatch(db);
                snapshot.docs.slice(i, i + chunk).forEach(doc => {
                    batch.delete(doc.ref);
                });
                await batch.commit();
            }
            console.log(`Flushed ${snapshot.size} docs from ${colName}`);
        }

        // Reset sync timestamp but keep connection
        await updateDoc(doc(db, 'churches', churchId), { 
            lastSyncTimestamp: deleteField()
        });
        console.log(`Flush complete for tenant: ${churchId}`);

    } catch (e) {
        this.handleFirestoreError(e);
    }
  }

  async deleteChurchAndData(churchId: string): Promise<void> {
    try {
        console.log(`Starting full purge for tenant: ${churchId}`);
        
        // List of all collections that store tenant-specific data with a 'churchId' field
        const collectionsToPurge = [
            'people', 
            'groups', 
            'attendance', 
            'detailed_donations', 
            'funds', 
            'budgets', 
            'teams', 
            'service_plans', 
            'users', // Users are also tenant-scoped via churchId
            'metric_entries', 
            'metric_definitions', 
            'ministries',
            'weather'
        ];

        for (const colName of collectionsToPurge) {
            const q = query(collection(db, colName), where('churchId', '==', churchId));
            const snapshot = await getDocs(q);
            
            if (snapshot.empty) continue;

            // Batch deletes in chunks of 400 (Firestore limit is 500)
            const chunk = 400;
            for (let i = 0; i < snapshot.docs.length; i += chunk) {
                const batch = writeBatch(db);
                snapshot.docs.slice(i, i + chunk).forEach(doc => {
                    batch.delete(doc.ref);
                });
                await batch.commit();
            }
            console.log(`Purged ${snapshot.size} docs from ${colName}`);
        }

        // Finally, delete the church document itself
        await deleteDoc(doc(db, 'churches', churchId));
        console.log(`Tenant ${churchId} deleted successfully.`);

    } catch (e) {
        this.handleFirestoreError(e);
    }
  }

  async deleteDonations(churchId: string, ids: string[]): Promise<void> {
      try {
          if (ids.length === 0) return;
          console.log(`Deleting ${ids.length} obsolete donation records for ${churchId}...`);
          
          const chunk = 400;
          for (let i = 0; i < ids.length; i += chunk) {
              const batch = writeBatch(db);
              ids.slice(i, i + chunk).forEach(id => {
                  batch.delete(doc(db, 'detailed_donations', id));
              });
              await batch.commit();
          }
          console.log("Deletion complete.");
      } catch (e) {
          this.handleFirestoreError(e);
      }
  }

  async resetAllSubscriptions(): Promise<void> {
      try {
          const snapshot = await getDocs(collection(db, 'churches'));
          const batch = writeBatch(db);
          let count = 0;

          snapshot.docs.forEach((docSnap) => {
              batch.update(docSnap.ref, {
                  subscription: {
                      status: 'canceled',
                      planId: 'free',
                      currentPeriodEnd: Date.now(),
                      customerId: null 
                  }
              });
              count++;
          });

          if (count > 0) {
              await batch.commit();
          }
          console.log(`Reset subscriptions for ${count} tenants.`);
      } catch (e) {
          this.handleFirestoreError(e);
      }
  }

  // --- User Management ---

  async getUserProfile(uid: string): Promise<User | null> {
    try {
      const userDoc = await getDoc(doc(db, 'users', uid));
      return userDoc.exists() ? ({ ...userDoc.data(), id: userDoc.id } as User) : null;
    } catch (e) {
      this.handleFirestoreError(e);
      return null;
    }
  }

  async createUserProfile(user: User): Promise<void> {
      try {
          await setDoc(doc(db, 'users', user.id), user, { merge: true });
      } catch (e) {
          this.handleFirestoreError(e);
      }
  }

  async createTenantUser(churchId: string, userData: any): Promise<void> {
      // Uses the server-side /user/create endpoint which calls Firebase Admin SDK.
      // This creates the Auth account AND the Firestore profile atomically,
      // without logging out the currently signed-in admin.
      const res = await fetch('/user/create', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({
              churchId,
              name:               userData.name,
              email:              userData.email,
              password:           userData.password,
              roles:              userData.roles,
              allowedCampuses:    userData.allowedCampuses,
              mustChangePassword: userData.mustChangePassword ?? true,
          }),
      });
      const text = await res.text();
      let json: any;
      try { json = JSON.parse(text); } catch { throw new Error(`Server error: ${text}`); }
      if (!res.ok) {
          // Rethrow with the Firebase Auth error code so the UI can handle it
          const err: any = new Error(json.error || `Failed to create user (${res.status})`);
          err.code = json.code;
          throw err;
      }
  }

  async setUserMustChangePassword(uid: string, mustChange: boolean): Promise<void> {
      try {
          await updateDoc(doc(db, 'users', uid), { mustChangePassword: mustChange });
      } catch (e) {
          this.handleFirestoreError(e);
          throw e;
      }
  }

  async completeUserPasswordChange(uid: string): Promise<void> {
      try {
          await updateDoc(doc(db, 'users', uid), {
              mustChangePassword: false,
              passwordChangedAt: Date.now(),
          });
      } catch (e) {
          this.handleFirestoreError(e);
          throw e;
      }
  }


  async updateUserLastLogin(uid: string) {
      try {
          await updateDoc(doc(db, 'users', uid), { lastLogin: Date.now() });
      } catch (e) {
          // ignore
      }
  }

  /** Persists the user's dashboard section order / collapsed set. */
  async updateDashboardPreferences(userId: string, prefs: import('../types').DashboardPreferences): Promise<void> {
      try {
          await updateDoc(doc(db, 'users', userId), { dashboardPreferences: prefs } as any);
      } catch (e) { this.handleFirestoreError(e); }
  }

  async updateUserPreferences(uid: string, preferences: Record<string, string[]>) {
      try {
          await updateDoc(doc(db, 'users', uid), { widgetPreferences: preferences });
      } catch (e) {
          this.handleFirestoreError(e);
      }
  }

  async updateUserTourCompleted(uid: string, timestamp: number = Date.now()) {
      try {
          await updateDoc(doc(db, 'users', uid), { onboardingTourCompletedAt: timestamp });
      } catch (e) {
          // non-critical; ignore
      }
  }

  async updateUserTheme(uid: string, theme: 'traditional' | 'dark') {
      try {
          await updateDoc(doc(db, 'users', uid), { theme });
      } catch (e) {
          this.handleFirestoreError(e);
      }
  }

  async updateUserRoles(uid: string, newRoles: UserRole[]) {
    try {
      const userRef = doc(db, 'users', uid);
      await updateDoc(userRef, { roles: newRoles });
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deleteUser(uid: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'users', uid));
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async findUserByEmail(email: string): Promise<User | null> {
    try {
      const q = query(collection(db, 'users'), where('email', '==', email.toLowerCase().trim()), limit(1));
      const snapshot = await getDocs(q);
      if (snapshot.empty) return null;
      return { ...snapshot.docs[0].data(), id: snapshot.docs[0].id } as User;
    } catch (e) {
      this.handleFirestoreError(e);
      return null;
    }
  }

  async getUsersByChurch(churchId: string): Promise<User[]> {
    try {
      const q = query(collection(db, 'users'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as User));
    } catch (e) {
      this.handleFirestoreError(e);
      return [];
    }
  }

  async getAllUsersAcrossTenants(): Promise<User[]> {
    try {
      const snapshot = await getDocs(collection(db, 'users'));
      return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as User));
    } catch (e) {
      this.handleFirestoreError(e);
      return [];
    }
  }

  async getSystemAdmins(): Promise<User[]> {
      try {
          const q = query(collection(db, 'users'), where('roles', 'array-contains', 'System Administration'));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as User));
      } catch (e) {
          this.handleFirestoreError(e);
          return [];
      }
  }

  // --- Data Accessors ---

  async getPeople(churchId: string): Promise<PcoPerson[]> {
      try {
          const q = query(collection(db, 'people'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoPerson);
      } catch (e) { return []; }
  }

  async getPeopleNeedsGeocoding(churchId: string): Promise<PcoPerson[]> {
      try {
          const q = query(
              collection(db, 'people'), 
              where('churchId', '==', churchId),
              where('needsGeocoding', '==', true)
          );
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoPerson);
      } catch (e) { 
          console.error('[FirestoreService] getPeopleNeedsGeocoding failed:', e);
          return []; 
      }
  }

  async updatePersonFields(personId: string, updates: Partial<PcoPerson>): Promise<void> {
      try {
          const ref = doc(db, 'people', personId);
          await updateDoc(ref, updates as any);
      } catch (e) {
          this.handleFirestoreError(e);
          throw e;
      }
  }

  /**
   * Batch-updates the `checkInCount` field on person documents.
   * @param churchId The church tenant ID
   * @param counts Map of { [personId]: checkInCount }
   */
  async updatePeopleCheckInCounts(churchId: string, counts: Record<string, number>): Promise<void> {
      try {
          const entries = Object.entries(counts);
          const CHUNK = 400;
          for (let i = 0; i < entries.length; i += CHUNK) {
              const batch = writeBatch(db);
              entries.slice(i, i + CHUNK).forEach(([personId, count]) => {
                  const ref = doc(db, 'people', personId);
                  batch.update(ref, { checkInCount: count });
              });
              await batch.commit();
          }
          console.log(`[Firestore] Updated checkInCount for ${entries.length} people in church ${churchId}`);
      } catch (e) {
          // Non-fatal — log and continue
          console.warn('[Firestore] updatePeopleCheckInCounts failed:', e);
      }
  }

  async getPersonRiskTimeline(churchId: string, personId: string): Promise<RiskChangeRecord[]> {
      try {
          const q = query(
              collection(db, 'risk_changes'),
              where('churchId', '==', churchId),
              where('personId', '==', personId),
              orderBy('timestamp', 'desc')
          );
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as RiskChangeRecord);
      } catch (e) {
          console.warn('[Firestore] getPersonRiskTimeline failed:', e);
          return [];
      }
  }

  async getRecentRiskChanges(churchId: string, daysBack: number = 30): Promise<RiskChangeRecord[]> {
      try {
          const since = new Date();
          since.setDate(since.getDate() - daysBack);
          const threshold = since.getTime();
          
          const q = query(
              collection(db, 'risk_changes'), 
              where('churchId', '==', churchId),
              where('timestamp', '>=', threshold),
              orderBy('timestamp', 'desc')
          );
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as RiskChangeRecord);
      } catch (e) { 
          console.warn('[Firestore] getRecentRiskChanges failed:', e);
          return []; 
      }
  }

  async upsertRiskChanges(changes: RiskChangeRecord[]): Promise<void> {
      try {
          if (!changes || changes.length === 0) return;
          const CHUNK = 400;
          for (let i = 0; i < changes.length; i += CHUNK) {
              const batch = writeBatch(db);
              changes.slice(i, i + CHUNK).forEach(change => {
                  const safeChange = this.deepSanitize(change);
                  const ref = doc(db, 'risk_changes', change.id);
                  batch.set(ref, safeChange, { merge: true });
              });
              await batch.commit();
          }
          console.log(`[Firestore] Upserted ${changes.length} risk changes`);
      } catch (e) {
          console.warn('[Firestore] upsertRiskChanges failed:', e);
      }
  }

  async getRecentStatusChanges(churchId: string, daysBack: number = 365): Promise<StatusChangeRecord[]> {
      try {
          const since = new Date();
          since.setDate(since.getDate() - daysBack);
          const threshold = since.getTime();
          
          const q = query(
              collection(db, 'status_changes'), 
              where('churchId', '==', churchId),
              where('timestamp', '>=', threshold),
              orderBy('timestamp', 'desc')
          );
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as StatusChangeRecord);
      } catch (e) { 
          console.warn('[Firestore] getRecentStatusChanges failed:', e);
          return []; 
      }
  }

  async upsertStatusChanges(changes: StatusChangeRecord[]): Promise<void> {
      try {
          if (!changes || changes.length === 0) return;
          const CHUNK = 400;
          for (let i = 0; i < changes.length; i += CHUNK) {
              const batch = writeBatch(db);
              changes.slice(i, i + CHUNK).forEach(change => {
                  const safeChange = this.deepSanitize(change);
                  const ref = doc(db, 'status_changes', change.id);
                  batch.set(ref, safeChange, { merge: true });
              });
              await batch.commit();
          }
          console.log(`[Firestore] Upserted ${changes.length} status changes`);
      } catch (e) {
          console.warn('[Firestore] upsertStatusChanges failed:', e);
      }
  }


  async getGroups(churchId: string): Promise<PcoGroup[]> {
      try {
          const q = query(collection(db, 'groups'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoGroup);
      } catch (e) { return []; }
  }

  async getAttendance(churchId: string): Promise<AttendanceRecord[]> {
    try {
      const q = query(collection(db, 'attendance'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as AttendanceRecord).sort((a, b) => a.date.localeCompare(b.date));
    } catch (e) { return []; }
  }

  async getWeather(churchId: string): Promise<WeatherRecord[]> {
    try {
      const q = query(collection(db, 'weather'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as WeatherRecord).sort((a, b) => a.date.localeCompare(b.date));
    } catch (e) { return []; }
  }

  async getWeatherForDateRange(churchId: string, start: string, end: string): Promise<WeatherRecord[]> {
    try {
      const q = query(
        collection(db, 'weather'),
        where('churchId', '==', churchId),
        where('date', '>=', start),
        where('date', '<=', end)
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as WeatherRecord);
    } catch (e) { return []; }
  }

  async getDetailedDonations(churchId: string): Promise<DetailedDonation[]> {
    try {
      const q = query(collection(db, 'detailed_donations'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as DetailedDonation).sort((a, b) => b.date.localeCompare(a.date));
    } catch (e) { return []; }
  }

  async getAggregatedGiving(churchId: string, limitMonths: number = 12): Promise<import('../types').AggregatedGivingMetric[]> {
      try {
          const q = query(
              collection(db, 'analytics_giving'), 
              where('churchId', '==', churchId),
              orderBy('month', 'desc'),
              limit(limitMonths)
          );
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as import('../types').AggregatedGivingMetric).sort((a,b) => a.month.localeCompare(b.month));
      } catch (e) { return []; }
  }

  async hasGivingData(churchId: string): Promise<boolean> {
      try {
          const q = query(collection(db, 'detailed_donations'), where('churchId', '==', churchId), limit(1));
          const snapshot = await getDocs(q);
          return !snapshot.empty;
      } catch (e) {
          return false;
      }
  }

  async getFunds(churchId: string): Promise<PcoFund[]> {
      try {
          const q = query(collection(db, 'funds'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoFund);
      } catch (e) { return []; }
  }

  async getBudgets(churchId: string): Promise<BudgetRecord[]> {
      try {
          const q = query(collection(db, 'budgets'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as BudgetRecord);
      } catch (e) { return []; }
  }

  async getServicesTeams(churchId: string): Promise<ServicesTeam[]> {
      try {
          const q = query(collection(db, 'teams'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as ServicesTeam);
      } catch (e) { return []; }
  }

  async getServicePlans(churchId: string): Promise<ServicePlanSnapshot[]> {
      try {
          const q = query(collection(db, 'service_plans'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as ServicePlanSnapshot);
      } catch (e) { return []; }
  }

  async getServicesAnalytics(churchId: string, filter: ServicesFilter): Promise<ServicesDashboardData> {
      // In a real optimized scenario, this might fetch a pre-calculated document.
      // Here we fetch raw data and calculate on client/server boundary to emulate a service.
      const [plans, teams, attendance] = await Promise.all([
          this.getServicePlans(churchId),
          this.getServicesTeams(churchId),
          this.getAttendance(churchId)
      ]);
      return calculateServicesAnalytics(plans, teams, attendance, filter);
  }

  // --- Data Mutation (Batch Upserts) ---

  /**
   * Recursively sanitizes objects for Firestore:
   * 1. Strips out undefined values (so Firestore rejects nothing, and merge-writes preserve existing fields).
   * 2. Preserves null, primitives, arrays, and nested objects.
   */
  private deepSanitize(obj: any): any {
      if (obj === undefined) return undefined;
      if (obj === null || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) return obj.map(item => this.deepSanitize(item)).filter(item => item !== undefined);
      const sanitized: Record<string, any> = {};
      for (const [key, value] of Object.entries(obj)) {
          if (value !== undefined) {
              const cleaned = this.deepSanitize(value);
              if (cleaned !== undefined) {
                  sanitized[key] = cleaned;
              }
          }
      }
      return sanitized;
  }

  async upsertPeople(records: PcoPerson[]) { await this.batchUpsert('people', records); }
  async upsertGroups(records: PcoGroup[]) { await this.batchUpsert('groups', records); }
  async upsertAttendance(records: AttendanceRecord[]) { await this.batchUpsert('attendance', records); }
  async upsertCheckIns(records: CheckInRecord[]) { await this.batchUpsert('check_ins', records); }
  async upsertDetailedDonations(records: DetailedDonation[]) { await this.batchUpsert('detailed_donations', records); }
  async upsertFunds(records: PcoFund[]) { await this.batchUpsert('funds', records); }
  async upsertGivingBatches(records: GivingBatch[]) { await this.batchUpsert('giving_batches', records); }

  async getGivingBatches(churchId: string): Promise<GivingBatch[]> {
    try {
      const q = query(collection(db, 'giving_batches'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      const batches = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as GivingBatch));
      return batches.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (e) {
      console.error('Error fetching giving batches:', e);
      return [];
    }
  }

  async updateGivingBatch(churchId: string, batchId: string, updates: Partial<GivingBatch>): Promise<void> {
    const docRef = doc(db, 'giving_batches', batchId);
    await updateDoc(docRef, this.deepSanitize(updates));
  }

  async deleteGivingBatch(batchId: string): Promise<void> {
    try {
      const docRef = doc(db, 'giving_batches', batchId);
      await deleteDoc(docRef);
    } catch (e) {
      console.error(`Error deleting giving batch ${batchId}:`, e);
      this.handleFirestoreError(e);
    }
  }

  async unbundleGivingBatch(churchId: string, batchId: string): Promise<number> {
    try {
      // 1. Find all donations tagged with this batchId
      const q = query(
        collection(db, 'detailed_donations'),
        where('churchId', '==', churchId),
        where('batchId', '==', batchId)
      );
      const snap = await getDocs(q);
      const donationIds = snap.docs.map(d => d.id);

      // 2. Unassign batch fields from donations
      const CHUNK = 400;
      for (let i = 0; i < donationIds.length; i += CHUNK) {
        const chunk = donationIds.slice(i, i + CHUNK);
        const wBatch = writeBatch(db);
        chunk.forEach(id => {
          const dRef = doc(db, 'detailed_donations', id);
          wBatch.update(dRef, {
            batchId: null,
            batchName: null,
            stripePayoutId: null,
            stripe_payout_id: null,
            paidOutDate: null,
            paid_out_date: null
          });
        });
        await wBatch.commit();
      }

      // 3. Delete the giving batch document
      const batchRef = doc(db, 'giving_batches', batchId);
      await deleteDoc(batchRef);

      return donationIds.length;
    } catch (e) {
      console.error(`Error unbundling giving batch ${batchId}:`, e);
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deleteGivingBatches(batchIds: string[]): Promise<void> {
    if (!batchIds.length) return;
    try {
      const CHUNK = 400;
      for (let i = 0; i < batchIds.length; i += CHUNK) {
        const chunk = batchIds.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        chunk.forEach(id => batch.delete(doc(db, 'giving_batches', id)));
        await batch.commit();
      }
    } catch (e) {
      console.error('Error deleting giving batches batch:', e);
      this.handleFirestoreError(e);
    }
  }

  async getUnbatchedOnlineDonations(churchId: string, sinceDate?: string, includeBatched: boolean = false): Promise<DetailedDonation[]> {
    try {
      let q = query(
        collection(db, 'detailed_donations'),
        where('churchId', '==', churchId)
      );
      const snap = await getDocs(q);
      const donations: DetailedDonation[] = [];
      snap.forEach(d => {
        const data = d.data() as DetailedDonation;
        if (includeBatched || !data.batchId) {
          const isTithely = /tithely|tithe\.ly/i.test(data.paymentMethod || '') ||
            /tithely|tithe\.ly/i.test(data.paymentSource || '') ||
            /tithely|tithe\.ly/i.test(data.batchName || '') ||
            (data.labels && data.labels.some(l => /tithely|tithe\.ly/i.test(l)));
          if (!isTithely) {
            const isOnline = (data.fee != null && Math.abs(data.fee) > 0) ||
              (data.paymentSource && /stripe|card|ach|online/i.test(data.paymentSource)) ||
              (data.paymentMethod && /card|ach|stripe/i.test(data.paymentMethod)) ||
              !!data.stripe_payout_id || !!data.stripePayoutId;
            if (isOnline) {
              if (!sinceDate || (data.date || '').slice(0, 10) >= sinceDate) {
                donations.push({ id: d.id, ...data });
              }
            }
          }
        }
      });
      return donations.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (e) {
      console.error('Error fetching unbatched online donations:', e);
      return [];
    }
  }

  async createCustomPayoutBatch(churchId: string, batch: GivingBatch, donationIds: string[]): Promise<GivingBatch> {
    try {
      const donationIdSet = new Set(donationIds);

      // 1. Identify which other batches currently hold any of these donations
      const allChurchDonations = await this.getDetailedDonations(churchId);
      const affectedOldBatchIds = new Set<string>();

      allChurchDonations.forEach(d => {
        if (donationIdSet.has(d.id) && d.batchId && d.batchId !== batch.id) {
          affectedOldBatchIds.add(d.batchId);
        }
      });

      // 2. Save Batch to giving_batches
      const batchRef = doc(db, 'giving_batches', batch.id);
      await setDoc(batchRef, this.deepSanitize(batch), { merge: true });

      // 3. Update existing church donations to assign batchId, batchName, stripePayoutId, paid_out_date
      const existingDonationIdSet = new Set(allChurchDonations.map(d => d.id));
      const validExistingUniqueIds = Array.from(new Set(donationIds)).filter(id => existingDonationIdSet.has(id));

      const CHUNK = 400;
      for (let i = 0; i < validExistingUniqueIds.length; i += CHUNK) {
        const chunk = validExistingUniqueIds.slice(i, i + CHUNK);
        const wBatch = writeBatch(db);
        chunk.forEach(id => {
          const dRef = doc(db, 'detailed_donations', id);
          wBatch.update(dRef, {
            batchId: batch.id,
            batchName: batch.name,
            stripePayoutId: batch.stripePayoutId || null,
            stripe_payout_id: batch.stripePayoutId || null,
            paidOutDate: batch.paidOutDate || null,
            paid_out_date: batch.paidOutDate || null
          });
        });
        await wBatch.commit();
      }

      // 4. Update or prune any un-synced batches that previously contained these donations
      if (affectedOldBatchIds.size > 0) {
        const existingBatches = await this.getGivingBatches(churchId);
        const batchMap = new Map<string, GivingBatch>();
        existingBatches.forEach(b => batchMap.set(b.id, b));

        for (const oldBatchId of Array.from(affectedOldBatchIds)) {
          const oldBatch = batchMap.get(oldBatchId);
          // Never modify batches that have already been deposited to QuickBooks Online
          if (!oldBatch || oldBatch.status === 'synced_to_qbo' || oldBatch.quickbooksDepositId) {
            continue;
          }

          const remaining = allChurchDonations.filter(d => d.batchId === oldBatchId && !donationIdSet.has(d.id));

          if (remaining.length === 0) {
            await deleteDoc(doc(db, 'giving_batches', oldBatchId));
          } else {
            const fundGroups = new Map<string, {
              fundId: string;
              fundName: string;
              campusId?: string | null;
              campusName?: string | null;
              gross: number;
              fee: number;
              count: number;
            }>();
            let totalGross = 0;
            let totalFee = 0;

            remaining.forEach(d => {
              const fId = d.fundId || 'unassigned';
              const fName = d.fundName || 'Unassigned';
              const cId = d.campusId || null;
              const cName = d.campusName || null;
              const groupKey = cId ? `${cId}_${fId}` : fId;

              const cur = fundGroups.get(groupKey) || {
                fundId: fId,
                fundName: fName,
                campusId: cId,
                campusName: cName,
                gross: 0,
                fee: 0,
                count: 0
              };
              const dFee = Math.abs(d.fee || 0);
              cur.gross += d.amount || 0;
              cur.fee += dFee;
              cur.count += 1;
              fundGroups.set(groupKey, cur);

              totalGross += d.amount || 0;
              totalFee += dFee;
            });

            const round2 = (n: number) => Math.round(n * 100) / 100;
            const gross = round2(totalGross);
            const fees = round2(totalFee);
            const net = round2(gross - fees);

            const fundsBreakdown: GivingBatchFundBreakdown[] = Array.from(fundGroups.values()).map(data => ({
              fundId: data.fundId,
              fundName: data.fundName,
              campusId: data.campusId,
              campusName: data.campusName,
              grossAmount: round2(data.gross),
              feeAmount: round2(data.fee),
              netAmount: round2(data.gross - data.fee),
              donationCount: data.count
            })).sort((a, b) => b.grossAmount - a.grossAmount);

            const oldBatchRef = doc(db, 'giving_batches', oldBatchId);
            await updateDoc(oldBatchRef, {
              totalGross: gross,
              totalFees: fees,
              totalNet: net,
              donationCount: remaining.length,
              fundsBreakdown
            });
          }
        }
      }

      return batch;
    } catch (e) {
      console.error('Error creating custom payout batch:', e);
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async getQuickbooksMapping(churchId: string): Promise<QuickbooksMappingConfig | null> {
    try {
      const docRef = doc(db, 'churches', churchId, 'quickbooks_mapping', 'config');
      const snap = await getDoc(docRef);
      return snap.exists() ? (snap.data() as QuickbooksMappingConfig) : null;
    } catch (e) {
      console.error('Error getting QuickBooks mapping:', e);
      return null;
    }
  }

  async saveQuickbooksMapping(churchId: string, mapping: QuickbooksMappingConfig): Promise<void> {
    const docRef = doc(db, 'churches', churchId, 'quickbooks_mapping', 'config');
    await setDoc(docRef, this.deepSanitize(mapping), { merge: true });
  }
  async upsertServicesTeams(records: ServicesTeam[]) { await this.batchUpsert('teams', records); }
  async upsertServicePlans(records: ServicePlanSnapshot[]) { await this.batchUpsert('service_plans', records); }
  async upsertRegistrations(records: PcoRegistrationEvent[]) { await this.batchUpsert('pco_registrations', records); }
  async upsertRegistrationAttendees(records: PcoRegistrationAttendee[]) { await this.batchUpsert('pco_registration_attendees', records); }
  async upsertRegistrationCampuses(records: PcoRegistrationCampus[]) { await this.batchUpsert('pco_registration_campuses', records); }
  async upsertCampuses(records: PcoCampus[]) { await this.batchUpsert('pco_campuses', records); }
  async upsertWeather(records: WeatherRecord[]) { await this.batchUpsert('weather', records); }

  /**
   * Clears all pco_registrations AND pco_registration_attendees for a tenant.
   * Called before a full-replace sync.
   */
  async clearRegistrations(churchId: string): Promise<void> {
      const clearCollection = async (colName: string) => {
          try {
              const q = query(collection(db, colName), where('churchId', '==', churchId));
              const snapshot = await getDocs(q);
              if (snapshot.empty) return;
              const CHUNK = 400;
              for (let i = 0; i < snapshot.docs.length; i += CHUNK) {
                  const batch = writeBatch(db);
                  snapshot.docs.slice(i, i + CHUNK).forEach(d => batch.delete(d.ref));
                  await batch.commit();
              }
              console.log(`[Firestore] Cleared ${snapshot.size} docs from ${colName} for tenant ${churchId}`);
          } catch (e) {
              console.warn(`[Firestore] clear ${colName} failed (non-fatal):`, e);
          }
      };
      await clearCollection('pco_registrations');
      await clearCollection('pco_registration_attendees');
  }

  async getRegistrations(churchId: string): Promise<PcoRegistrationEvent[]> {
      try {
          const q = query(
              collection(db, 'pco_registrations'),
              where('churchId', '==', churchId)
          );
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => d.data() as PcoRegistrationEvent)
              .sort((a, b) => {
                  if (!a.startsAt) return 1;
                  if (!b.startsAt) return -1;
                  return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
              });
      } catch (e) { return []; }
  }

  async getRegistrationAttendees(churchId: string, eventId?: string): Promise<PcoRegistrationAttendee[]> {
      try {
          const constraints: any[] = [where('churchId', '==', churchId)];
          if (eventId) constraints.push(where('eventId', '==', eventId));
          const q = query(collection(db, 'pco_registration_attendees'), ...constraints);
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoRegistrationAttendee);
      } catch (e) { return []; }
  }

  async getRegistrationCampuses(churchId: string): Promise<PcoRegistrationCampus[]> {
      try {
          const q = query(collection(db, 'pco_registration_campuses'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoRegistrationCampus);
      } catch (e) { return []; }
  }

  async getCampuses(churchId: string): Promise<PcoCampus[]> {
      try {
          const q = query(collection(db, 'pco_campuses'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as PcoCampus);
      } catch (e) { return []; }
  }
  
  async saveBudget(budget: BudgetRecord) {
      await setDoc(doc(db, 'budgets', budget.id), budget, { merge: true });
  }

  private async batchUpsert(collectionName: string, records: any[]) {
    try {
      let batch = writeBatch(db);
      let count = 0;
      for (const record of records) {
        const ref = doc(db, collectionName, record.id);
        // Sanitize: Firestore rejects undefined values — convert all to null
        const safe = this.deepSanitize(record);
        batch.set(ref, safe, { merge: true });
        count++;
        if (count >= 450) {
            await batch.commit();
            batch = writeBatch(db);
            count = 0;
        }
      }
      if (count > 0) await batch.commit();
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }


  // --- System Settings & Benchmarks ---

  async getSystemSettings(): Promise<SystemSettings> {
      try {
          const docSnap = await getDoc(doc(db, 'system', 'settings'));
          return docSnap.exists() ? (docSnap.data() as SystemSettings) : {};
      } catch (e) { return {}; }
  }

  async saveSystemSettings(settings: SystemSettings) {
      try {
          await setDoc(doc(db, 'system', 'settings'), settings, { merge: true });
      } catch (e) { this.handleFirestoreError(e); }
  }

  async updateCensusCache(churchId: string, data: CensusStats, sourceUrl: string, city: string, state: string) {
      try {
          await updateDoc(doc(db, 'churches', churchId), {
              censusCache: {
                  lastUpdated: Date.now(),
                  data,
                  sourceUrl,
                  city,
                  state
              }
          });
      } catch (e) { console.error("Census cache update failed", e); }
  }

  async getAggregatedStats(): Promise<AggregatedChurchStats[]> {
      try {
          const q = query(collection(db, 'aggregated_stats'));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as AggregatedChurchStats);
      } catch (e) { return []; }
  }

  async recalculateGlobalBenchmarks() {
      // 1. Fetch all churches with metrics sharing enabled
      const churchesSnapshot = await getDocs(query(collection(db, 'churches'), where('metricsSharingEnabled', '==', true)));
      const churches = churchesSnapshot.docs.map(d => d.data() as Church);

      const batch = writeBatch(db);
      let count = 0;

      for (const church of churches) {
          // 2. Fetch data for each church
          const [people, donations, groups, teams] = await Promise.all([
              this.getPeople(church.id),
              this.getDetailedDonations(church.id),
              this.getGroups(church.id),
              this.getServicesTeams(church.id)
          ]);

          // 3. Calculate Stats
          const stats = calculateAggregatedStats(church.id, people, donations, groups, teams);

          // 4. Save to aggregated_stats collection
          const ref = doc(db, 'aggregated_stats', church.id);
          batch.set(ref, stats);
          count++;
      }

      if (count > 0) await batch.commit();
      console.log(`Updated benchmarks for ${count} tenants.`);
  }

  // --- Metrics Module ---

  async getMinistries(churchId: string): Promise<Ministry[]> {
      try {
          const q = query(collection(db, 'ministries'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as Ministry);
      } catch (e) { return []; }
  }

  async saveMinistry(ministry: Ministry) {
      await setDoc(doc(db, 'ministries', ministry.id), ministry, { merge: true });
  }

  async deleteMinistry(id: string) {
      await deleteDoc(doc(db, 'ministries', id));
  }

  async getMetricDefinitions(churchId: string): Promise<MetricDefinition[]> {
      try {
          const q = query(collection(db, 'metric_definitions'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as MetricDefinition);
      } catch (e) { return []; }
  }

  async saveMetricDefinition(def: MetricDefinition) {
      await setDoc(doc(db, 'metric_definitions', def.id), def, { merge: true });
  }

  async deleteMetricDefinition(id: string) {
      await deleteDoc(doc(db, 'metric_definitions', id));
  }

  async getMetricEntries(churchId: string): Promise<MetricEntry[]> {
      try {
          // Typically we might limit this by date, but for now fetch all
          const q = query(collection(db, 'metric_entries'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as MetricEntry);
      } catch (e) { return []; }
  }

  async saveMetricEntry(entry: MetricEntry) {
      await setDoc(doc(db, 'metric_entries', entry.id), entry, { merge: true });
  }

  // --- Email Campaigns ---

  async getEmailCampaigns(churchId: string): Promise<EmailCampaign[]> {
      try {
          // NOTE: No orderBy here — compound queries (where + orderBy) require a
          // composite Firestore index. If the index is missing, Firestore throws and
          // the catch silently returns []. Sort in-memory instead.
          const q = query(collection(db, 'email_campaigns'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => d.data() as EmailCampaign)
              .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      } catch (e) {
          console.error('[FirestoreService] getEmailCampaigns failed:', e);
          return [];
      }
  }

  async saveEmailCampaign(campaign: EmailCampaign): Promise<void> {
      try {
          // Strip undefined values — Firestore rejects them
          const safe = { ...campaign };
          await setDoc(doc(db, 'email_campaigns', campaign.id), safe);
      } catch (e) {
          console.error('[FirestoreService] saveEmailCampaign failed:', e);
          throw e;
      }
  }

  async updateEmailCampaign(campaignId: string, updates: Partial<EmailCampaign>): Promise<void> {
      try {
          const safe = { ...updates, updatedAt: Date.now() };
          await updateDoc(doc(db, 'email_campaigns', campaignId), safe);
      } catch (e) {
          console.error('[FirestoreService] updateEmailCampaign failed:', e);
          throw e;
      }
  }

  async deleteEmailCampaign(campaignId: string): Promise<void> {
      try {
          await deleteDoc(doc(db, 'email_campaigns', campaignId));
      } catch (e) { this.handleFirestoreError(e); }
  }

  // --- Saved Email Templates ---

  async getEmailTemplates(churchId: string): Promise<import('../types').SavedEmailTemplate[]> {
      try {
          const q = query(collection(db, 'email_templates'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => d.data() as import('../types').SavedEmailTemplate)
              .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
      } catch (e) {
          console.error('[FirestoreService] getEmailTemplates failed:', e);
          return [];
      }
  }

  async saveEmailTemplate(template: import('../types').SavedEmailTemplate): Promise<void> {
      try {
          const clean = JSON.parse(JSON.stringify(template));
          await setDoc(doc(db, 'email_templates', template.id), clean);
      } catch (e) {
          console.error('[FirestoreService] saveEmailTemplate failed:', e);
          throw e;
      }
  }

  async deleteEmailTemplate(templateId: string): Promise<void> {
      try {
          await deleteDoc(doc(db, 'email_templates', templateId));
      } catch (e) { this.handleFirestoreError(e); }
  }

  // --- Email Unsubscribes ---

  async getEmailUnsubscribes(churchId: string): Promise<import('../types').EmailUnsubscribe[]> {
      try {
          const q = query(collection(db, 'email_unsubscribes'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => d.data() as import('../types').EmailUnsubscribe)
              .sort((a, b) => (b.unsubscribedAt || 0) - (a.unsubscribedAt || 0));
      } catch (e) {
          console.error('[FirestoreService] getEmailUnsubscribes failed:', e);
          return [];
      }
  }

  async saveEmailUnsubscribe(unsub: import('../types').EmailUnsubscribe): Promise<void> {
      try {
          await setDoc(doc(db, 'email_unsubscribes', unsub.id), unsub, { merge: true });
      } catch (e) { this.handleFirestoreError(e); }
  }

  async removeEmailUnsubscribe(id: string): Promise<void> {
      try {
          await deleteDoc(doc(db, 'email_unsubscribes', id));
      } catch (e) { this.handleFirestoreError(e); }
  }

  // --- Newsletter Subscribers ---

  async getNewsletterSubscribers(churchId: string): Promise<import('../types').NewsletterSubscriber[]> {
      try {
          const q = query(collection(db, 'newsletter_subscribers'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => ({ id: d.id, ...d.data() } as import('../types').NewsletterSubscriber))
              .sort((a, b) => (b.subscribedAt || 0) - (a.subscribedAt || 0));
      } catch (e) {
          console.error('[FirestoreService] getNewsletterSubscribers failed:', e);
          return [];
      }
  }

  async saveNewsletterSubscriber(subscriber: import('../types').NewsletterSubscriber): Promise<void> {
      try {
          await setDoc(doc(db, 'newsletter_subscribers', subscriber.id), subscriber, { merge: true });
      } catch (e) { this.handleFirestoreError(e); }
  }

  async removeNewsletterSubscriber(id: string): Promise<void> {
      try {
          await deleteDoc(doc(db, 'newsletter_subscribers', id));
      } catch (e) { this.handleFirestoreError(e); }
  }

  async updateNewsletterSubscriberStatus(subscriberId: string, status: 'active' | 'unsubscribed'): Promise<void> {
      try {
          await updateDoc(doc(db, 'newsletter_subscribers', subscriberId), {
              status,
              unsubscribedAt: status === 'unsubscribed' ? Date.now() : null
          });
      } catch (e) { this.handleFirestoreError(e); }
  }

  async deleteNewsletterSubscriber(id: string): Promise<void> {
      return this.removeNewsletterSubscriber(id);
  }

  // --- SMS usage & conversations (dashboard roll-ups) ---

  /**
   * Usage records since `sinceMs`, for message volume and spend.
   *
   * Both directions write here — outbound from smsSend/twilioSend, inbound from
   * smsInbound/twilioInbound — so this gives sent AND received counts without
   * ever touching the `messages` subcollections, which carry no churchId.
   *
   * Inbound docs set `direction: 'inbound'`; outbound docs currently omit the
   * field, so absence means outbound.
   */
  async getSmsUsageRecords(churchId: string, sinceMs: number): Promise<import('../types').SmsUsageRecord[]> {
      try {
          // Same churchId + createdAt range shape the SMS quota check already uses.
          const q = query(
              collection(db, 'smsUsageRecords'),
              where('churchId', '==', churchId),
              where('createdAt', '>=', sinceMs)
          );
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => d.data() as import('../types').SmsUsageRecord);
      } catch (e) {
          console.error('[FirestoreService] getSmsUsageRecords failed:', e);
          return [];
      }
  }

  /** Every conversation for a church — inbox health counts. */
  async getSmsConversations(churchId: string): Promise<import('../types').SmsConversation[]> {
      try {
          const q = query(collection(db, 'smsConversations'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => d.data() as import('../types').SmsConversation)
              .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
      } catch (e) {
          console.error('[FirestoreService] getSmsConversations failed:', e);
          return [];
      }
  }

  // --- SMS Opt-Outs ---

  async getSmsOptOuts(churchId: string): Promise<import('../types').SmsOptOut[]> {
      try {
          const q = query(collection(db, 'smsOptOuts'), where('churchId', '==', churchId));
          const snapshot = await getDocs(q);
          return snapshot.docs
              .map(d => d.data() as import('../types').SmsOptOut)
              .sort((a, b) => (b.optedOutAt || 0) - (a.optedOutAt || 0));
      } catch (e) {
          console.error('[FirestoreService] getSmsOptOuts failed:', e);
          return [];
      }
  }

  async removeSmsOptOut(churchId: string, phoneNumber: string): Promise<void> {
      try {
          const id = `${churchId}_${phoneNumber.replace(/\+/g, '')}`;
          await deleteDoc(doc(db, 'smsOptOuts', id));
          // Also update the conversation if it exists
          const convRef = doc(db, 'smsConversations', id);
          const convSnap = await getDoc(convRef);
          if (convSnap.exists()) {
              await updateDoc(convRef, { isOptedOut: false });
          }
      } catch (e) { this.handleFirestoreError(e); }
  }

  // --- Logging ---

  async saveLog(entry: LogEntry): Promise<void> {
      try {
          await setDoc(doc(db, 'logs', entry.id), entry);
      } catch (e) {
          // Raw console only — never call logger.error here (circular)
          console.error('[FirestoreService] Failed to save log entry:', e);
      }
  }

  async getLogs(
      churchId?: string,
      limitCount = 100,
      level?: 'info' | 'warn' | 'error',
      source?: string
  ): Promise<LogEntry[]> {
      try {
          const logsRef = collection(db, 'logs');
          const constraints: any[] = [orderBy('timestamp', 'desc'), limit(limitCount)];

          if (churchId && churchId !== 'all') {
              constraints.unshift(where('churchId', '==', churchId));
          }
          if (level) {
              constraints.unshift(where('level', '==', level));
          }
          if (source) {
              constraints.unshift(where('source', '==', source));
          }

          const q = query(logsRef, ...constraints);
          const snapshot = await getDocs(q);
          return snapshot.docs.map(d => ({ id: d.id, ...d.data() as any } as LogEntry));
      } catch (e) {
          console.error("Error fetching logs:", e);
          return [];
      }
  }

  // --- Sermon Verse Usage ---

  async getSermonVerseUsage(book: string, chapter: number, verse: number): Promise<SermonVerseRecord[]> {
    const id = `${book}_${chapter}_${verse}`;
    try {
      const docSnap = await getDoc(doc(db, 'sermon_verses', id));
      if (!docSnap.exists()) return [];
      const data = docSnap.data();
      return (data.sermons || []) as SermonVerseRecord[];
    } catch (e) {
      return [];
    }
  }

  async addSermonVerseUsage(
    book: string, chapter: number, verse: number,
    churchId: string,
    sermonTitle: string, preacher: string, date: string
  ): Promise<void> {
    const id = `${book}_${chapter}_${verse}`;
    const newEntry: SermonVerseRecord = { sermonTitle, preacher, date, churchId, addedAt: new Date().toISOString() };
    try {
      const docRef = doc(db, 'sermon_verses', id);
      const docSnap = await getDoc(docRef);
      const existing: SermonVerseRecord[] = docSnap.exists() ? (docSnap.data().sermons || []) : [];
      await setDoc(docRef, { book, chapter, verse, sermons: [...existing, newEntry] }, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // --- Polls ---

  async getPolls(churchId: string): Promise<Poll[]> {
    try {
      const q = query(collection(db, 'polls'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data() as Poll)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (e) {
      console.error('[FirestoreService] getPolls failed:', e);
      return [];
    }
  }

  async getPoll(pollId: string): Promise<Poll | null> {
    try {
      const docSnap = await getDoc(doc(db, 'polls', pollId));
      return docSnap.exists() ? (docSnap.data() as Poll) : null;
    } catch (e) {
      return null;
    }
  }

  async savePoll(poll: Poll): Promise<void> {
    try {
      const safe = { ...poll };
      await setDoc(doc(db, 'polls', poll.id), safe);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async updatePoll(pollId: string, updates: Partial<Poll>): Promise<void> {
    try {
      const safe = { ...updates, updatedAt: Date.now() };
      await updateDoc(doc(db, 'polls', pollId), safe);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deletePoll(pollId: string): Promise<void> {
    try {
      // Delete all responses first
      const q = query(collection(db, 'poll_responses'), where('pollId', '==', pollId));
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const CHUNK = 400;
        for (let i = 0; i < snapshot.docs.length; i += CHUNK) {
          const batch = writeBatch(db);
          snapshot.docs.slice(i, i + CHUNK).forEach(d => batch.delete(d.ref));
          await batch.commit();
        }
      }
      await deleteDoc(doc(db, 'polls', pollId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async getPollResponses(pollId: string): Promise<PollResponse[]> {
    try {
      const q = query(collection(db, 'poll_responses'), where('pollId', '==', pollId));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data() as PollResponse)
        .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
    } catch (e) {
      return [];
    }
  }

  async submitPollResponse(response: PollResponse): Promise<void> {
    try {
      const safe = { ...response };
      const batch = writeBatch(db);
      // Write the response
      batch.set(doc(db, 'poll_responses', response.id), safe);
      // Increment totalResponses on the poll document
      batch.update(doc(db, 'polls', response.pollId), {
        totalResponses: (await this.getPoll(response.pollId))?.totalResponses + 1 || 1,
        updatedAt: Date.now()
      });
      await batch.commit();
    } catch (e) {
      throw e;
    }
  }

  // --- Church Notes ---

  async getNotes(churchId: string): Promise<ChurchNote[]> {
    try {
      const q = query(collection(db, 'church_notes'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data() as ChurchNote)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } catch (e) {
      console.error('[FirestoreService] getNotes failed:', e);
      return [];
    }
  }

  async getNote(noteId: string): Promise<ChurchNote | null> {
    try {
      const docSnap = await getDoc(doc(db, 'church_notes', noteId));
      return docSnap.exists() ? (docSnap.data() as ChurchNote) : null;
    } catch (e) {
      return null;
    }
  }

  async saveNote(note: ChurchNote): Promise<void> {
    try {
      const safe = { ...note };
      await setDoc(doc(db, 'church_notes', note.id), safe);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async updateNote(noteId: string, updates: Partial<ChurchNote>): Promise<void> {
    try {
      const safe = { ...updates, updatedAt: Date.now() };
      await updateDoc(doc(db, 'church_notes', noteId), safe);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deleteNote(noteId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'church_notes', noteId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // --- Tenant Files ---

  async getTenantFiles(churchId: string): Promise<any[]> {
    try {
      const q = query(collection(db, 'tenantFiles'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data()).sort((a: any, b: any) => b.createdAt - a.createdAt);
    } catch (e) {
      this.handleFirestoreError(e);
      return [];
    }
  }

  async saveTenantFile(file: any): Promise<void> {
    try {
      await setDoc(doc(db, 'tenantFiles', file.id), file, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deleteTenantFile(fileId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'tenantFiles', fileId));
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  // --- Photo Albums (via authenticated backend API for reliable role-checked persistence) ---

  async getPhotoAlbums(churchId: string): Promise<any[]> {
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(`/api/files/albums?churchId=${encodeURIComponent(churchId)}`, { headers });
      if (resp.ok) {
        const data = await resp.json();
        return Array.isArray(data.albums) ? data.albums : [];
      }
      // Fallback to direct Firestore read if backend route unavailable
      const q = query(collection(db, 'photoAlbums'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data())
        .sort((a: any, b: any) => (b.eventDate || '').localeCompare(a.eventDate || '') || (b.createdAt || 0) - (a.createdAt || 0));
    } catch (e) {
      this.handleFirestoreError(e);
      return [];
    }
  }

  async savePhotoAlbum(album: any): Promise<void> {
    try {
      const clean = JSON.parse(JSON.stringify(album));
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/files/albums', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId: clean.churchId, album: clean }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to save album (${resp.status})`);
      }
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deletePhotoAlbum(albumId: string, churchId?: string): Promise<void> {
    try {
      if (churchId) {
        const headers = await getAuthJsonHeaders();
        const resp = await fetch(
          `/api/files/albums/${encodeURIComponent(albumId)}?churchId=${encodeURIComponent(churchId)}`,
          { method: 'DELETE', headers }
        );
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          throw new Error(errData.error || `Failed to delete album (${resp.status})`);
        }
        return;
      }
      await deleteDoc(doc(db, 'photoAlbums', albumId));
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  // --- Check-Ins ---

  async getCheckIns(churchId: string): Promise<PcoCheckInRecord[]> {
    try {
      const q = query(collection(db, 'check_ins'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as PcoCheckInRecord);
    } catch (e) {
      this.handleFirestoreError(e);
      return [];
    }
  }

  async saveCheckIns(churchId: string, checkIns: PcoCheckInRecord[]): Promise<void> {
    try {
      const CHUNK_SIZE = 500;
      for (let i = 0; i < checkIns.length; i += CHUNK_SIZE) {
        const chunk = checkIns.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const ci of chunk) {
          const docRef = doc(db, 'check_ins', ci.id);
          const safe = { ...ci };
          batch.set(docRef, safe, { merge: true });
        }
        await batch.commit();
      }
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  // ─── Outreach Call Center ────────────────────────────────────────────────────

  async createOutreachSession(session: OutreachSession): Promise<void> {
    try {
      await setDoc(doc(db, 'outreach_sessions', session.id), session, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async updateOutreachSession(sessionId: string, updates: Partial<OutreachSession>): Promise<void> {
    try {
      await updateDoc(doc(db, 'outreach_sessions', sessionId), updates as any);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deleteOutreachSession(sessionId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'outreach_sessions', sessionId));
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  /**
   * Formally close a session: marks it as closed (isActive=false, closedAt set)
   * and releases ALL still-pending slots so volunteers see an empty queue.
   */
  async closeOutreachSession(sessionId: string, closedBy: string): Promise<void> {
    try {
      // 1. Update session document
      await updateDoc(doc(db, 'outreach_sessions', sessionId), {
        isActive: false,
        closedAt: Date.now(),
        closedBy,
      });

      // 2. Release all pending slots for this session in a batch write
      const pendingQ = query(
        collection(db, 'outreach_slots'),
        where('sessionId', '==', sessionId),
        where('status', '==', 'pending')
      );
      const pendingSnap = await getDocs(pendingQ);
      if (!pendingSnap.empty) {
        const batch = writeBatch(db);
        const now = Date.now();
        pendingSnap.docs.forEach(d =>
          batch.update(d.ref, { status: 'released', completedAt: now })
        );
        await batch.commit();
      }
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  /**
   * Reopen a previously closed session.
   *
   * On reopen:
   *   - Clears closedAt / closedBy, sets isActive = true
   *   - Clears the 24-hour noAnswerUntil cooldown on ALL no-answer slots so they
   *     are immediately re-available to volunteers (no waiting out the timer).
   *
   * Slots that are already 'contacted' remain excluded — those people won't be
   * re-assigned. The queue is effectively: everyone NOT yet successfully contacted.
   */
  async reopenOutreachSession(sessionId: string): Promise<void> {
    try {
      // 1. Re-activate the session
      await updateDoc(doc(db, 'outreach_sessions', sessionId), {
        isActive: true,
        closedAt: null,
        closedBy: null,
      });

      // 2. Clear noAnswerUntil on all no-answer slots so they're immediately callable
      const noAnswerQ = query(
        collection(db, 'outreach_slots'),
        where('sessionId', '==', sessionId),
        where('status', '==', 'no-answer')
      );
      const noAnswerSnap = await getDocs(noAnswerQ);
      if (!noAnswerSnap.empty) {
        const batch = writeBatch(db);
        noAnswerSnap.docs.forEach(d =>
          batch.update(d.ref, { noAnswerUntil: null })
        );
        await batch.commit();
      }
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }




  async getOutreachSessions(churchId: string): Promise<OutreachSession[]> {
    try {
      const q = query(
        collection(db, 'outreach_sessions'),
        where('churchId', '==', churchId),
        orderBy('createdAt', 'desc')
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as OutreachSession);
    } catch (e) {
      return [];
    }
  }

  async getOutreachSession(sessionId: string): Promise<OutreachSession | null> {
    try {
      const snap = await getDoc(doc(db, 'outreach_sessions', sessionId));
      return snap.exists() ? (snap.data() as OutreachSession) : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Real-time listener on all slots for a given session.
   * Returns an unsubscribe function.
   */
  subscribeToOutreachSlots(
    sessionId: string,
    callback: (slots: OutreachSlot[]) => void
  ): Unsubscribe {
    const q = query(
      collection(db, 'outreach_slots'),
      where('sessionId', '==', sessionId),
      orderBy('assignedAt', 'asc')
    );
    return onSnapshot(q, (snap) => {
      callback(snap.docs.map(d => d.data() as OutreachSlot));
    }, () => callback([]));
  }

  /**
   * Real-time listener on the single slot assigned to this volunteer.
   */
  subscribeToVolunteerSlot(
    sessionId: string,
    volunteerPhone: string,
    callback: (slot: OutreachSlot | null) => void
  ): Unsubscribe {
    const q = query(
      collection(db, 'outreach_slots'),
      where('sessionId', '==', sessionId),
      where('volunteerPhone', '==', volunteerPhone),
      where('status', '==', 'pending'),
      limit(1)
    );
    return onSnapshot(q, (snap) => {
      callback(snap.empty ? null : (snap.docs[0].data() as OutreachSlot));
    }, () => callback(null));
  }

  async getOutreachSlots(sessionId: string): Promise<OutreachSlot[]> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('sessionId', '==', sessionId),
        orderBy('assignedAt', 'asc')
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data() as OutreachSlot);
    } catch (e) {
      return [];
    }
  }

  /**
   * Atomically claim the next unclaimed person from the filtered list.
   * Returns the new slot, or null if no eligible person is available.
   *
   * Uses a Firestore transaction to read the current slots and write
   * the new slot atomically, preventing two volunteers from claiming
   * the same person simultaneously.
   */
  async claimNextPerson(
    session: OutreachSession,
    volunteerPhone: string,
    eligiblePeople: { id: string; name: string; phone?: string | null; email?: string | null }[],
    volunteerName?: string | null
  ): Promise<OutreachSlot | null> {
    const slots = await this.claimBatch(session, volunteerPhone, eligiblePeople, 1, volunteerName);
    return slots[0] ?? null;
  }

  /**
   * Atomically claim up to `batchSize` unclaimed people in one transaction.
   * Returns an array of new pending slots (may be fewer than requested if the
   * queue is almost empty).
   */
  async claimBatch(
    session: OutreachSession,
    volunteerPhone: string,
    eligiblePeople: { id: string; name: string; phone?: string | null; email?: string | null }[],
    batchSize: number,
    volunteerName?: string | null
  ): Promise<OutreachSlot[]> {
    try {
      const now = Date.now();
      const slotsRef = collection(db, 'outreach_slots');

      // 1. Fetch all existing slots for this session outside the transaction.
      // Client-side transactions do not support query-based reads.
      const q = query(slotsRef, where('sessionId', '==', session.id));
      const snap = await getDocs(q);
      const existing = snap.docs.map(d => d.data() as OutreachSlot);

      // Build the initial blocked set and a map tracking the count of existing slots per person
      const blocked = new Set<string>();
      const countMap = new Map<string, number>();

      for (const slot of existing) {
        countMap.set(slot.assignedPersonId, (countMap.get(slot.assignedPersonId) || 0) + 1);

        if (slot.status === 'pending' || slot.status === 'contacted') {
          blocked.add(slot.assignedPersonId);
        } else if (slot.status === 'no-answer') {
          if (slot.noAnswerUntil && slot.noAnswerUntil > now) {
            blocked.add(slot.assignedPersonId);
          }
        }
      }

      // Filter eligiblePeople to get candidates that aren't blocked according to our initial read.
      // We will perform txn.get on the top candidate references first.
      const candidateList = eligiblePeople.filter(p => !blocked.has(p.id));
      const candidateCount = Math.min(candidateList.length, batchSize * 2);
      const candidates = candidateList.slice(0, candidateCount);

      // 2. Perform atomic locks and writes inside the transaction
      const newSlots = await runTransaction(db, async (txn) => {
        const docRefs = candidates.map(person => {
          const attemptIndex = countMap.get(person.id) || 0;
          return {
            person,
            attemptIndex,
            ref: doc(db, 'outreach_slots', `slot_${session.id}_${person.id}_${attemptIndex}`)
          };
        });

        // CRITICAL: Perform all transaction reads concurrently before any writes.
        const snaps = await Promise.all(docRefs.map(item => txn.get(item.ref)));

        const created: OutreachSlot[] = [];
        const localBlocked = new Set<string>(blocked);

        for (let i = 0; i < docRefs.length; i++) {
          if (created.length >= batchSize) break;

          const { person, ref, attemptIndex } = docRefs[i];
          const snap = snaps[i];

          if (localBlocked.has(person.id)) continue;

          // Check if someone else just claimed this attempt concurrently
          if (snap.exists()) {
            const slotData = snap.data() as OutreachSlot;
            if (slotData.status === 'pending' || slotData.status === 'contacted') {
              localBlocked.add(person.id);
              continue;
            } else if (slotData.status === 'no-answer') {
              if (slotData.noAnswerUntil && slotData.noAnswerUntil > now) {
                localBlocked.add(person.id);
                continue;
              }
            }
          }

          const slotId = `slot_${session.id}_${person.id}_${attemptIndex}`;
          const newSlot: OutreachSlot = {
            id: slotId,
            sessionId: session.id,
            churchId: session.churchId,
            volunteerPhone,
            volunteerName: volunteerName ?? null,
            assignedPersonId: person.id,
            assignedPersonName: person.name,
            assignedPersonPhone: person.phone ?? null,
            assignedPersonEmail: person.email ?? null,
            assignedPersonRiskCategory: (person as any).riskCategory ?? null,
            assignedPersonRiskScore: (person as any).riskScore ?? null,
            assignedPersonMembership: (person as any).membership ?? (person as any).status ?? null,
            assignedPersonStatus: (person as any).status ?? null,
            assignedAt: now + created.length, // stagger by 1ms so order is deterministic
            status: 'pending',
            notes: '',
            completedAt: null,
            noAnswerUntil: null,
          };

          txn.set(ref, newSlot);
          localBlocked.add(person.id);
          created.push(newSlot);
        }

        return created;
      });

      return newSlots;
    } catch (e) {
      console.error('claimBatch error:', e);
      return [];
    }
  }

  /**
   * Release all pending slots for a volunteer back into the queue.
   * Called when they end their session before working the full batch.
   * The 'released' status is ignored by claimBatch so those people
   * immediately become available to other volunteers.
   */
  async releasePendingSlots(sessionId: string, volunteerPhone: string): Promise<void> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('sessionId', '==', sessionId),
        where('volunteerPhone', '==', volunteerPhone),
        where('status', '==', 'pending')
      );
      const snap = await getDocs(q);
      if (snap.empty) return;
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.update(d.ref, { status: 'released', completedAt: Date.now() }));
      await batch.commit();
    } catch (e) {
      console.warn('releasePendingSlots error:', e);
    }
  }


  /** Persist a stats snapshot to the session document. */
  async updateSessionStats(
    sessionId: string,
    stats: { contactedCount: number; noAnswerCount: number; pendingCount: number; totalEligible: number }
  ): Promise<void> {
    try {
      await updateDoc(doc(db, 'outreach_sessions', sessionId), {
        stats: { ...stats, lastUpdatedAt: Date.now() },
      });
    } catch (e) {
      // Non-critical — best-effort
      console.warn('updateSessionStats error:', e);
    }
  }

  async updateOutreachSlot(slotId: string, updates: Partial<OutreachSlot>): Promise<void> {
    try {
      await updateDoc(doc(db, 'outreach_slots', slotId), updates as any);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  /**
   * Fetch all completed slots across every session for a church.
   * Used to show per-person contact history over time in the admin queue view.
   * Only returns 'contacted' and 'no-answer' statuses (excludes pending/released).
   */
  async getChurchOutreachSlots(churchId: string): Promise<OutreachSlot[]> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('churchId', '==', churchId),
        where('status', 'in', ['contacted', 'no-answer']),
        orderBy('completedAt', 'desc')
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data() as OutreachSlot);
    } catch (e) {
      console.warn('getChurchOutreachSlots error:', e);
      return [];
    }
  }

  /**
   * Fetch all slots across every session for a church.
   * Used for comprehensive outreach reporting.
   */
  async getAllChurchOutreachSlots(churchId: string): Promise<OutreachSlot[]> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('churchId', '==', churchId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data() as OutreachSlot);
    } catch (e) {
      console.warn('getAllChurchOutreachSlots error:', e);
      return this.getChurchOutreachSlots(churchId);
    }
  }

  /**
   * Fetch all completed slots for a specific volunteer (by phone) within a session.
   * Returns only 'contacted' and 'no-answer' slots — used by the follow-up view.
   */
  async getVolunteerSlots(sessionId: string, volunteerPhone: string): Promise<OutreachSlot[]> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('sessionId', '==', sessionId),
        where('volunteerPhone', '==', volunteerPhone),
        where('status', 'in', ['contacted', 'no-answer'])
      );
      const snap = await getDocs(q);
      const slots = snap.docs.map(d => d.data() as OutreachSlot);
      // Sort client-side: most recent first (avoids needing an extra composite index)
      return slots.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    } catch (e) {
      console.warn('getVolunteerSlots error:', e);
      return [];
    }
  }

  /**
   * Returns 'contacted' and 'no-answer' slots across ALL sessions for a given volunteer phone in a church.
   * Used for the Volunteer History view.
   */
  async getAllVolunteerSlotsForChurch(churchId: string, volunteerPhone: string): Promise<OutreachSlot[]> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('churchId', '==', churchId),
        where('volunteerPhone', '==', volunteerPhone),
        where('status', 'in', ['contacted', 'no-answer'])
      );
      const snap = await getDocs(q);
      const slots = snap.docs.map(d => d.data() as OutreachSlot);
      // Sort client-side: most recent first
      return slots.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    } catch (e) {
      console.warn('getAllVolunteerSlotsForChurch error:', e);
      return [];
    }
  }

  async getPersonOutreachSlots(churchId: string, personId: string): Promise<OutreachSlot[]> {
    try {
      const q = query(
        collection(db, 'outreach_slots'),
        where('churchId', '==', churchId),
        where('assignedPersonId', '==', personId)
      );
      const snap = await getDocs(q);
      const slots = snap.docs.map(d => d.data() as OutreachSlot);
      return slots.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    } catch (e) {
      console.warn('getPersonOutreachSlots error:', e);
      return [];
    }
  }

  // ─── Group Care ──────────────────────────────────────────────────────────────

  async createGroupCareSession(session: GroupCareSession): Promise<void> {
    try {
      await setDoc(doc(db, 'group_care_sessions', session.id), session, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async updateGroupCareSession(sessionId: string, updates: Partial<GroupCareSession>): Promise<void> {
    try {
      await updateDoc(doc(db, 'group_care_sessions', sessionId), updates as any);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async deleteGroupCareSession(sessionId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'group_care_sessions', sessionId));
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async closeGroupCareSession(sessionId: string, closedBy: string): Promise<void> {
    try {
      await updateDoc(doc(db, 'group_care_sessions', sessionId), {
        isActive: false,
        closedAt: Date.now(),
        closedBy,
      });

      const pendingQ = query(
        collection(db, 'group_care_slots'),
        where('sessionId', '==', sessionId),
        where('status', '==', 'pending')
      );
      const pendingSnap = await getDocs(pendingQ);
      if (!pendingSnap.empty) {
        const batch = writeBatch(db);
        const now = Date.now();
        pendingSnap.docs.forEach(d =>
          batch.update(d.ref, { status: 'released', completedAt: now })
        );
        await batch.commit();
      }
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async reopenGroupCareSession(sessionId: string): Promise<void> {
    try {
      await updateDoc(doc(db, 'group_care_sessions', sessionId), {
        isActive: true,
        closedAt: null,
        closedBy: null,
      });

      const noAnswerQ = query(
        collection(db, 'group_care_slots'),
        where('sessionId', '==', sessionId),
        where('status', '==', 'no-answer')
      );
      const noAnswerSnap = await getDocs(noAnswerQ);
      if (!noAnswerSnap.empty) {
        const batch = writeBatch(db);
        noAnswerSnap.docs.forEach(d =>
          batch.update(d.ref, { noAnswerUntil: null })
        );
        await batch.commit();
      }
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  async getGroupCareSessions(churchId: string): Promise<GroupCareSession[]> {
    try {
      const q = query(
        collection(db, 'group_care_sessions'),
        where('churchId', '==', churchId)
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as GroupCareSession);
    } catch (e) {
      console.warn('getGroupCareSessions error:', e);
      return [];
    }
  }

  async getGroupCareSession(sessionId: string): Promise<GroupCareSession | null> {
    try {
      const snap = await getDoc(doc(db, 'group_care_sessions', sessionId));
      return snap.exists() ? (snap.data() as GroupCareSession) : null;
    } catch (e) {
      console.warn('getGroupCareSession error:', e);
      return null;
    }
  }

  subscribeToGroupCareSlots(
    sessionId: string,
    callback: (slots: GroupCareSlot[]) => void
  ): () => void {
    const q = query(
      collection(db, 'group_care_slots'),
      where('sessionId', '==', sessionId)
    );
    return onSnapshot(q, snap => {
      callback(snap.docs.map(d => d.data() as GroupCareSlot));
    });
  }

  subscribeToActiveGroupCareSlot(
    sessionId: string,
    volunteerPhone: string,
    callback: (slot: GroupCareSlot | null) => void
  ): () => void {
    const q = query(
      collection(db, 'group_care_slots'),
      where('sessionId', '==', sessionId),
      where('volunteerPhone', '==', volunteerPhone),
      where('status', '==', 'pending')
    );
    return onSnapshot(q, snap => {
      callback(snap.empty ? null : (snap.docs[0].data() as GroupCareSlot));
    });
  }

  async getGroupCareSlots(sessionId: string): Promise<GroupCareSlot[]> {
    try {
      const q = query(
        collection(db, 'group_care_slots'),
        where('sessionId', '==', sessionId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data() as GroupCareSlot);
    } catch (e) {
      console.warn('getGroupCareSlots error:', e);
      return [];
    }
  }

  async getChurchGroupCareSlots(churchId: string): Promise<GroupCareSlot[]> {
    try {
      const q = query(
        collection(db, 'group_care_slots'),
        where('churchId', '==', churchId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data() as GroupCareSlot);
    } catch (e) {
      console.warn('getChurchGroupCareSlots error:', e);
      return [];
    }
  }

  async claimGroupCareBatch(
    session: GroupCareSession,
    volunteerPhone: string,
    eligiblePeople: { id: string; name: string; phone?: string | null; email?: string | null; groupId: string; groupName: string }[],
    batchSize: number,
    volunteerName?: string | null
  ): Promise<GroupCareSlot[]> {
    try {
      const now = Date.now();
      const slotsRef = collection(db, 'group_care_slots');

      const q = query(slotsRef, where('sessionId', '==', session.id));
      const snap = await getDocs(q);
      const existing = snap.docs.map(d => d.data() as GroupCareSlot);

      const blocked = new Set<string>();
      const countMap = new Map<string, number>();

      for (const slot of existing) {
        countMap.set(slot.assignedPersonId, (countMap.get(slot.assignedPersonId) || 0) + 1);

        if (slot.status === 'pending' || slot.status === 'contacted') {
          blocked.add(slot.assignedPersonId);
        } else if (slot.status === 'no-answer') {
          if (slot.noAnswerUntil && slot.noAnswerUntil > now) {
            blocked.add(slot.assignedPersonId);
          }
        }
      }

      const candidateList = eligiblePeople.filter(p => !blocked.has(p.id));
      const candidateCount = Math.min(candidateList.length, batchSize * 2);
      const candidates = candidateList.slice(0, candidateCount);

      const newSlots = await runTransaction(db, async (txn) => {
        const docRefs = candidates.map(person => {
          const attemptIndex = countMap.get(person.id) || 0;
          return {
            person,
            attemptIndex,
            ref: doc(db, 'group_care_slots', `slot_${session.id}_${person.id}_${attemptIndex}`)
          };
        });

        const snaps = await Promise.all(docRefs.map(item => txn.get(item.ref)));
        const created: GroupCareSlot[] = [];
        const localBlocked = new Set<string>(blocked);

        for (let i = 0; i < docRefs.length; i++) {
          if (created.length >= batchSize) break;
          const { person, ref, attemptIndex } = docRefs[i];
          const snap = snaps[i];

          if (localBlocked.has(person.id)) continue;

          if (snap.exists()) {
            const slotData = snap.data() as GroupCareSlot;
            if (slotData.status === 'pending' || slotData.status === 'contacted') {
              localBlocked.add(person.id);
              continue;
            } else if (slotData.status === 'no-answer') {
              if (slotData.noAnswerUntil && slotData.noAnswerUntil > now) {
                localBlocked.add(person.id);
                continue;
              }
            }
          }

          const slotId = `slot_${session.id}_${person.id}_${attemptIndex}`;
          const newSlot: GroupCareSlot = {
            id: slotId,
            sessionId: session.id,
            churchId: session.churchId,
            groupId: person.groupId,
            groupName: person.groupName,
            volunteerPhone,
            volunteerName: volunteerName ?? null,
            assignedPersonId: person.id,
            assignedPersonName: person.name,
            assignedPersonPhone: person.phone ?? null,
            assignedPersonEmail: person.email ?? null,
            assignedAt: now + created.length,
            status: 'pending',
            notes: '',
            completedAt: null,
            noAnswerUntil: null,
          };

          txn.set(ref, newSlot);
          localBlocked.add(person.id);
          created.push(newSlot);
        }

        return created;
      });

      return newSlots;
    } catch (e) {
      console.error('claimGroupCareBatch error:', e);
      return [];
    }
  }

  async releasePendingGroupCareSlots(sessionId: string, volunteerPhone: string): Promise<void> {
    try {
      const q = query(
        collection(db, 'group_care_slots'),
        where('sessionId', '==', sessionId),
        where('volunteerPhone', '==', volunteerPhone),
        where('status', '==', 'pending')
      );
      const snap = await getDocs(q);
      if (snap.empty) return;
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.update(d.ref, { status: 'released', completedAt: Date.now() }));
      await batch.commit();
    } catch (e) {
      console.warn('releasePendingGroupCareSlots error:', e);
    }
  }

  async updateGroupCareSlot(slotId: string, updates: Partial<GroupCareSlot>): Promise<void> {
    try {
      await updateDoc(doc(db, 'group_care_slots', slotId), updates as any);
    } catch (e) {
      this.handleFirestoreError(e);
      throw e;
    }
  }

  // --- Forms (pco_forms collection) ---

  async getForms(churchId: string): Promise<{ id: string; title: string; churchId: string }[]> {
    try {
      const q = query(collection(db, 'pco_forms'), where('churchId', '==', churchId));
      const snap = await getDocs(q);
      return snap.docs.map(d => {
        const data = d.data();
        return { id: d.id, title: data.name || data.title || 'Untitled Form', churchId: data.churchId };
      });
    } catch (e) {
      console.error('[FirestoreService] getForms failed:', e);
      return [];
    }
  }

  // --- Digital Bulletins ---

  async getBulletins(churchId: string): Promise<DigitalBulletin[]> {
    try {
      const q = query(collection(db, 'digital_bulletins'), where('churchId', '==', churchId));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data() as DigitalBulletin)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (e) {
      console.error('[FirestoreService] getBulletins failed:', e);
      return [];
    }
  }

  async getBulletin(bulletinId: string): Promise<DigitalBulletin | null> {
    try {
      const docSnap = await getDoc(doc(db, 'digital_bulletins', bulletinId));
      return docSnap.exists() ? (docSnap.data() as DigitalBulletin) : null;
    } catch (e) {
      return null;
    }
  }

  async getLatestPublishedBulletin(churchId: string): Promise<DigitalBulletin | null> {
    try {
      const bulletins = await this.getBulletins(churchId);
      const published = bulletins
        .filter(b => b.status === 'published')
        .sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
      return published.length > 0 ? published[0] : null;
    } catch (e) {
      console.error('[FirestoreService] getLatestPublishedBulletin failed:', e);
      return null;
    }
  }

  // --- Church Helper (Info Update Campaigns & Sessions) ---

  async getInfoCampaigns(churchId: string): Promise<any[]> {
    try {
      const q = query(
        collection(db, 'people_info_campaigns'),
        where('churchId', '==', churchId)
      );
      const snap = await getDocs(q);
      const list = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      list.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
      return list;
    } catch (e) {
      console.error('[FirestoreService] getInfoCampaigns failed:', e);
      return [];
    }
  }

  async saveInfoCampaign(campaign: any): Promise<void> {
    try {
      const safe = { ...campaign };
      await setDoc(doc(db, 'people_info_campaigns', campaign.id), safe);
    } catch (e) {
      console.error('[FirestoreService] saveInfoCampaign failed:', e);
      throw e;
    }
  }

  async updateInfoCampaign(campaignId: string, updates: any): Promise<void> {
    try {
      const safe = { ...updates };
      await updateDoc(doc(db, 'people_info_campaigns', campaignId), safe);
    } catch (e) {
      console.error('[FirestoreService] updateInfoCampaign failed:', e);
      throw e;
    }
  }

  async deleteInfoCampaign(campaignId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'people_info_campaigns', campaignId));
    } catch (e) {
      console.error('[FirestoreService] deleteInfoCampaign failed:', e);
      throw e;
    }
  }

  async getInfoSessions(campaignId: string): Promise<any[]> {
    try {
      const q = query(
        collection(db, 'people_info_sessions'),
        where('campaignId', '==', campaignId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (e) {
      console.error('[FirestoreService] getInfoSessions failed:', e);
      return [];
    }
  }

  async retryInfoSession(sessionId: string): Promise<void> {
    try {
      await updateDoc(doc(db, 'people_info_sessions', sessionId), {
        status: 'pending',
        nextScheduledAt: 0
      });
    } catch (e) {
      console.error('[FirestoreService] retryInfoSession failed:', e);
      throw e;
    }
  }

  async saveBulletin(bulletin: DigitalBulletin): Promise<void> {
    try {
      const safe = { ...bulletin };
      await setDoc(doc(db, 'digital_bulletins', bulletin.id), safe);
    } catch (e) {
      console.error('[FirestoreService] saveBulletin failed:', e);
      throw e;
    }
  }

  async updateBulletin(bulletinId: string, updates: Partial<DigitalBulletin>): Promise<void> {
    try {
      const safe = { ...updates, updatedAt: Date.now() };
      await updateDoc(doc(db, 'digital_bulletins', bulletinId), safe);
    } catch (e) {
      console.error('[FirestoreService] updateBulletin failed:', e);
      throw e;
    }
  }

  async deleteBulletin(bulletinId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'digital_bulletins', bulletinId));
    } catch (e) { this.handleFirestoreError(e); }
  }

  async getPersonPastoralNotes(personId: string, limitCount: number = 5): Promise<PastoralNote[]> {
    try {
      const q = query(
        collection(db, 'pastoral_notes'),
        where('personId', '==', personId),
        limit(limitCount)
      );
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }) as PastoralNote);
      list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return list;
    } catch (e) {
      console.warn('[FirestoreService] getPersonPastoralNotes failed:', e);
      return [];
    }
  }

  // ─── Spiritual Gifts Test Responses ─────────────────────────────────────────

  async saveGiftsTestResponse(response: GiftsTestResponse): Promise<void> {
    try {
      await setDoc(doc(db, 'gifts_test_responses', response.id), response, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async getGiftsTestResponses(churchId: string, personId?: string): Promise<GiftsTestResponse[]> {
    try {
      let q;
      if (personId) {
        q = query(
          collection(db, 'gifts_test_responses'),
          where('churchId', '==', churchId),
          where('personId', '==', personId),
          orderBy('submittedAt', 'desc')
        );
      } else {
        q = query(
          collection(db, 'gifts_test_responses'),
          where('churchId', '==', churchId),
          orderBy('submittedAt', 'desc')
        );
      }
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as GiftsTestResponse);
    } catch (e) {
      console.warn('[FirestoreService] getGiftsTestResponses query with orderBy failed, retrying without order:', e);
      try {
        let qFallback;
        if (personId) {
          qFallback = query(
            collection(db, 'gifts_test_responses'),
            where('churchId', '==', churchId),
            where('personId', '==', personId)
          );
        } else {
          qFallback = query(
            collection(db, 'gifts_test_responses'),
            where('churchId', '==', churchId)
          );
        }
        const snapshot = await getDocs(qFallback);
        const list = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as GiftsTestResponse);
        list.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
        return list;
      } catch (err) {
        console.error('[FirestoreService] getGiftsTestResponses failed completely:', err);
        return [];
      }
    }
  }

  async getGiftsTestResponseById(responseId: string): Promise<GiftsTestResponse | null> {
    try {
      const snap = await getDoc(doc(db, 'gifts_test_responses', responseId));
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as GiftsTestResponse) : null;
    } catch (e) {
      console.warn('[FirestoreService] getGiftsTestResponseById failed:', e);
      return null;
    }
  }

  async deleteGiftsTestResponse(responseId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'gifts_test_responses', responseId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // ─── Myers-Briggs (MBTI) Test Responses ─────────────────────────────────────

  async saveMbtiResponse(response: MbtiTestResponse): Promise<void> {
    try {
      await setDoc(doc(db, 'mbti_test_responses', response.id), response, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async getMbtiResponses(churchId: string, personId?: string): Promise<MbtiTestResponse[]> {
    try {
      let q;
      if (personId) {
        q = query(
          collection(db, 'mbti_test_responses'),
          where('churchId', '==', churchId),
          where('personId', '==', personId),
          orderBy('submittedAt', 'desc')
        );
      } else {
        q = query(
          collection(db, 'mbti_test_responses'),
          where('churchId', '==', churchId),
          orderBy('submittedAt', 'desc')
        );
      }
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as MbtiTestResponse);
    } catch (e) {
      console.warn('[FirestoreService] getMbtiResponses query with orderBy failed, retrying without order:', e);
      try {
        let qFallback;
        if (personId) {
          qFallback = query(
            collection(db, 'mbti_test_responses'),
            where('churchId', '==', churchId),
            where('personId', '==', personId)
          );
        } else {
          qFallback = query(
            collection(db, 'mbti_test_responses'),
            where('churchId', '==', churchId)
          );
        }
        const snapshot = await getDocs(qFallback);
        const list = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as MbtiTestResponse);
        list.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
        return list;
      } catch (err) {
        console.error('[FirestoreService] getMbtiResponses failed completely:', err);
        return [];
      }
    }
  }

  async getMbtiResponseById(responseId: string): Promise<MbtiTestResponse | null> {
    try {
      const snap = await getDoc(doc(db, 'mbti_test_responses', responseId));
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as MbtiTestResponse) : null;
    } catch (e) {
      console.warn('[FirestoreService] getMbtiResponseById failed:', e);
      return null;
    }
  }

  async deleteMbtiResponse(responseId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'mbti_test_responses', responseId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // --- Faith-Based DISC Personality Assessment Responses ---

  async saveDiscResponse(response: DiscTestResponse): Promise<void> {
    try {
      const payload = {
        ...response,
        submittedAt: response.submittedAt || Date.now()
      };
      await setDoc(doc(db, 'disc_test_responses', response.id), payload);
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async getDiscResponses(churchId: string, personId?: string): Promise<DiscTestResponse[]> {
    try {
      let q;
      if (personId) {
        q = query(
          collection(db, 'disc_test_responses'),
          where('churchId', '==', churchId),
          where('personId', '==', personId),
          orderBy('submittedAt', 'desc')
        );
      } else {
        q = query(
          collection(db, 'disc_test_responses'),
          where('churchId', '==', churchId),
          orderBy('submittedAt', 'desc')
        );
      }
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as DiscTestResponse);
    } catch (e) {
      console.warn('[FirestoreService] getDiscResponses ordered query failed, trying unindexed fallback:', e);
      try {
        let qFallback;
        if (personId) {
          qFallback = query(
            collection(db, 'disc_test_responses'),
            where('churchId', '==', churchId),
            where('personId', '==', personId)
          );
        } else {
          qFallback = query(
            collection(db, 'disc_test_responses'),
            where('churchId', '==', churchId)
          );
        }
        const snapshot = await getDocs(qFallback);
        const list = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as DiscTestResponse);
        list.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
        return list;
      } catch (err) {
        console.error('[FirestoreService] getDiscResponses failed completely:', err);
        return [];
      }
    }
  }

  async getDiscResponseById(responseId: string): Promise<DiscTestResponse | null> {
    try {
      const snap = await getDoc(doc(db, 'disc_test_responses', responseId));
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as DiscTestResponse) : null;
    } catch (e) {
      console.warn('[FirestoreService] getDiscResponseById failed:', e);
      return null;
    }
  }

  async deleteDiscResponse(responseId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'disc_test_responses', responseId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // ─── Newsletter Widgets & Subscribers ───────────────────────────────────────

  async getNewsletterWidgets(churchId: string): Promise<NewsletterWidgetConfig[]> {
    try {
      const q = query(collection(db, 'newsletter_widgets'), where('churchId', '==', churchId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as NewsletterWidgetConfig));
    } catch (e) {
      console.warn('[FirestoreService] getNewsletterWidgets failed:', e);
      return [];
    }
  }

  async saveNewsletterWidget(widget: NewsletterWidgetConfig): Promise<void> {
    try {
      await setDoc(doc(db, 'newsletter_widgets', widget.id), widget, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async deleteNewsletterWidget(widgetId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'newsletter_widgets', widgetId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  // ─── Internal Team Chat & Collaboration ─────────────────────────────────────

  async ensureDefaultTeamChannels(churchId: string): Promise<void> {
    if (!churchId) return;
    try {
      const defaults: Array<Omit<TeamChannel, 'createdAt' | 'lastMessageAt'>> = [
        {
          id: `dept_${churchId}_general`,
          churchId,
          type: 'department',
          name: 'general',
          icon: '💬',
          description: 'Church-wide staff announcements, encouragement, and general collaboration',
          participantIds: [],
          isAutoJoinedByRole: true,
          createdBy: 'system',
        },
        {
          id: `dept_${churchId}_giving`,
          churchId,
          type: 'department',
          name: 'giving-and-finance',
          icon: '💰',
          description: 'Role-gated channel for Lapsed Donors, Top Givers, batches, and financial stewardship (Giving / Finance / Pastor / Admin only)',
          requiredArea: 'giving',
          participantIds: [],
          isAutoJoinedByRole: true,
          createdBy: 'system',
        },
        {
          id: `dept_${churchId}_care`,
          churchId,
          type: 'department',
          name: 'pastoral-care',
          icon: '🕊️',
          description: 'Role-gated channel for at-risk members, prayer requests, and pastoral care coordination (Care / Pastor / Admin only)',
          requiredArea: 'care',
          participantIds: [],
          isAutoJoinedByRole: true,
          createdBy: 'system',
        },
        {
          id: `dept_${churchId}_services`,
          churchId,
          type: 'department',
          name: 'sunday-services',
          icon: '🎵',
          description: 'Role-gated channel for weekend service plans, volunteer teams, and staffing needs (Services / Pastor / Admin only)',
          requiredArea: 'services',
          participantIds: [],
          isAutoJoinedByRole: true,
          createdBy: 'system',
        },
        {
          id: `dept_${churchId}_groups`,
          churchId,
          type: 'department',
          name: 'groups-ministry',
          icon: '📂',
          description: 'Role-gated channel for small group health, leader care, and assimilation (Groups / Pastor / Admin only)',
          requiredArea: 'groups',
          participantIds: [],
          isAutoJoinedByRole: true,
          createdBy: 'system',
        },
      ];

      await Promise.all(
        defaults.map(async (def) => {
          const ref = doc(db, 'team_channels', def.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            const now = Date.now();
            await setDoc(ref, {
              ...def,
              createdAt: now,
              lastMessageAt: now,
            });
          }
        })
      );
    } catch (e) {
      console.warn('[FirestoreService] ensureDefaultTeamChannels failed:', e);
    }
  }

  subscribeToTeamChannels(churchId: string, onUpdate: (channels: TeamChannel[]) => void): Unsubscribe {
    const q = query(collection(db, 'team_channels'), where('churchId', '==', churchId));
    return onSnapshot(
      q,
      (snapshot) => {
        const channels = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as TeamChannel);
        channels.sort((a, b) => (b.lastMessageAt || b.createdAt || 0) - (a.lastMessageAt || a.createdAt || 0));
        onUpdate(channels);
      },
      (err) => {
        console.warn('[FirestoreService] subscribeToTeamChannels error:', err);
      }
    );
  }

  async saveTeamChannel(channel: TeamChannel): Promise<void> {
    try {
      const payload = { ...channel };
      await setDoc(doc(db, 'team_channels', channel.id), payload, { merge: true });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async deleteTeamChannel(channelId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'team_channels', channelId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async findOrCreateDirectChannel(churchId: string, currentUser: User, targetUsers: User[]): Promise<TeamChannel> {
    const allIds = Array.from(new Set([currentUser.id, ...targetUsers.map(u => u.id)])).sort();
    const dmId = `dm_${churchId}_${allIds.join('_')}`;
    const ref = doc(db, 'team_channels', dmId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...(snap.data() as Record<string, any>) } as TeamChannel;
    }
    const now = Date.now();
    const channel: TeamChannel = {
      id: dmId,
      churchId,
      type: 'direct',
      participantIds: allIds,
      isAutoJoinedByRole: false,
      createdBy: currentUser.id,
      createdAt: now,
      lastMessageAt: now,
      lastReadAt: { [currentUser.id]: now },
    };
    await this.saveTeamChannel(channel);
    return channel;
  }

  async markTeamChannelRead(channelId: string, userId: string): Promise<void> {
    if (!channelId || !userId) return;
    try {
      await updateDoc(doc(db, 'team_channels', channelId), {
        [`lastReadAt.${userId}`]: Date.now(),
      });
    } catch (e) {
      // Non-fatal if doc doesn't exist yet
    }
  }

  async pinWidgetToChannel(channelId: string, widget: ChatWidgetAttachment): Promise<void> {
    try {
      const ref = doc(db, 'team_channels', channelId);
      const snap = await getDoc(ref);
      if (!snap.exists()) return;
      const data = snap.data() as TeamChannel;
      const existing = data.pinnedWidgets || [];
      const filtered = existing.filter(w => w.widgetId !== widget.widgetId);
      const updated = [{ ...widget }, ...filtered];
      await updateDoc(ref, { pinnedWidgets: updated });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async unpinWidgetFromChannel(channelId: string, widgetId: string): Promise<void> {
    try {
      const ref = doc(db, 'team_channels', channelId);
      const snap = await getDoc(ref);
      if (!snap.exists()) return;
      const data = snap.data() as TeamChannel;
      const existing = data.pinnedWidgets || [];
      const updated = existing.filter(w => w.widgetId !== widgetId);
      await updateDoc(ref, { pinnedWidgets: updated });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  subscribeToTeamMessages(churchId: string, channelId: string, onUpdate: (messages: TeamMessage[]) => void): Unsubscribe {
    const q = query(
      collection(db, 'team_messages'),
      where('churchId', '==', churchId),
      where('channelId', '==', channelId)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const msgs = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }) as TeamMessage);
        msgs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        onUpdate(msgs);
      },
      (err) => {
        console.warn('[FirestoreService] subscribeToTeamMessages error:', err);
      }
    );
  }

  async sendTeamMessage(message: TeamMessage): Promise<void> {
    try {
      const payload = { ...message };
      await setDoc(doc(db, 'team_messages', message.id), payload);
      const previewText = message.text?.trim()
        ? message.text.trim().slice(0, 90)
        : message.widget
        ? `📊 Shared widget: ${message.widget.title}`
        : message.attachments && message.attachments.length > 0
        ? `📎 Shared ${message.attachments.length} attachment${message.attachments.length > 1 ? 's' : ''}`
        : 'New message';

      await updateDoc(doc(db, 'team_channels', message.channelId), {
        lastMessageAt: message.createdAt,
        lastMessagePreview: previewText,
        lastMessageSenderId: message.senderId,
        lastMessageSenderName: message.senderName,
        [`lastReadAt.${message.senderId}`]: message.createdAt,
      }).catch(() => {});
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async updateTeamMessage(messageId: string, updates: Partial<TeamMessage>): Promise<void> {
    try {
      const payload = { ...updates };
      await updateDoc(doc(db, 'team_messages', messageId), payload);
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async deleteTeamMessage(messageId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'team_messages', messageId));
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async toggleTeamMessageReaction(messageId: string, emoji: string, userId: string): Promise<void> {
    try {
      const ref = doc(db, 'team_messages', messageId);
      const snap = await getDoc(ref);
      if (!snap.exists()) return;
      const msg = snap.data() as TeamMessage;
      const reactions = { ...(msg.reactions || {}) };
      const currentUsers = reactions[emoji] || [];
      if (currentUsers.includes(userId)) {
        const next = currentUsers.filter(id => id !== userId);
        if (next.length === 0) {
          delete reactions[emoji];
        } else {
          reactions[emoji] = next;
        }
      } else {
        reactions[emoji] = [...currentUsers, userId];
      }
      await updateDoc(ref, { reactions });
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }

  async claimWidgetItemInMessage(
    messageId: string,
    itemId: string,
    claim: ChatWidgetItemClaim | null
  ): Promise<void> {
    try {
      const ref = doc(db, 'team_messages', messageId);
      if (claim) {
        await updateDoc(ref, {
          [`widget.claims.${itemId}`]: claim,
        });
      } else {
        await updateDoc(ref, {
          [`widget.claims.${itemId}`]: deleteField(),
        });
      }
    } catch (e) {
      this.handleFirestoreError(e);
    }
  }
}

export interface SermonVerseRecord {
  sermonTitle: string;
  preacher: string;
  date: string;
  churchId: string;
  addedAt: string;
}

export const firestore = new FirestoreService();

