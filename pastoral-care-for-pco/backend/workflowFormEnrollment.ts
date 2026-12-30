/**
 * Form Submission → Barnabas Workflow Enrollment
 *
 * Enrolls a person who submits a Barnabas Form (or Website Studio built-in inquiry form)
 * into every active Barnabas Workflow (`smsWorkflows`) that either:
 *   1. Has `trigger === 'form_submission'` and `triggerFormId === formId`, OR
 *   2. Is explicitly listed in `directWorkflowIds` (e.g., Form Settings `actions.enrollInBarnabasWorkflowId`
 *      or a Website Studio built-in inquiry block's `workflowId`).
 *
 * Deduplicates across both sources so a contact is never enrolled twice in the same
 * workflow from a single form submission, and respects each workflow's `allowReentry` flag.
 */
import { FieldValue } from 'firebase-admin/firestore';

export interface FormWorkflowContact {
    churchId: string;
    formId?: string | null;
    formName?: string | null;
    submissionId?: string | null;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    email?: string;
    phone?: string;
    city?: string;
    state?: string;
    birthday?: string | null;
    anniversary?: string | null;
    personId?: string | null;
    formSummary?: string;
    /** Explicit workflow IDs attached to the form or website block */
    directWorkflowIds?: string[];
}

export interface ExtractedFormFields {
    firstName: string;
    lastName: string;
    fullName: string;
    email: string;
    phone: string;
    middleName: string;
    nickname: string;
    gender: string;
    birthday: string;
    anniversary: string;
    maritalStatus: string;
    medicalNotes: string;
    grade: string;
    street: string;
    city: string;
    state: string;
    zip: string;
    generalNotes: string;
    noteLines: string[];
    formSummary: string;
}

/**
 * Normalize a raw phone string to E.164 format.
 * Returns empty string if no valid phone digits are present.
 */
