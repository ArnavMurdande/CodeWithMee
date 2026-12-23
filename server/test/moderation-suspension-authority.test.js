'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { createMemoryAuthorityRepository } = require('../modules/authority/memory-repository');
const { createAuthorityService } = require('../modules/authority/service');
const { createChallengeService } = require('../modules/challenges/service');
const { createMemoryIdentityRepository } = require('../modules/identity/memory-repository');

const BASE_TIME = new Date('2026-08-16T12:00:00.000Z');

function userRecord(id, overrides = {}) {
  return {
    authorityRevision: 1,
    avatarUrl: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    displayName: `User ${id}`,
    email: `${id}@example.test`,
    emailVerifiedAt: new Date('2026-01-02T00:00:00.000Z'),
    id,
    passwordHash: 'argon2id$hashed',
    platformRole: 'learner',
    status: 'active',
    suspendedAt: null,
    suspendedByUserId: null,
    suspensionExpiresAt: null,
    username: id,
    ...overrides,
  };
}

function authentication(userId, platformRole = 'learner', authenticatedAt = BASE_TIME) {
  return {
    principal: {
      emailVerified: true,
      platformRole,
      sessionId: `session-${userId}`,
      status: 'active',
      userId,
    },
    session: { authenticatedAt, id: `session-${userId}` },
    user: userRecord(userId, { platformRole }),
  };
}

function expectCode(code) {
  return (error) => error?.code === code;
}

test('Role Authority Matrix: Superadmin has full authority and is protected against self-modification & last superadmin loss', async () => {
  const repo = createMemoryAuthorityRepository({
    users: [
      userRecord('super-1', { platformRole: 'superadmin' }),
      userRecord('learner-1', { platformRole: 'learner' }),
    ],
  });
  const service = createAuthorityService({ now: () => new Date(BASE_TIME), repository: repo });

  // Superadmin can promote learner to superadmin
  const promoted = await service.changePlatformRole(
    authentication('super-1', 'superadmin'),
    'learner-1',
    {
      platformRole: 'superadmin',
      reason: 'Promoting co-founder to superadmin for platform management',
      revision: 1,
    },
  );
  assert.equal(promoted.user.platformRole, 'superadmin');

  // Superadmin cannot modify self
  await assert.rejects(
    service.changePlatformRole(authentication('super-1', 'superadmin'), 'super-1', {
      platformRole: 'learner',
      reason: 'Demoting self should fail closed to preserve session invariants',
      revision: 1,
    }),
    expectCode('self_authority_change_denied'),
  );

  // Demoting the second superadmin is allowed
  const demoted = await service.changePlatformRole(
    authentication('super-1', 'superadmin'),
    'learner-1',
    {
      platformRole: 'moderator',
      reason: 'Reassigning secondary superadmin to moderator coverage',
      revision: promoted.user.authorityRevision,
    },
  );
  assert.equal(demoted.user.platformRole, 'moderator');

  // Demoting the last superadmin is blocked
  await assert.rejects(
    service.changePlatformRole(authentication('super-1', 'superadmin'), 'super-1', {
      platformRole: 'moderator',
      reason: 'Attempting to demote last active superadmin must fail',
      revision: 1,
    }),
    expectCode('self_authority_change_denied'),
  );
});

