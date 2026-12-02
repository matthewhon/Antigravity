import { getDb } from './firebase.js';
import { pcoRequest } from './pcoApi.js';
import { createServerLogger } from '../services/logService.js';

export interface GroupVisitorInput {
  tempId?: string;
  existingPersonId?: string | null;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  notes?: string;
  addToGroup?: boolean;
  enrollInWorkflowId?: string | null;
}

export interface GroupAttendanceMemberInput {
  personId: string;
  attended: boolean;
  role: 'leader' | 'member' | 'visitor';
}

export interface VisitorSyncResult {
  tempId?: string;
  name: string;
  personId?: string;
  personAction: 'matched' | 'created' | 'failed';
  addedToGroup: boolean;
  enrolledInWorkflow: boolean;
  noteAdded: boolean;
  warnings: string[];
  error?: string;
}

export interface AttendanceSyncSummary {
  overallStatus: 'synced' | 'partial' | 'fallback_only' | 'failed';
  attendanceWriteMode: 'pco_direct' | 'read_only_fallback' | 'skipped_canceled';
  attendanceSyncedCount: number;
  attendanceFailedCount: number;
  attendanceMessage: string;
  pcoEventUrl: string;
  visitors: VisitorSyncResult[];
  syncedAt: number;
}

export interface GroupAttendanceSettings {
  churchId: string;
  defaultVisitorWorkflowId?: string | null;
  defaultVisitorWorkflowName?: string | null;
  defaultAddVisitorToGroup?: boolean;
  updatedAt?: number;
}

const normalizeDigits = (raw?: string | null): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
};

/**
 * Find an existing PCO person by phone, email, or exact name to avoid creating duplicates.
 */
