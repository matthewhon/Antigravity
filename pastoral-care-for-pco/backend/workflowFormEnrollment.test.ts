import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInitialStepSendAt,
  enrollContactInFormWorkflows,
  extractFormSubmissionContact,
  normalizeFormPhone,
  unwrapSubmissionPayload,
} from './workflowFormEnrollment';
import { resolveMergeTags } from './mergeTags';

function createMockDb(seed: Record<string, Record<string, any>> = {}) {
  const store = new Map<string, Map<string, any>>();
  for (const [col, docs] of Object.entries(seed)) {
    const m = new Map<string, any>();
    for (const [id, data] of Object.entries(docs)) {
      m.set(id, { ...data });
    }
    store.set(col, m);
  }

  const getCol = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name)!;
  };

  const makeDocRef = (colName: string, id: string) => ({
    id,
    async get() {
      const col = getCol(colName);
      const val = col.get(id);
      return {
        id,
        exists: val !== undefined,
        ref: makeDocRef(colName, id),
        data: () => (val ? { ...val } : undefined),
      };
    },
    async set(data: any) {
      getCol(colName).set(id, { ...data });
    },
    async update(patch: Record<string, any>) {
      const col = getCol(colName);
      const prev = col.get(id) || {};
      const next = { ...prev };
      for (const [k, v] of Object.entries(patch)) {
        if (v && typeof v === 'object' && (v as any).constructor?.name === 'NumericIncrementTransform') {
          next[k] = (Number(prev[k]) || 0) + Number((v as any).operand ?? 1);
        } else if (v && typeof v === 'object' && 'operand' in v && typeof (v as any).operand === 'number') {
          next[k] = (Number(prev[k]) || 0) + Number((v as any).operand);
        } else {
          next[k] = v;
        }
      }
      col.set(id, next);
    },
  });

  const makeQuery = (colName: string, filters: Array<[string, string, any]> = [], limitN?: number) => ({
    where(field: string, op: string, value: any) {
      return makeQuery(colName, [...filters, [field, op, value]], limitN);
    },
    limit(n: number) {
      return makeQuery(colName, filters, n);
    },
    async get() {
      const col = getCol(colName);
      let entries = Array.from(col.entries()).filter(([, data]) =>
        filters.every(([f, op, val]) => (op === '==' ? data?.[f] === val : false)),
      );
      if (typeof limitN === 'number') entries = entries.slice(0, limitN);
      const docs = entries.map(([id, data]) => ({
        id,
        exists: true,
        ref: makeDocRef(colName, id),
        data: () => ({ ...data }),
      }));
      return { empty: docs.length === 0, size: docs.length, docs };
    },
  });

  return {
    store,
    collection(colName: string) {
      return {
        doc: (id: string) => makeDocRef(colName, id),
        where: (field: string, op: string, value: any) => makeQuery(colName, [[field, op, value]]),
      };
    },
  };
}

const noopLog = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

test('normalizeFormPhone handles US, international, and invalid values', () => {
  assert.equal(normalizeFormPhone('(615) 555-0100'), '+16155550100');
  assert.equal(normalizeFormPhone('1-615-555-0100'), '+16155550100');
  assert.equal(normalizeFormPhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normalizeFormPhone('12345'), '');
  assert.equal(normalizeFormPhone(''), '');
});

test('unwrapSubmissionPayload accepts flat and responses-wrapped payloads', () => {
  assert.deepEqual(unwrapSubmissionPayload({ firstName: 'Jane', email: 'jane@example.com' }), {
    firstName: 'Jane',
    email: 'jane@example.com',
  });
  assert.deepEqual(
    unwrapSubmissionPayload({ responses: { firstName: 'Jane', phone: '6155550100' }, submittedAt: '2026-01-01' }),
    { firstName: 'Jane', phone: '6155550100' },
  );
});