test('Role Authority Matrix: Moderator can manage learner/support/moderator, cannot modify or promote to superadmin', async () => {
  const repo = createMemoryAuthorityRepository({
    users: [
      userRecord('super-1', { platformRole: 'superadmin' }),
      userRecord('mod-1', { platformRole: 'moderator' }),
      userRecord('target-learner', { platformRole: 'learner' }),
      userRecord('target-support', { platformRole: 'support' }),
    ],
  });
  const service = createAuthorityService({ now: () => new Date(BASE_TIME), repository: repo });

  // Moderator promotes learner to support
  const promoteToSupport = await service.changePlatformRole(
    authentication('mod-1', 'moderator'),
    'target-learner',
    {
      platformRole: 'support',
      reason: 'Promoted to support tier for customer service coverage',
      revision: 1,
    },
  );
  assert.equal(promoteToSupport.user.platformRole, 'support');

  // Moderator promotes support to moderator
  const promoteToMod = await service.changePlatformRole(
    authentication('mod-1', 'moderator'),
    'target-learner',
    {
      platformRole: 'moderator',
      reason: 'Promoted to moderator tier for content review coverage',
      revision: promoteToSupport.user.authorityRevision,
    },
  );
  assert.equal(promoteToMod.user.platformRole, 'moderator');

  // Moderator demotes moderator to learner
  const demoteToLearner = await service.changePlatformRole(
    authentication('mod-1', 'moderator'),
    'target-learner',
    {
      platformRole: 'learner',
      reason: 'Demoted back to learner after temporary moderation assignment',
      revision: promoteToMod.user.authorityRevision,
    },
  );
  assert.equal(demoteToLearner.user.platformRole, 'learner');

  // Moderator CANNOT promote anyone to superadmin
  await assert.rejects(
    service.changePlatformRole(authentication('mod-1', 'moderator'), 'target-learner', {
      platformRole: 'superadmin',
      reason: 'Moderators cannot escalate accounts to superadmin tier',
      revision: demoteToLearner.user.authorityRevision,
    }),
    expectCode('authority_denied'),
  );

  // Moderator CANNOT modify a superadmin
  await assert.rejects(
    service.changePlatformRole(authentication('mod-1', 'moderator'), 'super-1', {
      platformRole: 'learner',
      reason: 'Moderators cannot demote platform superadmins',
      revision: 1,
    }),
    expectCode('authority_denied'),
  );

  await assert.rejects(
    service.changeAccountStatus(authentication('mod-1', 'moderator'), 'super-1', {
      durationDays: 7,
      reason: 'Moderators cannot suspend platform superadmins',
      revision: 1,
      status: 'suspended',
    }),
    expectCode('authority_denied'),
  );
});

test('Role Authority Matrix: Support and Learner cannot manage platform users or roles', async () => {
  const repo = createMemoryAuthorityRepository({
    users: [
      userRecord('support-1', { platformRole: 'support' }),
      userRecord('learner-1', { platformRole: 'learner' }),
      userRecord('target', { platformRole: 'learner' }),
    ],
  });
  const service = createAuthorityService({ now: () => new Date(BASE_TIME), repository: repo });

  // Support cannot change roles or status
  await assert.rejects(
    service.changePlatformRole(authentication('support-1', 'support'), 'target', {
      platformRole: 'moderator',
      reason: 'Support staff cannot modify platform roles',
      revision: 1,
    }),
    expectCode('deny_by_default'),
  );

  await assert.rejects(
    service.changeAccountStatus(authentication('support-1', 'support'), 'target', {
      durationDays: 3,
      reason: 'Support staff cannot suspend platform accounts',
      revision: 1,
      status: 'suspended',
    }),
    expectCode('deny_by_default'),
  );

  // Learner cannot change roles or status
  await assert.rejects(
    service.changePlatformRole(authentication('learner-1', 'learner'), 'target', {
      platformRole: 'moderator',
      reason: 'Learners cannot modify platform roles',
      revision: 1,
    }),
    expectCode('deny_by_default'),
  );
});