async function findExistingPcoPerson(
  churchId: string,
  visitor: GroupVisitorInput
): Promise<string | null> {
  const normPhone = normalizeDigits(visitor.phone);
  const normEmail = (visitor.email || '').trim().toLowerCase();
  const normFirst = (visitor.firstName || '').trim().toLowerCase();
  const normLast = (visitor.lastName || '').trim().toLowerCase();

  // 1. Search by phone number first (most reliable unique identifier)
  if (normPhone.length >= 10) {
    try {
      const res = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/people/v2/people?where[search_name_or_email_or_phone_number]=${encodeURIComponent(normPhone)}&include=phone_numbers&per_page=10`
      );
      const people = res?.data || [];
      const included = res?.included || [];
      for (const person of people) {
        const phoneRels = person.relationships?.phone_numbers?.data || [];
        const hasPhone = phoneRels.some((rel: any) => {
          const phoneObj = included.find((inc: any) => inc.type === 'PhoneNumber' && inc.id === rel.id);
          return normalizeDigits(phoneObj?.attributes?.number) === normPhone;
        });
        if (hasPhone) return String(person.id);
      }
    } catch {
      // Fall through to email / name search
    }
  }

  // 2. Search by email
  if (normEmail) {
    try {
      const res = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/people/v2/people?where[search_name_or_email_or_phone_number]=${encodeURIComponent(normEmail)}&include=emails&per_page=10`
      );
      const people = res?.data || [];
      const included = res?.included || [];
      for (const person of people) {
        const emailRels = person.relationships?.emails?.data || [];
        const hasEmail = emailRels.some((rel: any) => {
          const emailObj = included.find((inc: any) => inc.type === 'Email' && inc.id === rel.id);
          return (emailObj?.attributes?.address || '').trim().toLowerCase() === normEmail;
        });
        if (hasEmail) return String(person.id);
      }
    } catch {
      // Fall through to name search
    }
  }

  // 3. Search by exact first + last name if no phone/email match
  if (normFirst && normLast) {
    try {
      const fullName = `${visitor.firstName.trim()} ${visitor.lastName.trim()}`;
      const res = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/people/v2/people?where[search_name]=${encodeURIComponent(fullName)}&per_page=10`
      );
      const people = res?.data || [];
      const exactMatches = people.filter((p: any) =>
        (p.attributes?.first_name || '').trim().toLowerCase() === normFirst &&
        (p.attributes?.last_name || '').trim().toLowerCase() === normLast
      );
      if (exactMatches.length === 1) {
        return String(exactMatches[0].id);
      }
    } catch {
      // Non-fatal
    }
  }

  return null;
}

/**
 * Syncs a single visitor into PCO People, optional Group Membership, optional Workflow Card, and optional Note.
 */
async function syncVisitorToPco(
  churchId: string,
  groupId: string,
  groupName: string,
  eventDate: string,
  visitor: GroupVisitorInput,
  noteCategoryId: string | null
): Promise<VisitorSyncResult> {
  const log = createServerLogger(getDb());
  const displayName = `${(visitor.firstName || '').trim()} ${(visitor.lastName || '').trim()}`.trim() || 'Visitor';
  const result: VisitorSyncResult = {
    tempId: visitor.tempId,
    name: displayName,
    personAction: 'failed',
    addedToGroup: false,
    enrolledInWorkflow: false,
    noteAdded: false,
    warnings: []
  };

  try {
    let personId = visitor.existingPersonId ? String(visitor.existingPersonId) : null;

    if (personId) {
      result.personAction = 'matched';
    } else {
      const foundId = await findExistingPcoPerson(churchId, visitor);
      if (foundId) {
        personId = foundId;
        result.personAction = 'matched';
      } else {
        const created = await pcoRequest(
          churchId,
          'https://api.planningcenteronline.com/people/v2/people',
          'POST',
          {
            data: {
              type: 'Person',
              attributes: {
                first_name: (visitor.firstName || '').trim(),
                last_name: (visitor.lastName || '').trim()
              }
            }
          }
        );
        personId = created?.data?.id ? String(created.data.id) : null;
        if (!personId) throw new Error('Planning Center did not return a Person ID.');
        result.personAction = 'created';
      }
    }

    result.personId = personId;

    // Add phone number if provided and not already on profile
    const normPhone = normalizeDigits(visitor.phone);
    if (normPhone.length >= 7 && visitor.phone?.trim()) {
      try {
        const existingPhones = await pcoRequest(
          churchId,
          `https://api.planningcenteronline.com/people/v2/people/${personId}/phone_numbers`,
          'GET'
        );
        const alreadyHasPhone = (existingPhones?.data || []).some(
          (p: any) => normalizeDigits(p.attributes?.number) === normPhone
        );
        if (!alreadyHasPhone) {
          await pcoRequest(
            churchId,
            `https://api.planningcenteronline.com/people/v2/people/${personId}/phone_numbers`,
            'POST',
            {
              data: {
                type: 'PhoneNumber',
                attributes: {
                  number: visitor.phone.trim(),
                  location: 'Mobile',
                  primary: (existingPhones?.data || []).length === 0
                }
              }
            }
          );
        }
      } catch (e: any) {
        result.warnings.push(`Phone not added: ${e.message}`);
      }
    }

    // Add email if provided and not already on profile
    const trimmedEmail = (visitor.email || '').trim().toLowerCase();
    if (trimmedEmail) {
      try {
        const existingEmails = await pcoRequest(
          churchId,
          `https://api.planningcenteronline.com/people/v2/people/${personId}/emails`,
          'GET'
        );
        const alreadyHasEmail = (existingEmails?.data || []).some(
          (em: any) => (em.attributes?.address || '').trim().toLowerCase() === trimmedEmail
        );
        if (!alreadyHasEmail) {
          await pcoRequest(
            churchId,
            `https://api.planningcenteronline.com/people/v2/people/${personId}/emails`,
            'POST',
            {
              data: {
                type: 'Email',
                attributes: {
                  address: trimmedEmail,
                  location: 'Home',
                  primary: (existingEmails?.data || []).length === 0
                }
              }
            }
          );
        }
      } catch (e: any) {
        result.warnings.push(`Email not added: ${e.message}`);
      }
    }

    // Add address if provided
    if (visitor.street?.trim() || visitor.city?.trim() || visitor.state?.trim() || visitor.zip?.trim()) {
      try {
        await pcoRequest(
          churchId,
          `https://api.planningcenteronline.com/people/v2/people/${personId}/addresses`,
          'POST',
          {
            data: {
              type: 'Address',
              attributes: {
                street_line_1: (visitor.street || '').trim(),
                city: (visitor.city || '').trim(),
                state: (visitor.state || '').trim(),
                zip: (visitor.zip || '').trim(),
                location: 'Home',
                primary: true
              }
            }
          }
        );
      } catch (e: any) {
        result.warnings.push(`Address not added: ${e.message}`);
      }
    }

    // Add PCO People Note if notes provided and we have a note category
    const cleanNotes = (visitor.notes || '').trim();
    if (cleanNotes && noteCategoryId) {
      try {
        const formattedDate = eventDate ? eventDate.split('T')[0] : new Date().toISOString().split('T')[0];
        await pcoRequest(
          churchId,
          `https://api.planningcenteronline.com/people/v2/people/${personId}/notes`,
          'POST',
          {
            data: {
              type: 'Note',
              attributes: {
                note: `[Group Visitor — ${groupName} on ${formattedDate}] ${cleanNotes}`,
                note_category_id: noteCategoryId
              }
            }
          }
        );
        result.noteAdded = true;
      } catch (e: any) {
        result.warnings.push(`Note not added: ${e.message}`);
      }
    }

    // Add to PCO Group Roster if requested
    if (visitor.addToGroup) {
      try {
        await pcoRequest(
          churchId,
          `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/memberships`,
          'POST',
          {
            data: {
              type: 'Membership',
              attributes: {
                role: 'member'
              },
              relationships: {
                person: {
                  data: { type: 'Person', id: personId }
                }
              }
            }
          }
        );
        result.addedToGroup = true;
      } catch (e: any) {
        // 422 often means already a member of this group
        if (String(e.message || '').includes('422') || String(e.message || '').toLowerCase().includes('already')) {
          result.addedToGroup = true;
        } else {
          result.warnings.push(`Group membership failed: ${e.message}`);
        }
      }
    }

    // Enroll in PCO Workflow if requested
    if (visitor.enrollInWorkflowId) {
      try {
        await pcoRequest(
          churchId,
          `https://api.planningcenteronline.com/people/v2/workflows/${visitor.enrollInWorkflowId}/cards`,
          'POST',
          {
            data: {
              type: 'WorkflowCard',
              attributes: {
                person_id: personId
              }
            }
          }
        );
        result.enrolledInWorkflow = true;
      } catch (e: any) {
        result.warnings.push(`Workflow enrollment failed: ${e.message}`);
      }
    }

    // Cache/upsert new visitor into local Firestore `people` so they appear immediately in Pastoral Care
    if (result.personAction === 'created' && personId) {
      try {
        const db = getDb();
        await db.collection('people').doc(`${churchId}_${personId}`).set({
          id: personId,
          churchId,
          name: displayName,
          firstName: (visitor.firstName || '').trim(),
          lastName: (visitor.lastName || '').trim(),
          phone: visitor.phone?.trim() || '',
          primary_phone: visitor.phone?.trim() || '',
          email: trimmedEmail || '',
          primary_email: trimmedEmail || '',
          createdAt: new Date().toISOString(),
          lastUpdated: Date.now()
        }, { merge: true });
      } catch {
        // Non-fatal local cache update
      }
    }

    log.info(`Synced group visitor ${displayName} (${personId}) to PCO`, 'sync', {
      churchId, groupId, personId, action: result.personAction, addedToGroup: result.addedToGroup, enrolledInWorkflow: result.enrolledInWorkflow
    }, churchId);
  } catch (err: any) {
    result.error = err?.message || 'Failed to sync visitor to Planning Center';
    log.warn(`Visitor PCO sync failed for ${displayName}: ${result.error}`, 'sync', { churchId, groupId }, churchId);
  }

  return result;
}

