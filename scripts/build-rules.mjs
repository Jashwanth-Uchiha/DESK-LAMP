// Generates database.rules.json. RTDB rules have no functions, so the same checks
// (is moderator, is restricted, rate limit, audit-log link) would otherwise be pasted
// by hand dozens of times. Edit this file, then run: npm run rules:build
import { writeFileSync } from 'node:fs';

const OUT = process.argv[2] || 'database.rules.json';

const ROLE = "root.child('roles').child(auth.uid).val()";
const IS_MOD = `(${ROLE} === 'moderator' || ${ROLE} === 'admin')`;
const IS_ADMIN = `${ROLE} === 'admin'`;
const IS_COUNSELOR = `${ROLE} === 'counselor'`;
const SESSION_OWNER = "root.child('counselling').child('owners').child($sid).val() === auth.uid";

/** A suspension/mute counts while it exists and has no `until`, or `until` is in the future. */
const active = (kind) => {
  const r = `root.child('moderation').child('${kind}').child(auth.uid)`;
  return `(${r}.exists() && (!${r}.child('until').exists() || ${r}.child('until').val() > now))`;
};
const NOT_SUSPENDED = `!${active('suspended')}`;
const NOT_MUTED = `!${active('muted')}`;

/** newData moved up `n` levels, i.e. the root *after* this write when n is the node's depth. */
const up = (n) => `newData${'.parent()'.repeat(n)}`;

/** The same atomic update must stamp rateLimit/{uid} with `now` (its own rule enforces the gap). */
const rateOk = (depth) => `${up(depth)}.child('rateLimit').child(auth.uid).val() === now`;

/** The same atomic update must create an audit-log entry by this user, now, for this action and target. */
const logOk = (depth, actions, target) => {
  const log = `${up(depth)}.child('auditLog').child(newData.val())`;
  return `newData.isString() && ${log}.child('by').val() === auth.uid && ${log}.child('at').val() === now`
    + ` && ${log}.child('action').val().matches(/^(${actions})$/) && ${log}.child('target').val() === ${target}`;
};

const RATE_LIMIT_MS = 5000;