test('extractFormSubmissionContact maps explicit fields and falls back to label heuristics', () => {
  const formConfig = {
    name: 'Plan a Visit',
    customFields: [
      { id: 'f_name', type: 'text', label: 'Full Name', mapToPco: 'none' },
      { id: 'f_email', type: 'text', label: 'Email Address', mapToPco: 'none' },
      { id: 'f_phone', type: 'text', label: 'Mobile Phone', mapToPco: 'none' },
      { id: 'f_kids', type: 'checkboxes', label: 'Kids Ages', mapToPco: 'none' },
    ],
  };

  const extracted = extractFormSubmissionContact(formConfig, {
    f_name: 'Hannah Grace',
    f_email: 'hannah@example.com',
    f_phone: '(615) 555-0199',
    f_kids: ['Preschool', 'Elementary'],
  });

  assert.equal(extracted.firstName, 'Hannah');
  assert.equal(extracted.lastName, 'Grace');
  assert.equal(extracted.fullName, 'Hannah Grace');
  assert.equal(extracted.email, 'hannah@example.com');
  assert.equal(extracted.phone, '(615) 555-0199');
  assert.match(extracted.formSummary, /Full Name: Hannah Grace/);
  assert.match(extracted.formSummary, /Kids Ages: Preschool, Elementary/);
});

test('computeInitialStepSendAt honors immediate vs delayed Step 0', () => {
  const now = 1_700_000_000_000;
  assert.equal(computeInitialStepSendAt({ delayDays: 0, delayHours: 0 }, now), now);
  assert.equal(computeInitialStepSendAt({ delayDays: 1, delayHours: 2 }, now), now + 26 * 3_600_000);
});

test('enrollContactInFormWorkflows enrolls matching trigger + direct workflows without duplicates', async () => {
  const db = createMockDb({
    smsWorkflows: {
      wf_trigger: {
        churchId: 'c1',
        name: 'Visitor Welcome',
        trigger: 'form_submission',
        triggerFormId: 'form_visit',
        isActive: true,
        allowReentry: false,
        enrolledCount: 0,
        steps: [{ id: 's1', channelType: 'sms', message: 'Welcome {firstName}!', delayDays: 0 }],
      },
      wf_direct: {
        churchId: 'c1',
        name: 'Staff Alert Flow',
        trigger: 'manual',
        isActive: true,
        allowReentry: false,
        enrolledCount: 2,
        steps: [{ id: 's1', channelType: 'staff_email', emailSubject: 'New {formName}', emailBody: '{formSummary}', delayDays: 0 }],
      },
      wf_paused: {
        churchId: 'c1',
        name: 'Paused Flow',
        trigger: 'form_submission',
        triggerFormId: 'form_visit',
        isActive: false,
        enrolledCount: 0,
        steps: [{ id: 's1', channelType: 'sms', message: 'Hi', delayDays: 0 }],
      },
      wf_other_church: {
        churchId: 'c2',
        name: 'Other Church Flow',
        trigger: 'form_submission',
        triggerFormId: 'form_visit',
        isActive: true,
        enrolledCount: 0,
        steps: [{ id: 's1', channelType: 'sms', message: 'Hi', delayDays: 0 }],
      },
    },
  });

  // First submission: wf_trigger is matched BOTH by triggerFormId and directWorkflowIds → must dedupe
  const first = await enrollContactInFormWorkflows(db, noopLog, {
    churchId: 'c1',
    formId: 'form_visit',
    formName: 'Plan a Visit',
    submissionId: 'sub_1',
    firstName: 'David',
    lastName: 'Lee',
    email: 'David@Example.com',
    phone: '(615) 555-0123',
    formSummary: 'Name: David Lee',
    directWorkflowIds: ['wf_trigger', 'wf_direct'],
  });

  assert.deepEqual(first.enrolledWorkflowIds.sort(), ['wf_direct', 'wf_trigger']);
  assert.equal(db.store.get('smsWorkflowEnrollments')?.size, 2);

  const wfTriggerEnroll = db.store.get('smsWorkflowEnrollments')?.get('wf_trigger_16155550123');
  assert.equal(wfTriggerEnroll?.phoneNumber, '+16155550123');
  assert.equal(wfTriggerEnroll?.enrollSource, 'form_submission');
  assert.equal(wfTriggerEnroll?.enrollSourceName, 'Plan a Visit');
  assert.equal(wfTriggerEnroll?.formSummary, 'Name: David Lee');

  // Second submission from same person: allowReentry is false → skipped
  const second = await enrollContactInFormWorkflows(db, noopLog, {
    churchId: 'c1',
    formId: 'form_visit',
    formName: 'Plan a Visit',
    submissionId: 'sub_2',
    firstName: 'David',
    lastName: 'Lee',
    email: 'david@example.com',
    phone: '615-555-0123',
    directWorkflowIds: ['wf_trigger', 'wf_direct'],
  });

  assert.deepEqual(second.enrolledWorkflowIds, []);
  assert.deepEqual(second.skippedWorkflowIds.sort(), ['wf_direct', 'wf_trigger']);
  assert.equal(db.store.get('smsWorkflowEnrollments')?.size, 2);
});