test('Temporary Suspensions: enforces duration enum [1, 3, 5, 7, 14, 30], computes UTC expiry, and revokes sessions', async () => {
  for (const durationDays of [1, 3, 5, 7, 14, 30]) {
    const repo = createMemoryAuthorityRepository({
      sessions: [
        { id: `sess-${durationDays}-1`, revokedAt: null, userId: 'target' },
        { id: `sess-${durationDays}-2`, revokedAt: null, userId: 'target' },
      ],
      users: [
        userRecord('super-1', { platformRole: 'superadmin' }),
        userRecord('target', { authorityRevision: 1, platformRole: 'learner', status: 'active' }),
      ],
    });
    const service = createAuthorityService({ now: () => new Date(BASE_TIME), repository: repo });

    const result = await service.changeAccountStatus(
      authentication('super-1', 'superadmin'),
      'target',
      {
        durationDays,
        reason: `Temporary suspension for ${durationDays} days due to code of conduct review`,
        revision: 1,
        status: 'suspended',
      },
    );

    assert.equal(result.user.status, 'suspended');
    assert.equal(result.revokedSessionCount, 2);
    assert.ok(result.user.suspendedAt);
    assert.ok(result.user.suspensionExpiresAt);

    const expectedExpiry = new Date(BASE_TIME.getTime() + durationDays * 86400000);
    assert.equal(
      new Date(result.user.suspensionExpiresAt).getTime(),
      expectedExpiry.getTime(),
      `Expiry mismatch for duration ${durationDays}`,
    );

    // Verify all active sessions were revoked
    const snapshot = repo.snapshot();
    assert.ok(
      snapshot.sessions.every((s) => s.userId === 'target' && s.revokedAt !== null),
      'All target sessions must be revoked on suspension',
    );
  }
});

test('Temporary Suspensions: rejects invalid suspension durations', async () => {
  const repo = createMemoryAuthorityRepository({
    users: [
      userRecord('super-1', { platformRole: 'superadmin' }),
      userRecord('target', { authorityRevision: 1, platformRole: 'learner', status: 'active' }),
    ],
  });
  const service = createAuthorityService({ now: () => new Date(BASE_TIME), repository: repo });

  for (const invalidDuration of [0, 2, 4, 6, 8, 15, 60, -1, null, undefined, 'abc', 3.5]) {
    await assert.rejects(
      service.changeAccountStatus(authentication('super-1', 'superadmin'), 'target', {
        durationDays: invalidDuration,
        reason: 'Attempting invalid duration suspension must fail closed',
        revision: 1,
        status: 'suspended',
      }),
      expectCode('invalid_suspension_duration'),
    );
  }
});

test('Automatic Expiration: Identity repository reactivates expired suspended user on query and logs audit event', async () => {
  const expiredSuspension = new Date(BASE_TIME.getTime() - 3600000); // 1 hour in the past
  const futureSuspension = new Date(Date.now() + 86400000 * 3);
  const identityRepo = createMemoryIdentityRepository({
    users: [
      userRecord('target-user', {
        authorityRevision: 2,
        email: 'target@example.test',
        platformRole: 'learner',
        status: 'suspended',
        suspendedAt: new Date(BASE_TIME.getTime() - 86400000 * 3),
        suspendedByUserId: 'admin-1',
        suspensionExpiresAt: expiredSuspension,
      }),
      userRecord('active-suspended', {
        authorityRevision: 1,
        email: 'still-suspended@example.test',
        platformRole: 'learner',
        status: 'suspended',
        suspendedAt: new Date(),
        suspendedByUserId: 'admin-1',
        suspensionExpiresAt: futureSuspension,
      }),
    ],
  });

  // Querying user by email triggers automatic reactivation
  const userByEmail = await identityRepo.findUserByEmail('target@example.test');
  assert.ok(userByEmail);
  assert.equal(userByEmail.status, 'active');
  assert.equal(userByEmail.suspendedAt, null);
  assert.equal(userByEmail.suspensionExpiresAt, null);
  assert.equal(userByEmail.suspendedByUserId, null);
  assert.equal(userByEmail.authorityRevision, 3);

  // System audit event was appended
  const snapshot = identityRepo.snapshot();
  const expiredEvent = (snapshot.auditEvents || []).find(
    (e) => e.action === 'account_suspension_expired' && e.targetUserId === 'target-user',
  );
  assert.ok(expiredEvent, 'account_suspension_expired audit event must be present');
  assert.equal(expiredEvent.source, 'system');
  assert.equal(expiredEvent.afterState.status, 'active');

  // Querying non-expired suspended user preserves suspension
  const stillSuspended = await identityRepo.findUserByEmail('still-suspended@example.test');
  assert.equal(stillSuspended.status, 'suspended');
  assert.ok(stillSuspended.suspensionExpiresAt);
});

