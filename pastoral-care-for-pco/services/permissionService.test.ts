import assert from 'node:assert/strict';
import { hasModuleAccess, canReadArea, canUploadToAlbum } from './permissionService';
import { hasChurchRoleAccess } from '../backend/authMiddleware';
import type { User, UserRole } from '../types';

const makeUser = (roles: UserRole[]): User => ({
    id: 'user-1',
    churchId: 'church-1',
    name: 'Test User',
    email: 'test@church.org',
    roles,
});

// 1. Website role grants dedicated access to tools-website
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-website'), true);
assert.equal(hasModuleAccess(makeUser(['Church Admin']), 'tools-website'), true);
assert.equal(hasModuleAccess(makeUser(['System Administration']), 'tools-website'), true);

// 2. Non-Website roles cannot access tools-website
const nonWebsiteRoles: UserRole[] = [
    'Pastor',
    'Pastor AI',
    'People',
    'Services',
    'Groups',
    'Giving',
    'Finance',
    'Pastoral Care',
    'Metrics',
    'Messaging',
    'Email',
    'Polls',
    'Workflows',
    'Notes',
    'Files',
];
for (const role of nonWebsiteRoles) {
    assert.equal(
        hasModuleAccess(makeUser([role]), 'tools-website'),
        false,
        `Role "${role}" must not grant access to tools-website`
    );
}
assert.equal(hasModuleAccess(makeUser([]), 'tools-website'), false);
assert.equal(hasModuleAccess(null, 'tools-website'), false);

// 3. Website-only role does NOT leak unrelated modules
assert.equal(hasModuleAccess(makeUser(['Website']), 'people'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'giving'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'finance'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'settings'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-emails'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-sms-inbox'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-voice'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-files'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-forms'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-polls'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-workflows'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-notes'), false);
assert.equal(hasModuleAccess(makeUser(['Website']), 'dashboard'), true);
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools'), true);

// 4. Starter plan preserves Website access for Website role and admins
assert.equal(hasModuleAccess(makeUser(['Website']), 'tools-website', { isStarterPlan: true }), true);
assert.equal(hasModuleAccess(makeUser(['Church Admin']), 'tools-website', { isStarterPlan: true }), true);
assert.equal(hasModuleAccess(makeUser(['Pastor']), 'tools-website', { isStarterPlan: true }), false);

// 5. Website role does not widen dashboard area reads
assert.equal(canReadArea(makeUser(['Website']), 'giving'), false);
assert.equal(canReadArea(makeUser(['Website']), 'people'), false);
assert.equal(canReadArea(makeUser(['Website']), 'admin'), false);

// 6. Album upload respects Website role only when explicitly allowed on the album
assert.equal(canUploadToAlbum(makeUser(['Website'])), false);
assert.equal(
    canUploadToAlbum(makeUser(['Website']), {
        id: 'alb-1',
        churchId: 'church-1',
        title: 'Sunday',
        eventDate: '2026-12-27',
        weekendKey: '2026-12-27',
        tags: [],
        allowAllTeamUpload: false,
        allowedUploaderRoles: ['Website'],
        guestUploadEnabled: false,
        requireApproval: false,
        publicGalleryEnabled: false,
        allowPublicDownloads: false,
        photoCount: 0,
        pendingCount: 0,
        createdByUid: 'admin-1',
        createdAt: 1,
        updatedAt: 1,
    }),
    true
);

// 7. Backend role helper enforces Website / admin roles
assert.equal(hasChurchRoleAccess(['Website'], ['Website']), true);
assert.equal(hasChurchRoleAccess(['Church Admin'], ['Website']), true);
assert.equal(hasChurchRoleAccess(['System Administration'], ['Website']), true);
assert.equal(hasChurchRoleAccess(['People', 'Website'], ['Website']), true);
assert.equal(hasChurchRoleAccess(['Pastor'], ['Website']), false);
assert.equal(hasChurchRoleAccess(['Email', 'Messaging', 'Files'], ['Website']), false);
assert.equal(hasChurchRoleAccess([], ['Website']), false);
assert.equal(hasChurchRoleAccess(null, ['Website']), false);

console.log('✓ All permissionService & website role assertions passed!');
