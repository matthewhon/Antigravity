import { randomBytes } from 'crypto';
import { getDb } from './firebase.js';
import { pcoRequest } from './pcoApi.js';
import { createServerLogger } from '../services/logService.js';
import {
  syncGroupAttendanceToPco,
  type GroupAttendanceMemberInput,
  type GroupVisitorInput,
  type GroupAttendanceSettings
} from './groupAttendanceSync.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const normalizePhone = (raw?: string | null): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
};

interface LeaderSessionDoc {
  token: string;
  churchId: string;
  leaderPersonId: string;
  leaderName: string;
  leaderPhone: string;
  leaderAvatar?: string | null;
  allowedGroupIds: string[];
  createdAt: number;
  expiresAt: number;
}

async function verifyLeaderSession(req: any, churchId: string): Promise<LeaderSessionDoc | null> {
  const authHeader = String(req.headers?.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const db = getDb();
  const snap = await db.collection('group_attendance_sessions').doc(token).get();
  if (!snap.exists) return null;

  const session = snap.data() as LeaderSessionDoc;
  if (session.churchId !== churchId) return null;
  if (Date.now() > session.expiresAt) return null;
  return session;
}

/**
 * Helper: load PCO Workflows list (best effort, cached in memory briefly or fetched live).
 */
async function fetchChurchWorkflows(churchId: string): Promise<{ id: string; name: string }[]> {
  try {
    const res = await pcoRequest(
      churchId,
      'https://api.planningcenteronline.com/people/v2/workflows?per_page=100&order=name',
      'GET'
    );
    return (res?.data || [])
      .filter((w: any) => !w.attributes?.archived_at && !w.attributes?.deleted_at)
      .map((w: any) => ({
        id: String(w.id),
        name: String(w.attributes?.name || 'Unnamed Workflow')
      }));
  } catch {
    return [];
  }
}

/**
 * Helper: load church attendance settings from Firestore.
 */
async function loadSettings(churchId: string): Promise<GroupAttendanceSettings> {
  const db = getDb();
  const snap = await db.collection('group_attendance_settings').doc(churchId).get();
  if (!snap.exists) {
    return {
      churchId,
      defaultVisitorWorkflowId: null,
      defaultVisitorWorkflowName: null,
      defaultAddVisitorToGroup: false
    };
  }
  return { churchId, ...(snap.data() as Partial<GroupAttendanceSettings>) };
}

/**
 * Public: GET /api/public/group-attendance/:churchId/info
 * Returns minimal public branding (church name + optional group name) for the login card.
 */
export async function getGroupAttendancePublicInfo(req: any, res: any) {
  const { churchId } = req.params;
  const groupId = req.query?.groupId ? String(req.query.groupId) : null;
  try {
    const db = getDb();
    const churchSnap = await db.collection('churches').doc(churchId).get();
    if (!churchSnap.exists) {
      return res.status(404).json({ error: 'Church not found' });
    }
    const churchData = churchSnap.data() || {};
    let groupName: string | null = null;
    if (groupId) {
      const grpSnap = await db.collection('groups')
        .where('churchId', '==', churchId)
        .where('id', '==', groupId)
        .limit(1)
        .get();
      if (!grpSnap.empty) {
        groupName = grpSnap.docs[0].data()?.name || null;
      }
    }
    res.json({
      churchId,
      churchName: churchData.name || 'Church',
      groupId,
      groupName
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

/**
 * Public: POST /api/public/group-attendance/:churchId/auth/lookup
 * Phone-number lookup matching group leaders in Firestore `people` + `groups.leaderIds`.
 */
export async function lookupGroupAttendanceLeader(req: any, res: any) {
  const { churchId } = req.params;
  const { phone, groupId } = req.body || {};
  const normalizedInput = normalizePhone(phone);

  if (normalizedInput.length < 10) {
    return res.status(400).json({ error: 'Please enter a valid 10-digit cell phone number.' });
  }

  try {
    const db = getDb();
    const [churchSnap, peopleSnap, groupsSnap] = await Promise.all([
      db.collection('churches').doc(churchId).get(),
      db.collection('people').where('churchId', '==', churchId).get(),
      db.collection('groups').where('churchId', '==', churchId).get()
    ]);

    if (!churchSnap.exists) {
      return res.status(404).json({ error: 'Church not found.' });
    }

    // Find all people matching this phone number
    const matchingPeople: any[] = [];
    for (const doc of peopleSnap.docs) {
      const p = doc.data();
      const candidates = [p.phone, p.primary_phone, p.e164Phone].filter(Boolean);
      const isMatch = candidates.some(c => normalizePhone(c) === normalizedInput);
      if (isMatch) matchingPeople.push(p);
    }

    if (matchingPeople.length === 0) {
      return res.status(404).json({
        error: 'We could not find a group leader with that phone number. Please check the number or ask your church staff to confirm your cell number in Planning Center.'
      });
    }

    const matchingPersonIds = new Set(matchingPeople.map(p => String(p.id)));
    const activeGroups = groupsSnap.docs
      .map(d => d.data())
      .filter(g => !g.archivedAt);

    // Filter to groups where this person is listed in leaderIds
    let ledGroups = activeGroups.filter(g =>
      Array.isArray(g.leaderIds) && g.leaderIds.some((lid: any) => matchingPersonIds.has(String(lid)))
    );

    if (groupId) {
      const specificGroup = ledGroups.find(g => String(g.id) === String(groupId));
      if (!specificGroup) {
        return res.status(403).json({
          error: 'That phone number is not listed as a leader for this group in Planning Center.'
        });
      }
      ledGroups = [specificGroup, ...ledGroups.filter(g => String(g.id) !== String(groupId))];
    }

    if (ledGroups.length === 0) {
      return res.status(403).json({
        error: 'We found your profile, but you are not currently listed as a leader of any active Planning Center group.'
      });
    }

    // Pick the matching person who is actually a leader
    const leaderPerson =
      matchingPeople.find(p => ledGroups.some(g => (g.leaderIds || []).map(String).includes(String(p.id)))) ||
      matchingPeople[0];

    const token = `ga_${randomBytes(24).toString('hex')}`;
    const sessionDoc: LeaderSessionDoc = {
      token,
      churchId,
      leaderPersonId: String(leaderPerson.id),
      leaderName: leaderPerson.name || `${leaderPerson.firstName || ''} ${leaderPerson.lastName || ''}`.trim() || 'Group Leader',
      leaderPhone: leaderPerson.phone || leaderPerson.primary_phone || phone,
      leaderAvatar: leaderPerson.avatar || null,
      allowedGroupIds: ledGroups.map(g => String(g.id)),
      createdAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS
    };

    await db.collection('group_attendance_sessions').doc(token).set(sessionDoc);

    const [settings, workflows] = await Promise.all([
      loadSettings(churchId),
      fetchChurchWorkflows(churchId)
    ]);

    res.json({
      token,
      churchName: churchSnap.data()?.name || 'Church',
      leader: {
        id: sessionDoc.leaderPersonId,
        name: sessionDoc.leaderName,
        phone: sessionDoc.leaderPhone,
        avatar: sessionDoc.leaderAvatar
      },
      groups: ledGroups.map(g => ({
        id: String(g.id),
        name: g.name,
        groupTypeName: g.groupTypeName || 'Group',
        membersCount: g.membersCount || (g.memberIds?.length ?? 0),
        campusName: g.campusName || null
      })),
      settings,
      workflows
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Lookup failed' });
  }
}

/**
 * Public (Leader Session): GET /api/public/group-attendance/:churchId/session
 * Restores an existing leader session on reload.
 */
export async function getLeaderSessionData(req: any, res: any) {
  const { churchId } = req.params;
  const session = await verifyLeaderSession(req, churchId);
  if (!session) {
    return res.status(401).json({ error: 'Session expired. Please enter your phone number again.' });
  }

  try {
    const db = getDb();
    const [churchSnap, groupsSnap, settings, workflows] = await Promise.all([
      db.collection('churches').doc(churchId).get(),
      db.collection('groups').where('churchId', '==', churchId).get(),
      loadSettings(churchId),
      fetchChurchWorkflows(churchId)
    ]);

    const allowedSet = new Set(session.allowedGroupIds.map(String));
    const ledGroups = groupsSnap.docs
      .map(d => d.data())
      .filter(g => !g.archivedAt && allowedSet.has(String(g.id)));

    res.json({
      churchName: churchSnap.data()?.name || 'Church',
      leader: {
        id: session.leaderPersonId,
        name: session.leaderName,
        phone: session.leaderPhone,
        avatar: session.leaderAvatar || null
      },
      groups: ledGroups.map(g => ({
        id: String(g.id),
        name: g.name,
        groupTypeName: g.groupTypeName || 'Group',
        membersCount: g.membersCount || (g.memberIds?.length ?? 0),
        campusName: g.campusName || null
      })),
      settings,
      workflows
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

/**
 * Public (Leader Session): GET /api/public/group-attendance/:churchId/groups/:groupId/roster
 * Returns the group's PCO events AND member roster (photo, name, phone, role).
 */
export async function getGroupAttendanceRoster(req: any, res: any) {
  const { churchId, groupId } = req.params;
  const session = await verifyLeaderSession(req, churchId);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });
  if (!session.allowedGroupIds.includes(String(groupId))) {
    return res.status(403).json({ error: 'You do not have access to this group.' });
  }

  try {
    const db = getDb();
    const [grpSnap, peopleSnap] = await Promise.all([
      db.collection('groups').where('churchId', '==', churchId).where('id', '==', groupId).limit(1).get(),
      db.collection('people').where('churchId', '==', churchId).get()
    ]);

    const peopleById = new Map<string, any>();
    for (const doc of peopleSnap.docs) {
      const p = doc.data();
      if (p.id) peopleById.set(String(p.id), p);
    }

    const grpData = grpSnap.empty ? null : grpSnap.docs[0].data();
    const leaderIdSet = new Set<string>((grpData?.leaderIds || []).map(String));
    let memberIds: string[] = Array.isArray(grpData?.memberIds) ? grpData.memberIds.map(String) : [];

    // Fetch live PCO memberships if local memberIds is empty or to ensure fresh roster
    const pcoMembersByPerson = new Map<string, { role: string; name?: string; avatar?: string | null; phone?: string }>();
    try {
      const memRes = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/memberships?include=person&per_page=100`,
        'GET'
      );
      const included = memRes?.included || [];
      const liveIds: string[] = [];
      for (const m of memRes?.data || []) {
        const pid = m.relationships?.person?.data?.id ? String(m.relationships.person.data.id) : null;
        if (!pid) continue;
        liveIds.push(pid);
        const role = m.attributes?.role === 'leader' ? 'leader' : 'member';
        if (role === 'leader') leaderIdSet.add(pid);
        const incPerson = included.find((inc: any) => inc.type === 'Person' && String(inc.id) === pid);
        const pAttrs = incPerson?.attributes || {};
        pcoMembersByPerson.set(pid, {
          role,
          name: `${pAttrs.first_name || ''} ${pAttrs.last_name || ''}`.trim() || undefined,
          avatar: pAttrs.avatar_url || null,
          phone: m.attributes?.phone_number || pAttrs.phone_number || ''
        });
      }
      if (liveIds.length > 0) {
        memberIds = Array.from(new Set(liveIds));
      }
    } catch {
      // Fall back to cached Firestore memberIds
    }

    // Build enriched member cards (picture, name, phone, role)
    const members = memberIds.map(pid => {
      const local = peopleById.get(pid);
      const live = pcoMembersByPerson.get(pid);
      const name = local?.name
        || `${local?.firstName || ''} ${local?.lastName || ''}`.trim()
        || live?.name
        || `Member #${pid}`;
      const phone = local?.phone || local?.primary_phone || live?.phone || '';
      const email = local?.email || local?.primary_email || '';
      const avatar = local?.avatar || live?.avatar || null;
      const role: 'leader' | 'member' = leaderIdSet.has(pid) ? 'leader' : 'member';

      return {
        personId: pid,
        name,
        firstName: local?.firstName || name.split(' ')[0] || '',
        lastName: local?.lastName || name.split(' ').slice(1).join(' ') || '',
        phone,
        email,
        avatar,
        role
      };
    });

    // Sort: leaders first, then alphabetical by name
    members.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'leader' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    // Fetch PCO Events for this group (recent past + upcoming)
    let events: {
      id: string;
      name: string;
      startsAt: string;
      endsAt?: string | null;
      canceled: boolean;
      attendanceSubmitted: boolean;
      attendanceCount: number;
      visitorsCount: number;
    }[] = [];

    try {
      const eventsRes = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/events?order=-starts_at&per_page=25`,
        'GET'
      );
      events = (eventsRes?.data || []).map((e: any) => ({
        id: String(e.id),
        name: e.attributes?.name || grpData?.name || 'Group Meeting',
        startsAt: e.attributes?.starts_at || '',
        endsAt: e.attributes?.ends_at || null,
        canceled: Boolean(e.attributes?.canceled),
        attendanceSubmitted: Boolean(e.attributes?.attendance_submit_requests_sent_at || (e.attributes?.attendance_count || 0) > 0),
        attendanceCount: Number(e.attributes?.attendance_count || 0),
        visitorsCount: Number(e.attributes?.visitors_count || 0)
      }));
    } catch {
      // Fall back to Firestore attendanceHistory if PCO fetch fails
      const hist = Array.isArray(grpData?.attendanceHistory) ? grpData.attendanceHistory : [];
      events = hist.slice(0, 15).map((h: any) => ({
        id: String(h.eventId),
        name: grpData?.name || 'Group Meeting',
        startsAt: h.date,
        endsAt: null,
        canceled: false,
        attendanceSubmitted: (h.count || 0) > 0,
        attendanceCount: h.count || 0,
        visitorsCount: h.visitors || 0
      }));
    }

    // Overlay any local submissions onto event submitted flags
    const subsSnap = await db.collection('group_attendance_submissions')
      .where('churchId', '==', churchId)
      .where('groupId', '==', groupId)
      .get();
    const localSubByEvent = new Map<string, any>();
    for (const d of subsSnap.docs) {
      const sub = d.data();
      if (sub.eventId) localSubByEvent.set(String(sub.eventId), sub);
    }

    events = events.map(ev => {
      const localSub = localSubByEvent.get(ev.id);
      if (!localSub) return ev;
      return {
        ...ev,
        canceled: Boolean(localSub.canceled ?? ev.canceled),
        attendanceSubmitted: true,
        attendanceCount: localSub.presentCount ?? ev.attendanceCount,
        visitorsCount: localSub.visitorsCount ?? ev.visitorsCount
      };
    });

    res.json({
      group: {
        id: String(groupId),
        name: grpData?.name || 'Group',
        groupTypeName: grpData?.groupTypeName || 'Group'
      },
      members,
      events
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

/**
 * Public (Leader Session): GET /api/public/group-attendance/:churchId/groups/:groupId/events/:eventId/attendance
 * Loads existing attendance marks & visitors for a specific event (from local submission + PCO).
 */
export async function getGroupEventAttendance(req: any, res: any) {
  const { churchId, groupId, eventId } = req.params;
  const session = await verifyLeaderSession(req, churchId);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });
  if (!session.allowedGroupIds.includes(String(groupId))) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  try {
    const db = getDb();
    const subId = `${churchId}_${groupId}_${eventId}`;
    const subSnap = await db.collection('group_attendance_submissions').doc(subId).get();

    if (subSnap.exists) {
      const sub = subSnap.data()!;
      return res.json({
        source: 'local',
        canceled: Boolean(sub.canceled),
        presentPersonIds: (sub.attendees || []).filter((a: any) => a.attended).map((a: any) => String(a.personId)),
        visitors: sub.visitors || [],
        lastSubmittedAt: sub.submittedAt || null,
        syncSummary: sub.syncSummary || null
      });
    }

    // Otherwise check PCO directly for existing attendance on this event
    const presentPersonIds: string[] = [];
    try {
      const attRes = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/events/${eventId}/attendances?per_page=100`,
        'GET'
      );
      for (const a of attRes?.data || []) {
        if (a.attributes?.attended === true) {
          const pid = a.relationships?.person?.data?.id;
          if (pid) presentPersonIds.push(String(pid));
        }
      }
    } catch {
      // Non-fatal
    }

    res.json({
      source: 'pco',
      canceled: false,
      presentPersonIds,
      visitors: [],
      lastSubmittedAt: null,
      syncSummary: null
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

/**
 * Public (Leader Session): GET /api/public/group-attendance/:churchId/people-search?q=...
 * Searches church people so leaders can add an existing church member as a visitor without duplicating.
 */
export async function searchPeopleForVisitor(req: any, res: any) {
  const { churchId } = req.params;
  const session = await verifyLeaderSession(req, churchId);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });

  const q = String(req.query?.q || '').trim().toLowerCase();
  const qDigits = normalizePhone(q);
  if (q.length < 2) {
    return res.json([]);
  }

  try {
    const db = getDb();
    const peopleSnap = await db.collection('people').where('churchId', '==', churchId).get();
    const results: any[] = [];

    for (const doc of peopleSnap.docs) {
      const p = doc.data();
      const name = String(p.name || `${p.firstName || ''} ${p.lastName || ''}`.trim());
      const email = String(p.email || p.primary_email || '');
      const phone = String(p.phone || p.primary_phone || '');

      const matchesText =
        name.toLowerCase().includes(q) ||
        email.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && normalizePhone(phone).includes(qDigits));

      if (matchesText) {
        results.push({
          id: String(p.id),
          name,
          firstName: p.firstName || name.split(' ')[0] || '',
          lastName: p.lastName || name.split(' ').slice(1).join(' ') || '',
          phone,
          email,
          avatar: p.avatar || null
        });
        if (results.length >= 15) break;
      }
    }

    res.json(results);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

/**
 * Public (Leader Session): POST /api/public/group-attendance/:churchId/groups/:groupId/events/:eventId/submit
 * Saves attendance & visitors to Firestore and syncs back into Planning Center.
 */
export async function submitGroupEventAttendance(req: any, res: any) {
  const { churchId, groupId, eventId } = req.params;
  const session = await verifyLeaderSession(req, churchId);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });
  if (!session.allowedGroupIds.includes(String(groupId))) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const {
    groupName = 'Group',
    eventDate = new Date().toISOString(),
    canceled = false,
    attendees = [],
    visitors = []
  } = req.body || {};

  const log = createServerLogger(getDb());

  try {
    const db = getDb();
    const submissionId = `${churchId}_${groupId}_${eventId}`;

    const cleanAttendees: GroupAttendanceMemberInput[] = Array.isArray(attendees)
      ? attendees.map((a: any) => ({
          personId: String(a.personId),
          attended: Boolean(a.attended),
          role: a.role === 'leader' ? 'leader' : a.role === 'visitor' ? 'visitor' : 'member'
        }))
      : [];

    const cleanVisitors: GroupVisitorInput[] = Array.isArray(visitors)
      ? visitors.map((v: any) => ({
          tempId: v.tempId ? String(v.tempId) : undefined,
          existingPersonId: v.existingPersonId ? String(v.existingPersonId) : null,
          firstName: String(v.firstName || '').trim(),
          lastName: String(v.lastName || '').trim(),
          phone: String(v.phone || '').trim(),
          email: String(v.email || '').trim(),
          street: String(v.street || '').trim(),
          city: String(v.city || '').trim(),
          state: String(v.state || '').trim(),
          zip: String(v.zip || '').trim(),
          notes: String(v.notes || '').trim(),
          addToGroup: Boolean(v.addToGroup),
          enrollInWorkflowId: v.enrollInWorkflowId ? String(v.enrollInWorkflowId) : null
        }))
      : [];

    // Execute PCO Sync Pipeline
    const syncSummary = await syncGroupAttendanceToPco({
      churchId,
      groupId: String(groupId),
      groupName: String(groupName),
      eventId: String(eventId),
      eventDate: String(eventDate),
      canceled: Boolean(canceled),
      attendees: cleanAttendees,
      visitors: cleanVisitors
    });

    // Enrich visitors with resolved PCO personIds so re-opening doesn't duplicate
    const resolvedVisitors = cleanVisitors.map((v, idx) => {
      const vr = syncSummary.visitors[idx];
      return {
        ...v,
        existingPersonId: vr?.personId || v.existingPersonId || null,
        pcoSyncAction: vr?.personAction || null,
        addedToGroup: vr?.addedToGroup ?? v.addToGroup,
        enrolledInWorkflow: vr?.enrolledInWorkflow ?? false
      };
    });

    const presentMembersCount = canceled ? 0 : cleanAttendees.filter(a => a.attended).length;
    const visitorsCount = canceled ? 0 : resolvedVisitors.length;
    const presentCount = presentMembersCount + visitorsCount;

    const docData = {
      id: submissionId,
      churchId,
      groupId: String(groupId),
      groupName: String(groupName),
      eventId: String(eventId),
      eventDate: String(eventDate),
      canceled: Boolean(canceled),
      submittedByPersonId: session.leaderPersonId,
      submittedByName: session.leaderName,
      attendees: cleanAttendees,
      visitors: resolvedVisitors,
      presentMembersCount,
      visitorsCount,
      presentCount,
      syncSummary,
      submittedAt: Date.now()
    };

    await db.collection('group_attendance_submissions').doc(submissionId).set(docData, { merge: true });

    log.info(`Group attendance submitted for ${groupName} (${eventId})`, 'sync', {
      churchId, groupId, eventId, presentCount, visitorsCount, overallStatus: syncSummary.overallStatus
    }, churchId);

    res.json({
      success: true,
      submissionId,
      presentMembersCount,
      visitorsCount,
      presentCount,
      syncSummary
    });
  } catch (e: any) {
    log.error(`Group attendance submission failed: ${e.message}`, 'sync', { churchId, groupId, eventId }, churchId);
    res.status(500).json({ error: e.message || 'Failed to submit attendance' });
  }
}

// ─── Staff / Admin Endpoints (used in GroupsView.tsx) ────────────────────────

export async function getGroupAttendanceSettings(req: any, res: any) {
  const { churchId } = req.params;
  try {
    const settings = await loadSettings(churchId);
    res.json(settings);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

export async function saveGroupAttendanceSettings(req: any, res: any) {
  const { churchId } = req.params;
  const { defaultVisitorWorkflowId, defaultVisitorWorkflowName, defaultAddVisitorToGroup } = req.body || {};
  try {
    const db = getDb();
    const doc: GroupAttendanceSettings = {
      churchId,
      defaultVisitorWorkflowId: defaultVisitorWorkflowId || null,
      defaultVisitorWorkflowName: defaultVisitorWorkflowName || null,
      defaultAddVisitorToGroup: Boolean(defaultAddVisitorToGroup),
      updatedAt: Date.now()
    };
    await db.collection('group_attendance_settings').doc(churchId).set(doc, { merge: true });
    res.json({ success: true, settings: doc });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

export async function listGroupAttendanceWorkflows(req: any, res: any) {
  const { churchId } = req.params;
  try {
    const workflows = await fetchChurchWorkflows(churchId);
    res.json(workflows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

export async function listGroupAttendanceSubmissions(req: any, res: any) {
  const { churchId } = req.params;
  try {
    const db = getDb();
    const snap = await db.collection('group_attendance_submissions')
      .where('churchId', '==', churchId)
      .get();
    const submissions = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => (b.submittedAt || 0) - (a.submittedAt || 0))
      .slice(0, 50);
    res.json(submissions);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

export async function retryGroupAttendanceSync(req: any, res: any) {
  const { churchId, submissionId } = req.params;
  try {
    const db = getDb();
    const docRef = db.collection('group_attendance_submissions').doc(submissionId);
    const snap = await docRef.get();
    if (!snap.exists || snap.data()?.churchId !== churchId) {
      return res.status(404).json({ error: 'Submission not found' });
    }
    const sub = snap.data()!;
    const syncSummary = await syncGroupAttendanceToPco({
      churchId,
      groupId: sub.groupId,
      groupName: sub.groupName || 'Group',
      eventId: sub.eventId,
      eventDate: sub.eventDate,
      canceled: Boolean(sub.canceled),
      attendees: sub.attendees || [],
      visitors: sub.visitors || []
    });

    await docRef.set({ syncSummary, lastRetriedAt: Date.now() }, { merge: true });
    res.json({ success: true, syncSummary });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}