export function normalizeFormPhone(raw?: string | null): string {
    if (!raw) return '';
    const trimmed = String(raw).trim();
    if (!trimmed) return '';
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    if (trimmed.startsWith('+') && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
    if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
    return '';
}

/**
 * Expand legacy `formConfig.fields` object maps into the modern `customFields` array format.
 */
export function normalizeFormFieldsList(formConfig: any): any[] {
    if (Array.isArray(formConfig?.customFields) && formConfig.customFields.length > 0) {
        return formConfig.customFields;
    }
    if (Array.isArray(formConfig?.fields) && formConfig.fields.length > 0) {
        return formConfig.fields;
    }
    const result: any[] = [];
    if (formConfig?.fields && typeof formConfig.fields === 'object') {
        const order = [
            'firstName', 'middleName', 'lastName', 'nickname',
            'email', 'phone', 'address', 'birthday', 'gender',
            'maritalStatus', 'anniversary', 'grade', 'medicalNotes',
            'firstTimeVisitor', 'howHeard', 'interests',
            'customQuestion1', 'customQuestion2', 'notes',
        ];
        const keys = [
            ...order.filter(k => Object.prototype.hasOwnProperty.call(formConfig.fields, k)),
            ...Object.keys(formConfig.fields).filter(k => !order.includes(k)),
        ];

        for (const key of keys) {
            const f: any = formConfig.fields[key];
            if (!f?.enabled) continue;

            if (key === 'address') {
                result.push({ id: 'heading_address', type: 'section_heading', label: 'Home Address', required: false, mapToPco: 'none' });
                result.push({ id: 'street', type: 'text', label: 'Street Address', placeholder: '123 Main St', required: !!f.required, mapToPco: 'street' });
                result.push({ id: 'city', type: 'text', label: 'City', required: !!f.required, mapToPco: 'city' });
                result.push({ id: 'state', type: 'text', label: 'State', placeholder: 'TX', required: !!f.required, mapToPco: 'state' });
                result.push({ id: 'zip', type: 'text', label: 'ZIP Code', required: !!f.required, mapToPco: 'zip' });
                continue;
            }

            let type = 'text';
            let options: string[] | undefined;
            if (key === 'interests') {
                type = 'checkboxes';
                options = ['Connect Group', 'Serving / Volunteer', 'Baptism', 'Membership', 'Child Dedication', 'Other'];
            } else if (key === 'firstTimeVisitor') {
                type = 'checkbox_single';
            } else if (key === 'medicalNotes' || key === 'notes') {
                type = 'paragraph';
            } else if (key === 'birthday' || key === 'anniversary') {
                type = 'date';
            } else if (key === 'gender') {
                type = 'select';
                options = ['Male', 'Female'];
            } else if (key === 'maritalStatus') {
                type = 'select';
                options = ['Single', 'Married', 'Divorced', 'Widowed', 'Separated'];
            } else if (key === 'grade') {
                type = 'select';
                options = ['Kindergarten', '1st Grade', '2nd Grade', '3rd Grade', '4th Grade', '5th Grade', '6th Grade', '7th Grade', '8th Grade', '9th Grade', '10th Grade', '11th Grade', '12th Grade'];
            }

            result.push({
                id: key,
                type,
                label: f.customLabel || f.label || key,
                required: !!f.required,
                mapToPco: key,
                ...(options ? { options } : {}),
            });
        }
    }
    return result;
}

/**
 * Unwrap flat or `{ responses: {...} }` submission payloads.
 */
export function unwrapSubmissionPayload(rawBody: any): Record<string, any> {
    if (!rawBody || typeof rawBody !== 'object') return {};
    if (rawBody.responses && typeof rawBody.responses === 'object' && !Array.isArray(rawBody.responses)) {
        return rawBody.responses;
    }
    return rawBody;
}

/**
 * Extract structured contact details and a readable summary from a form submission.
 * Uses explicit `mapToPco` mappings first and falls back to label/id heuristics
 * when a church admin created custom text fields without setting `mapToPco`.
 */
export function extractFormSubmissionContact(
    formConfig: any,
    submissionsData: Record<string, any>,
): ExtractedFormFields {
    const customFields = normalizeFormFieldsList(formConfig);

    let firstName = '';
    let lastName = '';
    let fullNameFromHeuristic = '';
    let email = '';
    let phone = '';
    let middleName = '';
    let nickname = '';
    let gender = '';
    let birthday = '';
    let anniversary = '';
    let maritalStatus = '';
    let medicalNotes = '';
    let grade = '';
    let street = '';
    let city = '';
    let state = '';
    let zip = '';
    let generalNotes = '';
    const noteLines: string[] = [];
    const summaryLines: string[] = [];

    for (const field of customFields) {
        if (!field || field.type === 'section_heading' || field.type === 'text_block') continue;
        const val = submissionsData[field.id];
        if (val === undefined || val === null || val === '') continue;

        const displayVal = Array.isArray(val)
            ? val.join(', ')
            : typeof val === 'boolean'
                ? (val ? 'Yes' : 'No')
                : String(val).trim();

        if (!displayVal) continue;

        summaryLines.push(`${field.label || field.id}: ${displayVal}`);

        const mapped = field.mapToPco;
        if (mapped === 'firstName') firstName = displayVal;
        else if (mapped === 'lastName') lastName = displayVal;
        else if (mapped === 'email') email = displayVal;
        else if (mapped === 'phone') phone = displayVal;
        else if (mapped === 'middleName') middleName = displayVal;
        else if (mapped === 'nickname') nickname = displayVal;
        else if (mapped === 'gender') gender = displayVal;
        else if (mapped === 'birthday') birthday = displayVal;
        else if (mapped === 'anniversary') anniversary = displayVal;
        else if (mapped === 'maritalStatus') maritalStatus = displayVal;
        else if (mapped === 'medicalNotes') medicalNotes = displayVal;
        else if (mapped === 'grade') grade = displayVal;
        else if (mapped === 'street') street = displayVal;
        else if (mapped === 'city') city = displayVal;
        else if (mapped === 'state') state = displayVal;
        else if (mapped === 'zip') zip = displayVal;
        else if (mapped === 'notes') generalNotes = displayVal;
        else {
            noteLines.push(`• ${field.label}: ${displayVal}`);

            // Gentle heuristic fallback when mapToPco is 'none' / omitted
            const hint = `${field.id || ''} ${field.label || ''}`.toLowerCase();
            if (!email && (hint.includes('email') || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(displayVal))) {
                email = displayVal;
            } else if (!phone && /(phone|mobile|cell|sms|text number)/i.test(hint) && normalizeFormPhone(displayVal)) {
                phone = displayVal;
            } else if (!firstName && /first\s*name/i.test(hint)) {
                firstName = displayVal;
            } else if (!lastName && /last\s*name/i.test(hint)) {
                lastName = displayVal;
            } else if (!fullNameFromHeuristic && /(full\s*name|your\s*name|^name$)/i.test(hint)) {
                fullNameFromHeuristic = displayVal;
            }
        }
    }

    // Fallback: if customFields was empty (e.g. raw keys submitted directly), check common keys
    if (customFields.length === 0) {
        if (typeof submissionsData.firstName === 'string') firstName = submissionsData.firstName.trim();
        if (typeof submissionsData.lastName === 'string') lastName = submissionsData.lastName.trim();
        if (typeof submissionsData.name === 'string') fullNameFromHeuristic = submissionsData.name.trim();
        if (typeof submissionsData.email === 'string') email = submissionsData.email.trim();
        if (typeof submissionsData.phone === 'string') phone = submissionsData.phone.trim();
        if (typeof submissionsData.notes === 'string') generalNotes = submissionsData.notes.trim();
    }

    if (!firstName && !lastName && fullNameFromHeuristic) {
        const parts = fullNameFromHeuristic.split(/\s+/).filter(Boolean);
        firstName = parts[0] || '';
        lastName = parts.slice(1).join(' ');
    }

    const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || fullNameFromHeuristic;

    return {
        firstName,
        lastName,
        fullName,
        email,
        phone,
        middleName,
        nickname,
        gender,
        birthday,
        anniversary,
        maritalStatus,
        medicalNotes,
        grade,
        street,
        city,
        state,
        zip,
        generalNotes,
        noteLines,
        formSummary: summaryLines.join('\n'),
    };
}

/**
 * Compute when Step 0 should fire upon enrollment.
 * If Step 0 has no delay (default), returns `nowMs` so it fires immediately on the next tick.
 * If the workflow starts with a Delay node before Action 1, respects that delay/schedule.
 */
export function computeInitialStepSendAt(step: any, nowMs: number): number {
    if (!step) return nowMs;
    const scheduleType: string = step.scheduleType || 'relative';
    const timeParts = (step.scheduleTime || '09:00').split(':').map(Number);
    const schedHours = Number.isFinite(timeParts[0]) ? timeParts[0] : 9;
    const schedMinutes = Number.isFinite(timeParts[1]) ? timeParts[1] : 0;

    if (scheduleType === 'day_of_week') {
        const targetDay: number = step.scheduleDayOfWeek ?? 1;
        const candidate = new Date(nowMs);
        candidate.setHours(schedHours, schedMinutes, 0, 0);
        for (let i = 0; i <= 7; i++) {
            if (candidate.getDay() === targetDay && candidate.getTime() > nowMs) {
                return candidate.getTime();
            }
            candidate.setDate(candidate.getDate() + 1);
        }
    }

    if (scheduleType === 'specific_date' && step.scheduleDate) {
        const parts = String(step.scheduleDate).split('-').map(Number);
        if (parts.length === 3) {
            const candidate = new Date(parts[0], parts[1] - 1, parts[2], schedHours, schedMinutes, 0, 0);
            if (!Number.isNaN(candidate.getTime())) return candidate.getTime();
        }
    }

    if (scheduleType === 'day_of_month') {
        const targetDate: number = step.scheduleDayOfMonth ?? 1;
        const ref = new Date(nowMs);
        let year = ref.getFullYear();
        let month = ref.getMonth();
        for (let guard = 0; guard < 24; guard++) {
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            if (targetDate <= daysInMonth) {
                const candidate = new Date(year, month, targetDate, schedHours, schedMinutes, 0, 0);
                if (candidate.getTime() > nowMs) return candidate.getTime();
            }
            month++;
            if (month > 11) {
                month = 0;
                year++;
            }
        }
    }

    const delayMs = (step.delayDays || 0) * 86_400_000 + (step.delayHours || 0) * 3_600_000;
    return delayMs > 0 ? nowMs + delayMs : nowMs;
}

/**
 * Enroll a form submitter into all matching active Barnabas Workflows (`smsWorkflows`).
 */
export async function enrollContactInFormWorkflows(
    db: any,
    log: { info: Function; warn: Function; error: Function },
    contact: FormWorkflowContact,
): Promise<{ enrolledWorkflowIds: string[]; skippedWorkflowIds: string[] }> {
    const enrolledWorkflowIds: string[] = [];
    const skippedWorkflowIds: string[] = [];

    const churchId = String(contact.churchId || '').trim();
    if (!churchId) return { enrolledWorkflowIds, skippedWorkflowIds };

    const e164 = normalizeFormPhone(contact.phone);
    const email = (contact.email || '').trim().toLowerCase();
    const rawEmail = (contact.email || '').trim();
    const fullName = (contact.fullName || [contact.firstName, contact.lastName].filter(Boolean).join(' ')).trim();
    const personId = contact.personId ? String(contact.personId).trim() : null;

    // 1. Collect matching workflows (deduplicated by workflow doc ID)
    const workflowMap = new Map<string, { ref: any; data: any }>();

    if (contact.formId) {
        // Uses existing composite index (churchId, isActive, trigger) on smsWorkflows
        const triggerSnap = await db.collection('smsWorkflows')
            .where('churchId', '==', churchId)
            .where('isActive', '==', true)
            .where('trigger', '==', 'form_submission')
            .get()
            .catch((err: any) => {
                log.warn(`[FormWorkflow] Query by trigger failed: ${err?.message}`, 'forms', { formId: contact.formId }, churchId);
                return null;
            });

        for (const doc of triggerSnap?.docs || []) {
            const data = doc.data() || {};
            if (data.triggerFormId === contact.formId) {
                workflowMap.set(doc.id, { ref: doc.ref, data });
            }
        }
    }

    const directIds = Array.from(new Set((contact.directWorkflowIds || []).map(s => String(s || '').trim()).filter(Boolean)));
    for (const wfId of directIds) {
        if (workflowMap.has(wfId)) continue;
        const wfRef = db.collection('smsWorkflows').doc(wfId);
        const wfSnap = await wfRef.get().catch(() => null);
        if (!wfSnap?.exists) continue;
        const data = wfSnap.data() || {};
        if (data.churchId === churchId && data.isActive === true) {
            workflowMap.set(wfId, { ref: wfRef, data });
        }
    }

    if (workflowMap.size === 0) {
        return { enrolledWorkflowIds, skippedWorkflowIds };
    }

    const now = Date.now();

    for (const [workflowId, { ref: wfRef, data: wf }] of workflowMap.entries()) {
        const steps: any[] = Array.isArray(wf.steps) ? wf.steps : [];
        if (steps.length === 0) {
            skippedWorkflowIds.push(workflowId);
            continue;
        }

        // Check whether at least one step can actually run for this contact
        const hasStaffStep = steps.some(s => s.channelType === 'staff_sms' || s.channelType === 'staff_email');
        const hasEmailStep = steps.some(s => s.channelType === 'email');
        const hasSmsStep = steps.some(s => !s.channelType || s.channelType === 'sms' || s.channelType === 'mms');

        const canExecuteAnyStep =
            (hasSmsStep && Boolean(e164)) ||
            (hasEmailStep && Boolean(rawEmail)) ||
            hasStaffStep;

        if (!canExecuteAnyStep) {
            log.warn(
                `[FormWorkflow] Skipping workflow "${wf.name || workflowId}" — form submission has neither phone nor email required by workflow steps`,
                'forms',
                { workflowId, formId: contact.formId || null },
                churchId,
            );
            skippedWorkflowIds.push(workflowId);
            continue;
        }

        const allowReentry = wf.allowReentry === true;

        const keyPart = personId
            ? personId
            : e164
                ? e164.replace(/\+/g, '')
                : email
                    ? `email_${email.replace(/[^a-z0-9]/g, '_').slice(0, 64)}`
                    : (contact.submissionId || `sub_${now}`);

        const baseId = `${workflowId}_${keyPart}`;

        // Deduplication check when re-entry is disabled
        if (!allowReentry) {
            let existingDoc: any = null;
            const directSnap = await db.collection('smsWorkflowEnrollments').doc(baseId).get().catch(() => null);
            if (directSnap?.exists) {
                existingDoc = directSnap;
            }
            if (!existingDoc && personId) {
                const byPerson = await db.collection('smsWorkflowEnrollments')
                    .where('workflowId', '==', workflowId)
                    .where('personId', '==', personId)
                    .limit(1)
                    .get()
                    .catch(() => null);
                if (byPerson && !byPerson.empty) existingDoc = byPerson.docs[0];
            }
            if (!existingDoc && e164) {
                const byPhone = await db.collection('smsWorkflowEnrollments')
                    .where('workflowId', '==', workflowId)
                    .where('phoneNumber', '==', e164)
                    .limit(1)
                    .get()
                    .catch(() => null);
                if (byPhone && !byPhone.empty) existingDoc = byPhone.docs[0];
            }
            if (!existingDoc && email) {
                const byEmailNorm = await db.collection('smsWorkflowEnrollments')
                    .where('workflowId', '==', workflowId)
                    .where('personEmailNormalized', '==', email)
                    .limit(1)
                    .get()
                    .catch(() => null);
                if (byEmailNorm && !byEmailNorm.empty) {
                    existingDoc = byEmailNorm.docs[0];
                } else {
                    const byEmail = await db.collection('smsWorkflowEnrollments')
                        .where('workflowId', '==', workflowId)
                        .where('personEmail', '==', rawEmail)
                        .limit(1)
                        .get()
                        .catch(() => null);
                    if (byEmail && !byEmail.empty) existingDoc = byEmail.docs[0];
                }
            }

            if (existingDoc) {
                const prev = existingDoc.data() || {};
                const updates: Record<string, any> = {};
                if (personId && !prev.personId) updates.personId = personId;
                if (fullName && !prev.personName) updates.personName = fullName;
                if (e164 && !prev.phoneNumber) updates.phoneNumber = e164;
                if (rawEmail && !prev.personEmail) updates.personEmail = rawEmail;
                if (email && !prev.personEmailNormalized) updates.personEmailNormalized = email;
                if (Object.keys(updates).length > 0) {
                    await existingDoc.ref.update(updates).catch(() => {});
                }
                skippedWorkflowIds.push(workflowId);
                log.info(
                    `[FormWorkflow] Contact already enrolled in "${wf.name || workflowId}" (re-entry disabled) — skipped`,
                    'forms',
                    { workflowId, formId: contact.formId || null },
                    churchId,
                );
                continue;
            }
        }

        const enrollId = allowReentry
            ? `${baseId}_${now}_${Math.random().toString(36).slice(2, 6)}`
            : baseId;

        const nextSendAt = computeInitialStepSendAt(steps[0], now);

        const enrollment = {
            id: enrollId,
            churchId,
            workflowId,
            phoneNumber: e164,
            personName: fullName || null,
            personId,
            currentStep: 0,
            nextSendAt,
            completed: false,
            enrolledAt: now,
            lastStepSentAt: null,
            personEmail: rawEmail || null,
            personEmailNormalized: email || null,
            personCity: (contact.city || '').trim() || null,
            personState: (contact.state || '').trim() || null,
            personBirthdate: contact.birthday || null,
            personAnniversary: contact.anniversary || null,
            enrollSource: contact.formId ? 'form_submission' : 'site_inquiry',
            enrollSourceId: contact.formId || null,
            enrollSourceName: (contact.formName || '').trim() || null,
            submissionId: contact.submissionId || null,
            formSummary: (contact.formSummary || '').trim() || null,
        };

        await db.collection('smsWorkflowEnrollments').doc(enrollId).set(enrollment);
        await wfRef.update({
            enrolledCount: FieldValue.increment(1),
            updatedAt: now,
        }).catch(() => {});

        enrolledWorkflowIds.push(workflowId);
        log.info(
            `[FormWorkflow] Enrolled ${fullName || e164 || rawEmail || 'contact'} into workflow "${wf.name || workflowId}" via ${contact.formName || contact.formId || 'website form'}`,
            'forms',
            { workflowId, enrollId, formId: contact.formId || null },
            churchId,
        );
    }

    return { enrolledWorkflowIds, skippedWorkflowIds };
}