/** Chat message or discussion post. `depth` = parent() hops from the item to the root. */
function feedItem({ depth, max, target, extraCreate = '' }) {
  return {
    '.write': `auth != null && auth.token.email_verified === true${extraCreate} && (`
      + `(!data.exists() && newData.child('uid').val() === auth.uid && root.child('publicProfiles').child(auth.uid).exists()`
      + ` && ${NOT_SUSPENDED} && ${NOT_MUTED} && ${rateOk(depth)})`
      + ` || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
    '.validate': "newData.hasChildren(['uid', 'name', 'text', 'createdAt'])",
    uid: { '.validate': '(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.val() === auth.uid)' },
    name: { '.validate': "(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.isString() && newData.val() === root.child('publicProfiles').child(auth.uid).child('displayName').val())" },
    text: { '.validate': `(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.isString() && newData.val().length >= 1 && newData.val().length <= ${max})` },
    createdAt: { '.validate': '(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.val() === now)' },
    votes: {
      $voter: {
        '.write': `auth != null && auth.token.email_verified === true && $voter === auth.uid && data.parent().parent().exists() && root.child('publicProfiles').child(auth.uid).exists() && ${NOT_SUSPENDED}`,
        '.validate': 'newData.val() === true && $voter === auth.uid',
      },
    },
    hidden: {
      '.write': `auth != null && auth.token.email_verified === true && data.parent().exists() && ${IS_MOD}`,
      '.validate': `newData.hasChildren(['by', 'at', 'logId']) && ${IS_MOD}`,
      by: { '.validate': 'newData.val() === auth.uid' },
      at: { '.validate': 'newData.val() === now' },
      logId: { '.validate': logOk(depth + 2, 'hide', target) },
      $other: { '.validate': false },
    },
    $other: { '.validate': false },
  };
}

function restriction(kind) {
  const target = "root.child('roles').child($uid).val()";
  return {
    '.read': `auth != null && ${IS_MOD}`,
    $uid: {
      '.read': 'auth != null && auth.uid === $uid',
      '.write': `auth != null && auth.uid !== $uid && (${IS_ADMIN} || (${ROLE} === 'moderator' && ${target} !== 'moderator' && ${target} !== 'admin'))`,
      '.validate': "newData.hasChildren(['reason', 'by', 'at', 'logId'])",
      reason: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 500' },
      by: { '.validate': 'newData.val() === auth.uid' },
      at: { '.validate': 'newData.val() === now' },
      until: { '.validate': 'newData.isNumber() && newData.val() > now' },
      logId: { '.validate': logOk(4, kind === 'suspended' ? 'suspend' : 'mute', "'user/' + $uid") },
      $other: { '.validate': false },
    },
  };
}

const VERIFIED = 'auth != null && auth.token.email_verified === true';
const CAN_POST = `root.child('publicProfiles').child(auth.uid).exists() && ${NOT_SUSPENDED} && ${NOT_MUTED}`;
/** uid/name/createdAt on a user-authored record: set once, as yourself, with server time. */
const authorFields = {
  uid: { '.validate': "(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.val() === auth.uid)" },
  name: { '.validate': "(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.val() === root.child('publicProfiles').child(auth.uid).child('displayName').val())" },
  createdAt: { '.validate': '(data.exists() && newData.val() === data.val()) || (!data.exists() && newData.val() === now)' },
};

const FEED_READ = "auth != null && auth.token.email_verified === true && query.orderByChild === 'createdAt' && query.limitToLast <= 200";
const keep = (expr) => `(data.exists() && newData.val() === data.val()) || (!data.exists() && ${expr})`;
/** The reported item at kind/targetId, followed by `tail` (e.g. ".exists()"). */
const reportTarget = (id, tail) => `((newData.parent().child('kind').val() === 'post' && root.child('posts').child(${id})${tail})`
  + ` || (newData.parent().child('kind').val() === 'chat' && root.child('rooms').child('general').child('messages').child(${id})${tail}))`;

/** Like reportTarget, but reads the root AFTER this write, so it also sees an item created in the same update. */
const flagTarget = (id, tail) => `((newData.parent().child('kind').val() === 'post' && ${up(3)}.child('posts').child(${id})${tail})`
  + ` || (newData.parent().child('kind').val() === 'chat' && ${up(3)}.child('rooms').child('general').child('messages').child(${id})${tail}))`;

const rules = {
  '.read': false,
  '.write': false,

  // Private identity record (owner + admins only)
  users: {
    '.read': `auth != null && ${IS_ADMIN}`,
    $uid: {
      '.read': 'auth != null && auth.uid === $uid',
      '.write': 'auth != null && auth.uid === $uid && newData.exists()',
      '.validate': "newData.hasChildren(['displayName', 'rollNumber', 'createdAt'])",
      displayName: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 40 && !newData.val().matches(/.*[<>].*/)' },
      rollNumber: { '.validate': "newData.isString() && newData.val().matches(/^[A-Z0-9-]{3,20}$/) && (!data.exists() || data.val() === newData.val()) && newData.parent().parent().parent().child('rollIndex').child(newData.val()).val() === $uid" },
      createdAt: { '.validate': 'newData.isNumber() && ((data.exists() && newData.val() === data.val()) || (!data.exists() && newData.val() === now))' },
      $other: { '.validate': false },
    },
  },

  // Public profile: display name only. Readable one at a time, not listable
  publicProfiles: {
    $uid: {
      '.read': 'auth != null',
      '.write': 'auth != null && auth.uid === $uid && newData.exists()',
      '.validate': "newData.hasChildren(['displayName'])",
      displayName: { '.validate': "newData.isString() && newData.val() === newData.parent().parent().parent().child('users').child($uid).child('displayName').val()" },
      $other: { '.validate': false },
    },
  },

  // Roll number -> uid. One account per roll number
  rollIndex: {
    $roll: {
      '.read': `auth != null && ${IS_ADMIN}`,
      '.write': `auth != null && ((!data.exists() && newData.val() === auth.uid && newData.parent().parent().child('users').child(auth.uid).child('rollNumber').val() === $roll) || ${IS_ADMIN})`,
      '.validate': 'newData.isString()',
    },
  },

  // Roles: admin-managed. Missing entry = student
  roles: {
    '.read': `auth != null && ${IS_ADMIN}`,
    $uid: {
      '.read': 'auth != null && auth.uid === $uid',
      '.write': `auth != null && auth.uid !== $uid && ${IS_ADMIN}`,
      '.validate': 'newData.isString() && newData.val().matches(/^(student|senior|counselor|moderator|admin)$/)',
    },
  },

  // Account restrictions. Optional `until` makes them expire on their own.
  moderation: { suspended: restriction('suspended'), muted: restriction('muted') },

  // Last time this user created a message, post or report. Writes must be RATE_LIMIT_MS apart.
  rateLimit: {
    $uid: {
      '.read': 'auth != null && auth.uid === $uid',
      '.write': 'auth != null && auth.uid === $uid && newData.exists()',
      '.validate': `newData.isNumber() && newData.val() === now && (!data.exists() || data.val() <= now - ${RATE_LIMIT_MS})`,
    },
  },

  // Chat: one record per message; only the 'general' room for now
  rooms: {
    $roomId: {
      messages: {
        '.read': `${FEED_READ} && $roomId === 'general'`,
        '.indexOn': ['createdAt'],
        $mid: feedItem({ depth: 4, max: 1000, target: "'rooms/' + $roomId + '/messages/' + $mid", extraCreate: " && $roomId === 'general'" }),
      },
    },
  },

  // Discussion posts: same model as chat, longer text
  posts: {
    '.read': FEED_READ,
    '.indexOn': ['createdAt'],
    $pid: feedItem({ depth: 2, max: 4000, target: "'posts/' + $pid" }),
  },

  // Reports from users; moderators read and resolve them
  reports: {
    '.read': `auth != null && ${IS_MOD}`,
    '.indexOn': ['createdAt'],
    $rid: {
      '.write': `auth != null && auth.token.email_verified === true && !data.exists() && newData.child('by').val() === auth.uid && root.child('publicProfiles').child(auth.uid).exists() && ${NOT_SUSPENDED} && ${rateOk(2)}`,
      '.validate': "newData.hasChildren(['by', 'kind', 'targetId', 'targetUid', 'text', 'reason', 'createdAt'])",
      by: { '.validate': keep('newData.val() === auth.uid') },
      kind: { '.validate': keep('newData.isString() && newData.val().matches(/^(chat|post)$/)') },
      targetId: { '.validate': keep(`newData.isString() && newData.val().matches(/^[-_A-Za-z0-9]{1,40}$/) && ${reportTarget('newData.val()', '.exists()')}`) },
      targetUid: { '.validate': keep(`newData.isString() && ${reportTarget("newData.parent().child('targetId').val()", ".child('uid').val() === newData.val()")}`) },
      // Copy of the reported text, so moderators see it (single items aren't readable) and keep it as evidence.
      text: { '.validate': keep(`newData.isString() && ${reportTarget("newData.parent().child('targetId').val()", ".child('text').val() === newData.val()")}`) },
      reason: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 500') },
      createdAt: { '.validate': keep('newData.val() === now') },
      resolution: {
        '.write': `auth != null && data.parent().exists() && !data.exists() && ${IS_MOD}`,
        '.validate': "newData.hasChildren(['by', 'at', 'outcome', 'logId'])",
        by: { '.validate': 'newData.val() === auth.uid' },
        at: { '.validate': 'newData.val() === now' },
        outcome: { '.validate': 'newData.isString() && newData.val().matches(/^(dismissed|actioned)$/)' },
        logId: { '.validate': logOk(4, 'resolveReport', "'reports/' + $rid") },
        $other: { '.validate': false },
      },
      $other: { '.validate': false },
    },
  },

  // Spam and duplicate flags (M7) for moderators to review. Nothing is hidden automatically.
  // fid = kind + '_' + targetId, so the same item is flagged at most once.
  autoFlags: {
    '.read': `auth != null && ${IS_MOD}`,
    '.indexOn': ['createdAt'],
    $fid: {
      // The author's own client flags its new item in the same (rate-limited) write that creates it;
      // a moderator's client flags existing items from a scan or an imported model file.
      '.write': `${VERIFIED} && !data.exists() && newData.exists() && newData.child('by').val() === auth.uid && (`
        + `(newData.child('source').val() === 'author' && newData.child('targetUid').val() === auth.uid && ${CAN_POST} && ${rateOk(2)})`
        + ` || (newData.child('source').val().matches(/^(scan|model)$/) && ${IS_MOD}))`,
      '.validate': "newData.hasChildren(['kind', 'targetId', 'targetUid', 'text', 'score', 'reasons', 'source', 'by', 'createdAt']) && $fid === newData.child('kind').val() + '_' + newData.child('targetId').val()",
      kind: { '.validate': keep('newData.isString() && newData.val().matches(/^(chat|post)$/)') },
      targetId: { '.validate': keep(`newData.isString() && newData.val().matches(/^[-_A-Za-z0-9]{1,40}$/) && ${flagTarget('newData.val()', '.exists()')}`) },
      targetUid: { '.validate': keep(`newData.isString() && ${flagTarget("newData.parent().child('targetId').val()", ".child('uid').val() === newData.val()")}`) },
      text: { '.validate': keep(`newData.isString() && ${flagTarget("newData.parent().child('targetId').val()", ".child('text').val() === newData.val()")}`) },
      score: { '.validate': keep('newData.isNumber() && newData.val() >= 0 && newData.val() <= 100') },
      reasons: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 200') },
      matchId: { '.validate': keep('newData.isString() && newData.val().matches(/^[-_A-Za-z0-9]{1,40}$/)') },
      source: { '.validate': keep("newData.isString() && newData.val().matches(/^(author|scan|model)$/)") },
      by: { '.validate': keep('newData.val() === auth.uid') },
      createdAt: { '.validate': keep('newData.val() === now') },
      resolution: {
        '.write': `${VERIFIED} && data.parent().exists() && !data.exists() && ${IS_MOD}`,
        '.validate': "newData.hasChildren(['by', 'at', 'outcome', 'logId'])",
        by: { '.validate': 'newData.val() === auth.uid' },
        at: { '.validate': 'newData.val() === now' },
        outcome: { '.validate': 'newData.isString() && newData.val().matches(/^(dismissed|actioned)$/)' },
        logId: { '.validate': logOk(4, 'reviewFlag', "'autoFlags/' + $fid") },
        $other: { '.validate': false },
      },
      $other: { '.validate': false },
    },
  },

  // Append-only log of moderator and admin actions
  auditLog: {
    '.read': `auth != null && ${IS_MOD}`,
    '.indexOn': ['at'],
    $lid: {
      '.write': `auth != null && !data.exists() && newData.exists() && ${IS_MOD}`,
      '.validate': "newData.hasChildren(['by', 'at', 'action', 'target'])",
      by: { '.validate': 'newData.val() === auth.uid' },
      at: { '.validate': 'newData.val() === now' },
      action: { '.validate': 'newData.isString() && newData.val().matches(/^(hide|unhide|delete|suspend|unsuspend|mute|unmute|role|resolveReport|approve|reject|reviewFlag)$/)' },
      target: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 200' },
      note: { '.validate': 'newData.isString() && newData.val().length <= 500' },
      $other: { '.validate': false },
    },
  },

  // Senior experience portal (M4). Seniors submit; moderators approve before anyone else sees it.
  experiences: {
    // RTDB can't filter children in rules, so every read must be one of these queries.
    '.read': `auth != null && auth.token.email_verified === true && (query.limitToLast <= 200 || query.limitToFirst <= 200) && (`
      + "(query.orderByChild === 'status' && query.equalTo === 'approved')"
      + ` || (query.orderByChild === 'status' && ${IS_MOD})`
      + " || (query.orderByChild === 'uid' && query.equalTo === auth.uid))",
    '.indexOn': ['status', 'uid'],
    $eid: {
      '.write': `auth != null && auth.token.email_verified === true && (`
        + `(!data.exists() && (${ROLE} === 'senior' || ${IS_ADMIN}) && root.child('publicProfiles').child(auth.uid).exists() && ${NOT_SUSPENDED} && ${NOT_MUTED} && ${rateOk(2)})`
        + ` || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
      '.validate': "newData.hasChildren(['uid', 'name', 'title', 'body', 'category', 'gradYear', 'status', 'createdAt'])",
      uid: { '.validate': keep('newData.val() === auth.uid') },
      name: { '.validate': keep("newData.val() === root.child('publicProfiles').child(auth.uid).child('displayName').val()") },
      title: { '.validate': keep('newData.isString() && newData.val().length >= 3 && newData.val().length <= 120') },
      body: { '.validate': keep('newData.isString() && newData.val().length >= 20 && newData.val().length <= 8000') },
      category: { '.validate': keep('newData.isString() && newData.val().matches(/^(placement|internship|higher-studies|campus-life|exams|other)$/)') },
      gradYear: { '.validate': keep('newData.isNumber() && newData.val() >= 1990 && newData.val() <= 2100 && newData.val() % 1 === 0') },
      tags: {
        $tag: { '.validate': "$tag.matches(/^[a-z0-9-]{1,30}$/) && newData.val() === true" },
      },
      createdAt: { '.validate': keep('newData.val() === now') },
      status: {
        // Created as 'pending'; only a moderator moves it, together with a review record.
        '.write': `auth != null && data.exists() && ${IS_MOD}`,
        '.validate': "newData.isString() && ((!data.exists() && newData.val() === 'pending') || (data.exists() && newData.val().matches(/^(approved|rejected)$/) && newData.parent().child('review').child('by').val() === auth.uid && newData.parent().child('review').child('outcome').val() === newData.val()))",
      },
      review: {
        '.write': `auth != null && data.parent().exists() && ${IS_MOD}`,
        '.validate': "newData.hasChildren(['by', 'at', 'outcome', 'logId'])",
        by: { '.validate': 'newData.val() === auth.uid' },
        at: { '.validate': 'newData.val() === now' },
        outcome: { '.validate': 'newData.isString() && newData.val().matches(/^(approved|rejected)$/)' },
        note: { '.validate': 'newData.isString() && newData.val().length <= 500' },
        logId: { '.validate': logOk(4, 'approve|reject', "'experiences/' + $eid") },
        $other: { '.validate': false },
      },
      $other: { '.validate': false },
    },
  },

  // Follow-up questions on approved experiences; only the experience's author answers.
  experienceQuestions: {
    $eid: {
      '.read': `auth != null && auth.token.email_verified === true && (root.child('experiences').child($eid).child('status').val() === 'approved' || root.child('experiences').child($eid).child('uid').val() === auth.uid || ${IS_MOD})`,
      $qid: {
        '.write': `auth != null && auth.token.email_verified === true && (`
          + `(!data.exists() && root.child('experiences').child($eid).child('status').val() === 'approved' && root.child('publicProfiles').child(auth.uid).exists() && ${NOT_SUSPENDED} && ${NOT_MUTED} && ${rateOk(3)})`
          + ` || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
        '.validate': "newData.hasChildren(['uid', 'name', 'text', 'createdAt'])",
        uid: { '.validate': keep('newData.val() === auth.uid') },
        name: { '.validate': keep("newData.val() === root.child('publicProfiles').child(auth.uid).child('displayName').val()") },
        text: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 1000') },
        createdAt: { '.validate': keep('newData.val() === now') },
        answer: {
          '.write': `auth != null && data.parent().exists() && root.child('experiences').child($eid).child('uid').val() === auth.uid && ${NOT_SUSPENDED}`,
          '.validate': "newData.hasChildren(['text', 'at'])",
          text: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 2000' },
          at: { '.validate': 'newData.val() === now' },
          $other: { '.validate': false },
        },
        $other: { '.validate': false },
      },
    },
  },

  // ---------- Academic community (M5) ----------
  // Spaces are a branch + year ("cse-2") or "general". Anyone verified can read and take part.
  spaces: {
    $space: {
      '.validate': "$space.matches(/^([a-z]{2,10}-[1-5]|general)$/)",
      doubts: {
        '.read': `${VERIFIED} && query.orderByChild === 'createdAt' && query.limitToLast <= 200`,
        '.indexOn': ['createdAt'],
        $did: {
          '.write': `${VERIFIED} && ((!data.exists() && ${CAN_POST} && ${rateOk(4)}) || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
          '.validate': "newData.hasChildren(['uid', 'name', 'title', 'body', 'createdAt'])",
          ...authorFields,
          title: { '.validate': keep('newData.isString() && newData.val().length >= 5 && newData.val().length <= 150') },
          body: { '.validate': keep('newData.isString() && newData.val().length <= 4000') },
          subject: { '.validate': keep('newData.isString() && newData.val().length <= 60') },
          // The asker marks one answer as the accepted solution (or clears it).
          accepted: {
            '.write': `${VERIFIED} && data.parent().child('uid').val() === auth.uid`,
            '.validate': "newData.isString() && root.child('doubtAnswers').child($space).child($did).child(newData.val()).exists()",
          },
          $other: { '.validate': false },
        },
      },
      resources: {
        '.read': `${VERIFIED} && query.orderByChild === 'createdAt' && query.limitToLast <= 200`,
        '.indexOn': ['createdAt'],
        $rid: {
          '.write': `${VERIFIED} && ((!data.exists() && ${CAN_POST} && ${rateOk(4)}) || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
          '.validate': "newData.hasChildren(['uid', 'name', 'title', 'url', 'kind', 'createdAt'])",
          ...authorFields,
          title: { '.validate': keep('newData.isString() && newData.val().length >= 3 && newData.val().length <= 150') },
          url: { '.validate': keep('newData.isString() && newData.val().length <= 500 && newData.val().matches(/^https:[/][/][^ <>"]+$/)') },
          kind: { '.validate': keep('newData.isString() && newData.val().matches(/^(notes|paper|video|book|link)$/)') },
          subject: { '.validate': keep('newData.isString() && newData.val().length <= 60') },
          $other: { '.validate': false },
        },
      },
    },
  },
  doubtAnswers: {
    $space: {
      $did: {
        '.read': VERIFIED,
        $aid: {
          '.write': `${VERIFIED} && root.child('spaces').child($space).child('doubts').child($did).exists() && ((!data.exists() && ${CAN_POST} && ${rateOk(4)}) || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
          '.validate': "newData.hasChildren(['uid', 'name', 'text', 'createdAt'])",
          ...authorFields,
          text: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 4000') },
          votes: {
            $voter: {
              '.write': `${VERIFIED} && $voter === auth.uid && data.parent().parent().exists() && ${NOT_SUSPENDED}`,
              '.validate': 'newData.val() === true',
            },
          },
          $other: { '.validate': false },
        },
      },
    },
  },

  // Events (seniors, moderators, admins) and announcements (moderators, admins). Everyone verified reads.
  events: {
    '.read': `${VERIFIED} && query.orderByChild === 'startsAt' && (query.limitToLast <= 200 || query.limitToFirst <= 200)`,
    '.indexOn': ['startsAt'],
    $eid: {
      '.write': `${VERIFIED} && ((!data.exists() && ${CAN_POST} && (${IS_MOD} || (${ROLE} === 'senior' && newData.child('kind').val() === 'event'))) || (data.exists() && !newData.exists() && (data.child('uid').val() === auth.uid || ${IS_MOD})))`,
      '.validate': "newData.hasChildren(['uid', 'name', 'kind', 'title', 'startsAt', 'audience', 'createdAt'])",
      ...authorFields,
      kind: { '.validate': keep("newData.isString() && newData.val().matches(/^(event|announcement)$/)") },
      title: { '.validate': keep('newData.isString() && newData.val().length >= 3 && newData.val().length <= 150') },
      details: { '.validate': keep('newData.isString() && newData.val().length <= 2000') },
      location: { '.validate': keep('newData.isString() && newData.val().length <= 120') },
      startsAt: { '.validate': keep('newData.isNumber()') },
      audience: { '.validate': keep("newData.isString() && newData.val().matches(/^(all|[a-z]{2,10}-[1-5]|general)$/)") },
      $other: { '.validate': false },
    },
  },

  // Mentorship: seniors list themselves; students send a request; the mentor accepts or declines.
  mentors: {
    '.read': VERIFIED,
    $uid: {
      '.write': `${VERIFIED} && auth.uid === $uid && (!newData.exists() || ${ROLE} === 'senior' || ${IS_ADMIN})`,
      '.validate': "newData.hasChildren(['name', 'subjects', 'available', 'updatedAt'])",
      name: { '.validate': "newData.val() === root.child('publicProfiles').child($uid).child('displayName').val()" },
      subjects: { '.validate': 'newData.isString() && newData.val().length >= 2 && newData.val().length <= 200' },
      space: { '.validate': "newData.isString() && newData.val().matches(/^([a-z]{2,10}-[1-5]|general)$/)" },
      available: { '.validate': 'newData.isBoolean()' },
      updatedAt: { '.validate': 'newData.val() === now' },
      $other: { '.validate': false },
    },
  },
  mentorRequests: {
    $mentor: {
      '.read': 'auth != null && auth.uid === $mentor',
      $rid: {
        '.read': "auth != null && data.child('uid').val() === auth.uid",
        '.write': `${VERIFIED} && !data.exists() && $mentor !== auth.uid && root.child('mentors').child($mentor).child('available').val() === true && ${CAN_POST} && ${rateOk(3)}`,
        '.validate': "newData.hasChildren(['uid', 'name', 'message', 'createdAt'])",
        ...authorFields,
        message: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 500') },
        response: {
          '.write': 'auth != null && auth.uid === $mentor && data.parent().exists() && !data.exists()',
          '.validate': "newData.hasChildren(['outcome', 'at'])",
          outcome: { '.validate': "newData.isString() && newData.val().matches(/^(accepted|declined)$/)" },
          note: { '.validate': 'newData.isString() && newData.val().length <= 500' },
          at: { '.validate': 'newData.val() === now' },
          $other: { '.validate': false },
        },
        $other: { '.validate': false },
      },
    },
  },

  // In-app notifications. The owner reads, marks read and deletes. Others may add one only
  // alongside a rate-limited action of their own (same write), so they can't be used to spam.
  notifications: {
    $uid: {
      '.read': 'auth != null && auth.uid === $uid',
      '.indexOn': ['createdAt'],
      $nid: {
        '.write': `auth != null && ((auth.uid === $uid && (data.exists() || !newData.exists())) || (!data.exists() && ${VERIFIED} && auth.uid !== $uid && ${rateOk(3)}))`,
        '.validate': "newData.hasChildren(['kind', 'text', 'link', 'createdAt'])",
        kind: { '.validate': keep("newData.isString() && newData.val().matches(/^(answer|accepted|question|qanswer|mentor|mentorReply)$/)") },
        text: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 200') },
        link: { '.validate': keep('newData.isString() && newData.val().matches(/^[a-z]+(:[-_A-Za-z0-9:]{1,120})?$/)') },
        createdAt: { '.validate': keep('newData.val() === now') },
        read: { '.validate': 'newData.val() === true' },
        $other: { '.validate': false },
      },
    },
  },

  // Opt-in weekly progress shared with other students (M6). Only the owner writes; deleting it stops sharing.
  sharedProgress: {
    '.read': VERIFIED,
    $uid: {
      '.write': 'auth != null && auth.uid === $uid',
      '.validate': "newData.hasChildren(['name', 'week', 'focus', 'goalsDone', 'goalsTotal', 'streak', 'updatedAt'])",
      name: { '.validate': "newData.val() === root.child('publicProfiles').child($uid).child('displayName').val()" },
      week: { '.validate': "newData.isString() && newData.val().matches(/^[0-9]{4}-W[0-9]{2}$/)" },
      focus: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 700 && newData.val() % 1 === 0' },
      goalsDone: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 1000 && newData.val() % 1 === 0' },
      goalsTotal: { '.validate': "newData.isNumber() && newData.val() >= newData.parent().child('goalsDone').val() && newData.val() <= 1000 && newData.val() % 1 === 0" },
      streak: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 366 && newData.val() % 1 === 0' },
      updatedAt: { '.validate': 'newData.val() === now' },
      $other: { '.validate': false },
    },
  },

  // Anonymous counselling (M3). Counselors see an alias, never the student's uid:
  // the sid -> uid link lives in counselling/owners, readable only by that student.
  // Admins and moderators get no access here at all.
  counselling: {
    owners: {
      $sid: {
        '.read': 'auth != null && data.val() === auth.uid',
        '.write': 'auth != null && !data.exists() && newData.val() === auth.uid',
      },
    },
    availability: {
      '.read': 'auth != null && auth.token.email_verified === true',
      $uid: {
        '.write': `auth != null && auth.uid === $uid && ${IS_COUNSELOR}`,
        '.validate': "newData.hasChildren(['displayName', 'available', 'updatedAt'])",
        displayName: { '.validate': "newData.val() === root.child('publicProfiles').child($uid).child('displayName').val()" },
        available: { '.validate': 'newData.isBoolean()' },
        note: { '.validate': 'newData.isString() && newData.val().length <= 200' },
        updatedAt: { '.validate': 'newData.val() === now' },
        $other: { '.validate': false },
      },
    },
    sessions: {
      '.read': `auth != null && auth.token.email_verified === true && ${IS_COUNSELOR} && query.orderByChild === 'createdAt' && query.limitToLast <= 200`,
      '.indexOn': ['createdAt'],
      $sid: {
        '.read': `auth != null && (${SESSION_OWNER} || data.child('counselorUid').val() === auth.uid)`,
        // Create: only the student who owns the sid (owners/$sid written in the same update).
        '.write': `auth != null && auth.token.email_verified === true && !data.exists() && newData.parent().parent().child('owners').child($sid).val() === auth.uid && ${rateOk(3)}`,
        '.validate': "newData.hasChildren(['alias', 'topic', 'status', 'createdAt'])",
        alias: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 40') },
        topic: { '.validate': keep('newData.isString() && newData.val().length >= 1 && newData.val().length <= 500') },
        preferredTime: { '.validate': keep('newData.isString() && newData.val().length <= 100') },
        createdAt: { '.validate': keep('newData.val() === now') },
        status: {
          // open -> active (a counselor claims it) -> closed (either side ends it). Closed is final.
          '.write': `auth != null && data.parent().exists() && data.val() !== 'closed' && (${SESSION_OWNER} || data.parent().child('counselorUid').val() === auth.uid || (${IS_COUNSELOR} && !data.parent().child('counselorUid').exists()))`,
          '.validate': `newData.isString() && ((!data.exists() && newData.val() === 'open') || (data.val() === 'open' && newData.val() === 'active' && newData.parent().child('counselorUid').val() === auth.uid) || (data.exists() && newData.val() === 'closed' && (${SESSION_OWNER} || data.parent().child('counselorUid').val() === auth.uid)))`,
        },
        counselorUid: {
          '.write': `auth != null && auth.token.email_verified === true && ${IS_COUNSELOR} && !data.exists() && data.parent().exists()`,
          '.validate': "newData.val() === auth.uid && newData.parent().child('status').val() === 'active'",
        },
        counselorName: {
          '.write': `auth != null && ${IS_COUNSELOR} && !data.exists() && data.parent().exists()`,
          '.validate': "newData.parent().child('counselorUid').val() === auth.uid && newData.val() === root.child('publicProfiles').child(auth.uid).child('displayName').val()",
        },
        // The counselor (or the student) flags that urgent help is needed; the student sees the help page.
        urgent: {
          '.write': `auth != null && data.parent().exists() && (${SESSION_OWNER} || data.parent().child('counselorUid').val() === auth.uid)`,
          '.validate': "newData.hasChildren(['by', 'at'])",
          by: { '.validate': "newData.isString() && newData.val().matches(/^(student|counselor)$/)" },
          at: { '.validate': 'newData.val() === now' },
          $other: { '.validate': false },
        },
        // Optional, student-only: reveal their display name to the counselor.
        sharedName: {
          '.write': `auth != null && data.parent().exists() && ${SESSION_OWNER}`,
          '.validate': "newData.val() === root.child('publicProfiles').child(auth.uid).child('displayName').val()",
        },
        $other: { '.validate': false },
      },
    },
    messages: {
      $sid: {
        '.read': `auth != null && (${SESSION_OWNER} || root.child('counselling').child('sessions').child($sid).child('counselorUid').val() === auth.uid)`,
        $mid: {
          '.write': `auth != null && !data.exists() && root.child('counselling').child('sessions').child($sid).exists() && root.child('counselling').child('sessions').child($sid).child('status').val() !== 'closed' && ((${SESSION_OWNER} && newData.child('from').val() === 'student') || (root.child('counselling').child('sessions').child($sid).child('counselorUid').val() === auth.uid && newData.child('from').val() === 'counselor'))`,
          '.validate': "newData.hasChildren(['from', 'text', 'createdAt'])",
          from: { '.validate': "newData.isString() && newData.val().matches(/^(student|counselor)$/)" },
          text: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 2000' },
          createdAt: { '.validate': 'newData.val() === now' },
          $other: { '.validate': false },
        },
      },
    },
  },

  // Private productivity data: owner only
  userData: {
    $uid: {
      '.read': 'auth != null && auth.uid === $uid',
      '.write': 'auth != null && auth.uid === $uid',
      todos: {
        $tid: {
          '.validate': "newData.hasChildren(['text', 'done', 'createdAt'])",
          text: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 500' },
          done: { '.validate': 'newData.isBoolean()' },
          createdAt: { '.validate': 'newData.isNumber() && newData.val() <= now' },
          $other: { '.validate': false },
        },
      },
      // Weekly goals (M6): goals/{YYYY-Www}/{gid}
      goals: {
        $week: {
          '.validate': "$week.matches(/^[0-9]{4}-W[0-9]{2}$/)",
          $gid: {
            '.validate': "newData.hasChildren(['text', 'target', 'done', 'createdAt'])",
            text: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 200' },
            target: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= 100 && newData.val() % 1 === 0' },
            done: { '.validate': "newData.isNumber() && newData.val() >= 0 && newData.val() % 1 === 0 && newData.val() <= newData.parent().child('target').val()" },
            createdAt: { '.validate': 'newData.isNumber() && newData.val() <= now' },
            $other: { '.validate': false },
          },
        },
      },
      // Private preferences
      settings: {
        shareProgress: { '.validate': 'newData.isBoolean()' },
        $other: { '.validate': false },
      },
      // Learning progress per subject (M6)
      subjects: {
        $sid: {
          '.validate': "newData.hasChildren(['name', 'total', 'done', 'updatedAt'])",
          name: { '.validate': 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 60' },
          total: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= 500 && newData.val() % 1 === 0' },
          done: { '.validate': "newData.isNumber() && newData.val() >= 0 && newData.val() % 1 === 0 && newData.val() <= newData.parent().child('total').val()" },
          updatedAt: { '.validate': 'newData.val() === now' },
          $other: { '.validate': false },
        },
      },
      // Spaces this user follows (private), e.g. { 'cse-2': true }
      spaces: {
        $space: { '.validate': "$space.matches(/^([a-z]{2,10}-[1-5]|general)$/) && newData.val() === true" },
      },
      // Index of mentorship requests this user sent: "{mentorUid}:{requestId}" -> true
      mentorRequests: {
        $key: { '.validate': "newData.val() === true && $key.matches(/^[-_A-Za-z0-9]{1,128}:[-_A-Za-z0-9]{1,40}$/)" },
      },
      // Bookmarked experiences (private)
      bookmarks: {
        $eid: { '.validate': 'newData.val() === true' },
      },
      // Ids of this user's counselling sessions, so they can find them again (private).
      counselling: {
        $sid: { '.validate': `newData.val() === true && newData.parent().parent().parent().parent().child('counselling').child('owners').child($sid).val() === $uid` },
      },
      streak: {
        $day: { '.validate': "$day.matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/) && newData.isNumber() && newData.val() >= 0 && newData.val() <= 100 && newData.val() % 1 === 0" },
      },
      $other: { '.validate': false },
    },
  },
};

const header = `// Desk Lamp - Realtime Database security rules (Milestone 2).
// GENERATED from scripts/build-rules.mjs. Do not edit by hand: change the script, then run npm run rules:build.
// Deny by default. Roles live in /roles/{uid} and only admins can write them, so role checks are trusted.
// Text limits must match src/lib/validation.js.
`;
writeFileSync(OUT, `${header}${JSON.stringify({ rules }, null, 2)}\n`);
console.log(`Wrote ${OUT}`);