test('enrollContactInFormWorkflows supports allowReentry and email-only vs SMS-only workflows', async () => {
  const db = createMockDb({
    smsWorkflows: {
      wf_sms_only: {
        churchId: 'c1',
        name: 'SMS Only',
        trigger: 'form_submission',
        triggerFormId: 'form_prayer',
        isActive: true,
        allowReentry: true,
        enrolledCount: 0,
        steps: [{ id: 's1', channelType: 'sms', message: 'Praying for you', delayDays: 0 }],
      },
      wf_email_reentry: {
        churchId: 'c1',
        name: 'Prayer Confirmation',
        trigger: 'form_submission',
        triggerFormId: 'form_prayer',
        isActive: true,
        allowReentry: true,
        enrolledCount: 0,
        steps: [{ id: 's1', channelType: 'email', emailSubject: 'We received your {formName}', emailBody: '{formSummary}', delayDays: 0 }],
      },
    },
  });

  // Email-only submission: skips wf_sms_only, enrolls wf_email_reentry
  const r1 = await enrollContactInFormWorkflows(db, noopLog, {
    churchId: 'c1',
    formId: 'form_prayer',
    formName: 'Prayer Request',
    submissionId: 'sub_a',
    fullName: 'Grace Kim',
    email: 'grace@example.com',
    phone: '',
  });
  assert.deepEqual(r1.enrolledWorkflowIds, ['wf_email_reentry']);
  assert.deepEqual(r1.skippedWorkflowIds, ['wf_sms_only']);

  // Second submission with allowReentry: true creates a second distinct enrollment
  const r2 = await enrollContactInFormWorkflows(db, noopLog, {
    churchId: 'c1',
    formId: 'form_prayer',
    formName: 'Prayer Request',
    submissionId: 'sub_b',
    fullName: 'Grace Kim',
    email: 'grace@example.com',
    phone: '',
  });
  assert.deepEqual(r2.enrolledWorkflowIds, ['wf_email_reentry']);
  assert.equal(db.store.get('smsWorkflowEnrollments')?.size, 2);
});

test('enrollContactInFormWorkflows supports Website Studio built-in inquiry forms', async () => {
  const db = createMockDb({
    smsWorkflows: {
      wf_visit: {
        churchId: 'c1',
        name: 'Website Plan a Visit',
        trigger: 'manual',
        isActive: true,
        allowReentry: false,
        enrolledCount: 0,
        steps: [{ id: 's1', channelType: 'email', emailSubject: 'See you Sunday!', emailBody: 'Hi {firstName}', delayDays: 0 }],
      },
    },
  });

  const res = await enrollContactInFormWorkflows(db, noopLog, {
    churchId: 'c1',
    formId: null,
    formName: 'Plan a Visit Form',
    submissionId: 'inq_123',
    firstName: 'Mark',
    lastName: 'Taylor',
    email: 'mark@example.com',
    directWorkflowIds: ['wf_visit'],
  });

  assert.deepEqual(res.enrolledWorkflowIds, ['wf_visit']);
  const enroll = Array.from(db.store.get('smsWorkflowEnrollments')?.values() || [])[0];
  assert.equal(enroll?.enrollSource, 'site_inquiry');
  assert.equal(enroll?.personEmail, 'mark@example.com');
});

test('resolveMergeTags substitutes {formName} and {formSummary}', () => {
  const out = resolveMergeTags(
    'Thanks {firstName} for submitting {formName}!\n{formSummary}',
    { firstName: 'Sarah' },
    undefined,
    { formName: 'Connect Card', formSummary: 'Name: Sarah\nEmail: sarah@example.com' },
  );
  assert.equal(out, 'Thanks Sarah for submitting Connect Card!\nName: Sarah\nEmail: sarah@example.com');
});