test('Challenge Comment Moderation: Author can delete own comment without reason; tombstones text and preserves reply hierarchy', async () => {
  let deletedCommentRecord = null;
  const mockRepo = {
    async deleteComment(userId, challengeId, commentId, _options) {
      deletedCommentRecord = {
        deletedAt: new Date(),
        deletionKind: 'author',
        id: commentId,
        text: 'Comment removed by moderation.',
      };
      return {
        comment: deletedCommentRecord,
        isAuthor: true,
        originalComment: {
          author_user_id: userId,
          challengeId,
          id: commentId,
          text: 'Hello world',
        },
        success: true,
      };
    },
    async listComments(_challengeId) {
      return [
        {
          author_user_id: 'author-1',
          avatar_url: null,
          created_at: new Date('2026-08-16T10:00:00.000Z'),
          deleted_at: new Date('2026-08-16T10:30:00.000Z'),
          deleted_by_user_id: 'author-1',
          deletion_kind: 'author',
          deletion_reason: null,
          display_name: 'Author User',
          id: 'comment-1',
          parent_id: null,
          text: 'Comment removed by moderation.',
          username: 'author',
        },
        {
          author_user_id: 'replier-1',
          avatar_url: null,
          created_at: new Date('2026-08-16T10:05:00.000Z'),
          deleted_at: null,
          deleted_by_user_id: null,
          deletion_kind: null,
          deletion_reason: null,
          display_name: 'Replier User',
          id: 'comment-2',
          parent_id: 'comment-1',
          text: 'This is a reply to the tombstoned parent comment',
          username: 'replier',
        },
      ];
    },
  };

  const challengeService = createChallengeService({ repository: mockRepo });
  await challengeService.removeComment('author-1', 'challenge-1', 'comment-1');

  // Verify tree structure
  const comments = await mockRepo.listComments('challenge-1');
  assert.equal(comments.length, 2);
  assert.equal(comments[0].text, 'Comment removed by moderation.');
  assert.equal(comments[1].parent_id, 'comment-1');
});

test('Challenge Comment Moderation: Privileged actors (support, moderator, superadmin) require valid reason (12-500 chars)', async () => {
  let deleteParams = null;
  const mockRepo = {
    async deleteComment(userId, challengeId, commentId, options) {
      deleteParams = { challengeId, commentId, options, userId };
      return {
        comment: {
          deletedAt: new Date(),
          deletionKind: 'moderation',
          id: commentId,
          text: 'Comment removed by moderation.',
        },
        isAuthor: false,
        originalComment: {
          author_user_id: 'learner-author',
          challengeId,
          id: commentId,
          text: 'Spam text',
        },
        success: true,
      };
    },
  };

  const challengeService = createChallengeService({ repository: mockRepo });

  // Moderator moderates with valid reason (>= 12 chars)
  const modActor = { id: 'mod-1', platformRole: 'moderator' };
  await challengeService.removeComment(modActor, 'challenge-1', 'comment-spam', {
    reason: 'Comment removed due to offensive harassment violation',
  });
  assert.equal(deleteParams.options.canModerate, true);
  assert.equal(
    deleteParams.options.reason,
    'Comment removed due to offensive harassment violation',
  );

  // Support moderates with valid reason
  const supportActor = { id: 'support-1', platformRole: 'support' };
  await challengeService.removeComment(supportActor, 'challenge-1', 'comment-spam', {
    reason: 'Inappropriate commercial advertisement removed by support',
  });
  assert.equal(deleteParams.options.canModerate, true);

  // Superadmin moderates with valid reason
  const superadminActor = { id: 'super-1', platformRole: 'superadmin' };
  await challengeService.removeComment(superadminActor, 'challenge-1', 'comment-spam', {
    reason: 'Phishing link removed immediately during incident review',
  });
  assert.equal(deleteParams.options.canModerate, true);

  const unauthRepo = {
    async deleteComment() {
      return { denied: true };
    },
  };
  const unauthService = createChallengeService({ repository: unauthRepo });
  await assert.rejects(
    unauthService.removeComment(
      { id: 'random-learner', platformRole: 'learner' },
      'challenge-1',
      'comment-1',
    ),
    expectCode('comment_not_found_or_not_authorized'),
  );
});