/**
 * Full PCO sync pipeline for a group event attendance submission:
 * 1. Syncs all visitors to PCO People (+ optional Group Membership, Workflow Card, Note).
 * 2. Attempts Tier A direct attendance write to PCO Groups API, with automatic Tier B fallback if PCO rejects writes.
 * 3. Updates local Firestore `groups` attendanceHistory & memberIds immediately.
 */
export async function syncGroupAttendanceToPco(params: {
  churchId: string;
  groupId: string;
  groupName: string;
  eventId: string;
  eventDate: string;
  canceled: boolean;
  attendees: GroupAttendanceMemberInput[];
  visitors: GroupVisitorInput[];
}): Promise<AttendanceSyncSummary> {
  const { churchId, groupId, groupName, eventId, eventDate, canceled, attendees, visitors } = params;
  const log = createServerLogger(getDb());
  const pcoEventUrl = `https://groups.planningcenteronline.com/groups/${groupId}/events/${eventId}`;

  // Fetch a default PCO note category once if any visitor has notes
  let noteCategoryId: string | null = null;
  if (visitors.some(v => (v.notes || '').trim().length > 0)) {
    try {
      const catRes = await pcoRequest(
        churchId,
        'https://api.planningcenteronline.com/people/v2/note_categories?per_page=10',
        'GET'
      );
      const cats = catRes?.data || [];
      const preferred = cats.find((c: any) => /general|group|care|visitor/i.test(c.attributes?.name || '')) || cats[0];
      if (preferred?.id) noteCategoryId = String(preferred.id);
    } catch {
      // Non-fatal
    }
  }

  // 1. Sync visitors to PCO People / Group / Workflow
  const visitorResults: VisitorSyncResult[] = [];
  for (const v of visitors) {
    const res = await syncVisitorToPco(churchId, groupId, groupName, eventDate, v, noteCategoryId);
    visitorResults.push(res);
  }

  // Combine member attendees + successfully synced visitors
  const combinedAttendees: GroupAttendanceMemberInput[] = [...attendees];
  for (const vr of visitorResults) {
    if (vr.personId && !combinedAttendees.some(a => a.personId === vr.personId)) {
      combinedAttendees.push({
        personId: vr.personId,
        attended: true,
        role: vr.addedToGroup ? 'member' : 'visitor'
      });
    }
  }

  // 2. Attempt Tier A direct attendance write to PCO Groups API
  let attendanceWriteMode: AttendanceSyncSummary['attendanceWriteMode'] = 'pco_direct';
  let attendanceSyncedCount = 0;
  let attendanceFailedCount = 0;
  let attendanceMessage = '';

  if (canceled) {
    attendanceWriteMode = 'skipped_canceled';
    attendanceMessage = 'Event marked as canceled (did not meet).';
  } else {
    try {
      const existingAttRes = await pcoRequest(
        churchId,
        `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/events/${eventId}/attendances?per_page=100`,
        'GET'
      );
      const existingByPerson = new Map<string, string>();
      for (const rec of existingAttRes?.data || []) {
        const pid = rec.relationships?.person?.data?.id;
        if (pid) existingByPerson.set(String(pid), String(rec.id));
      }

      for (const att of combinedAttendees) {
        const existingAttId = existingByPerson.get(String(att.personId));
        if (!existingAttId && !att.attended) {
          // No need to create an absent record that doesn't exist yet
          continue;
        }

        try {
          if (existingAttId) {
            await pcoRequest(
              churchId,
              `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/events/${eventId}/attendances/${existingAttId}`,
              'PATCH',
              {
                data: {
                  type: 'Attendance',
                  id: existingAttId,
                  attributes: {
                    attended: att.attended,
                    role: att.role
                  }
                }
              }
            );
          } else {
            await pcoRequest(
              churchId,
              `https://api.planningcenteronline.com/groups/v2/groups/${groupId}/events/${eventId}/attendances`,
              'POST',
              {
                data: {
                  type: 'Attendance',
                  attributes: {
                    attended: true,
                    role: att.role
                  },
                  relationships: {
                    person: {
                      data: { type: 'Person', id: String(att.personId) }
                    }
                  }
                }
              }
            );
          }
          attendanceSyncedCount++;
        } catch (attErr: any) {
          const msg = String(attErr?.message || '');
          // PCO Groups API historically returns 403/404/405 for attendance write endpoints
          if (msg.includes('403') || msg.includes('404') || msg.includes('405')) {
            attendanceWriteMode = 'read_only_fallback';
            attendanceMessage = 'Saved to Pastoral Care. Planning Center Groups API does not allow direct attendance writes on this endpoint — open the event in PCO Groups to confirm if needed.';
            log.info('PCO Groups Attendance endpoint is read-only; using Tier B fallback', 'sync', { churchId, groupId, eventId }, churchId);
            break;
          }
          attendanceFailedCount++;
        }
      }

      if (attendanceWriteMode === 'pco_direct') {
        attendanceMessage = attendanceFailedCount === 0
          ? `Synced ${attendanceSyncedCount} attendance record${attendanceSyncedCount === 1 ? '' : 's'} directly to Planning Center.`
          : `Synced ${attendanceSyncedCount} records (${attendanceFailedCount} failed).`;
      }
    } catch (err: any) {
      attendanceWriteMode = 'read_only_fallback';
      attendanceMessage = `Saved to Pastoral Care; could not push attendance directly to PCO (${err?.message || 'API error'}).`;
    }
  }

  // 3. Always update local Firestore `groups` attendanceHistory & memberIds immediately
  try {
    const db = getDb();
    const grpSnap = await db.collection('groups')
      .where('churchId', '==', churchId)
      .where('id', '==', groupId)
      .limit(1)
      .get();

    if (!grpSnap.empty) {
      const grpDoc = grpSnap.docs[0];
      const grpData = grpDoc.data() || {};
      const presentAttendees = combinedAttendees.filter(a => a.attended);
      const presentVisitors = presentAttendees.filter(a => a.role === 'visitor').length;
      const presentMembers = presentAttendees.length - presentVisitors;
      const attendeeIds = presentAttendees.map(a => String(a.personId));

      const history: any[] = Array.isArray(grpData.attendanceHistory) ? [...grpData.attendanceHistory] : [];
      const newEntry = {
        eventId,
        date: eventDate,
        count: canceled ? 0 : presentAttendees.length,
        members: canceled ? 0 : presentMembers,
        visitors: canceled ? 0 : presentVisitors,
        attendeeIds: canceled ? [] : attendeeIds
      };

      const existingIdx = history.findIndex(h => String(h.eventId) === String(eventId));
      if (existingIdx >= 0) {
        history[existingIdx] = newEntry;
      } else {
        history.unshift(newEntry);
      }

      const memberIds: string[] = Array.isArray(grpData.memberIds) ? [...grpData.memberIds] : [];
      for (const vr of visitorResults) {
        if (vr.addedToGroup && vr.personId && !memberIds.includes(vr.personId)) {
          memberIds.push(vr.personId);
        }
      }

      await grpDoc.ref.set({
        attendanceHistory: history,
        memberIds,
        membersCount: memberIds.length || grpData.membersCount || 0,
        lastUpdated: Date.now()
      }, { merge: true });
    }
  } catch (localErr: any) {
    log.warn(`Failed to update local group attendanceHistory: ${localErr?.message}`, 'sync', { churchId, groupId, eventId }, churchId);
  }

  const anyVisitorFailed = visitorResults.some(v => v.personAction === 'failed');
  let overallStatus: AttendanceSyncSummary['overallStatus'] = 'synced';
  if (anyVisitorFailed && attendanceWriteMode === 'read_only_fallback') {
    overallStatus = 'partial';
  } else if (anyVisitorFailed || attendanceFailedCount > 0) {
    overallStatus = 'partial';
  } else if (attendanceWriteMode === 'read_only_fallback') {
    overallStatus = visitorResults.length > 0 ? 'partial' : 'fallback_only';
  }

  return {
    overallStatus,
    attendanceWriteMode,
    attendanceSyncedCount,
    attendanceFailedCount,
    attendanceMessage,
    pcoEventUrl,
    visitors: visitorResults,
    syncedAt: Date.now()
  };
}
