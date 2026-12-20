/**
 * AUTONUITY Academy: what only the platform owner can do, through tools/academy_admin.mjs (never over the web).
 * Verify or suspend institutions, revoke or correct credentials, report aggregate impact, apply the retention rules
 * and prepare the export a person carries to the HQ. No web endpoint calls these functions.
 */
import BANK from "./bank.json";
import { scoreAttempt } from "./scoring.js";
import { accountErasureStatements, PRICING } from "./payments.js";
import { commerceExport } from "./payments_owner.js";
import { addDays, all, cleanName, cleanText, eraseEnrollmentStatements, first, groups, iso, nameKeySource, newId,
  randomChars, run, sha256Hex, stmt, zonedDate } from "./util.js";

const CONFIG = BANK.academy;

async function audit(db, now, action, target, detail = null, institutionId = null) {
  await run(db, `INSERT INTO academy_audit (at, actor_type, actor_id, institution_id, action, target, detail)
    VALUES (?, 'owner', NULL, ?, ?, ?, ?)`, iso(now), institutionId, action, target, detail ? JSON.stringify(detail) : null);
}

export async function institutions(db) {
  return all(db, `SELECT i.reference, i.name, i.kind, i.region, i.applicant_role, i.status, i.created_at, i.verified_at,
    (SELECT COUNT(*) FROM academy_staff s WHERE s.institution_id = i.id AND s.revoked_at IS NULL) AS staff,
    (SELECT COUNT(*) FROM academy_groups g WHERE g.institution_id = i.id) AS groups
    FROM academy_institutions i ORDER BY i.created_at`);
}

async function institutionByRef(db, reference) {
  const i = await first(db, "SELECT * FROM academy_institutions WHERE reference = ?", String(reference || "").toUpperCase());
  if (!i) throw new Error(`No institution has the reference ${reference}.`);
  return i;
}

/** An invitation code for a staff member: shown once, stored only as a hash. */
export async function createInvite(db, institutionId, role, label, now) {
  const code = `INV${randomChars(12)}`;
  await run(db, `INSERT INTO academy_invites (code_hash, institution_id, role, label, created_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, 'owner', ?, ?)`, await sha256Hex(code), institutionId, role, cleanText(label, 80) || "Administrator",
  iso(now), iso(addDays(now, CONFIG.limits.invite_days)));
  return `INV-${groups(code.slice(3))}`;
}

/**
 * Marks an institution verified, after the owner has checked it is real (for example its public website and a call to
 * its published phone number; docs/19). Returns a one-time invitation for its first administrator.
 */
export async function approveInstitution(db, reference, now, label = "Administrator") {
  const i = await institutionByRef(db, reference);
  if (i.status === "closed") throw new Error("This institution is closed.");
  await run(db, "UPDATE academy_institutions SET status = 'verified', verified_at = COALESCE(verified_at, ?) WHERE id = ?", iso(now), i.id);
  const invite = await createInvite(db, i.id, "admin", label, now);
  await audit(db, now, "institution.verify", i.id, { reference: i.reference }, i.id);
  return { reference: i.reference, name: i.name, invite, expires_in_days: CONFIG.limits.invite_days };
}

/** A further invitation for a verified institution, for example when the first one expired unused. */
export async function inviteFor(db, reference, role, label, now) {
  const i = await institutionByRef(db, reference);
  if (i.status !== "verified") throw new Error(`This institution is ${i.status}; verify it first.`);
  const r = role === "facilitator" ? "facilitator" : "admin";
  const invite = await createInvite(db, i.id, r, label || (r === "admin" ? "Administrator" : "Facilitator"), now);
  await audit(db, now, "invite.create", i.id, { role: r }, i.id);
  return { reference: i.reference, name: i.name, role: r, invite, expires_in_days: CONFIG.limits.invite_days };
}

export async function privacyRequests(db, limit = 100) {
  return all(db, "SELECT created_at, kind, status, done_at FROM academy_privacy_requests ORDER BY created_at DESC LIMIT ?", limit);
}

export async function setInstitutionStatus(db, reference, status, now) {
  if (!["suspended", "closed", "verified"].includes(status)) throw new Error("Status must be verified, suspended or closed.");
  const i = await institutionByRef(db, reference);
  const batch = [stmt(db, "UPDATE academy_institutions SET status = ? WHERE id = ?", status, i.id)];
  if (status !== "verified") {
    batch.push(stmt(db, `DELETE FROM academy_sessions WHERE (kind = 'staff' AND principal_id IN (SELECT id FROM academy_staff WHERE institution_id = ?))
      OR (kind = 'seat' AND principal_id IN (SELECT id FROM academy_seats WHERE institution_id = ?))`, i.id, i.id));
  }
  await db.batch(batch);
  await audit(db, now, `institution.${status}`, i.id, null, i.id);
  return { reference: i.reference, status };
}

export async function revokeCredential(db, id, reason, now) {
  const c = await first(db, "SELECT * FROM academy_credentials WHERE id = ?", id);
  if (!c) throw new Error(`No credential has the ID ${id}.`);
  if (c.status !== "valid") throw new Error(`This credential is already ${c.status}.`);
  const why = cleanText(reason, 300);
  if (why.length < 4) throw new Error("Give the reason for revoking it; it is shown on the verification page.");
  await run(db, "UPDATE academy_credentials SET status = 'revoked', status_reason = ?, status_at = ? WHERE id = ?", why, iso(now), id);
  const e = await first(db, "SELECT institution_id FROM academy_enrollments WHERE id = ?", c.enrollment_id);
  await audit(db, now, "credential.revoke", id, { reason: why }, e && e.institution_id);
  return { id, status: "revoked" };
}

/** Corrects the name on a credential: a new credential replaces it, and the old one says it was superseded. */
export async function correctCredential(db, id, name, reason, now, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const c = await first(db, "SELECT * FROM academy_credentials WHERE id = ?", id);
  if (!c) throw new Error(`No credential has the ID ${id}.`);
  if (c.status !== "valid") throw new Error(`Only a valid credential can be corrected; this one is ${c.status}.`);
  if (c.name_mode !== "stored") throw new Error("This credential\u2019s name was never stored: it is personalized on the learner\u2019s device.");
  const holder = cleanName(name);
  if (!holder || holder.length > 120) throw new Error("Give the corrected full name (up to 120 characters).");
  const newIdValue = `NSA-${groups(randomChars(12))}`;
  const why = cleanText(reason, 300) || "Name corrected at the holder\u2019s request";
  const evidence = JSON.parse(c.evidence);
  evidence.corrects = c.id;
  await db.batch([
    stmt(db, "UPDATE academy_credentials SET status = 'superseded', status_reason = ?, status_at = ?, superseded_by = ? WHERE id = ?",
      why, iso(now), newIdValue, c.id),
    stmt(db, `INSERT INTO academy_credentials (id, enrollment_id, programme, programme_title, audience, credential_type, route,
      version, issued_at, issued_on, completed_on, name_mode, holder_name, name_key, show_name, age_group, verified_by, evidence,
      environment, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'stored', ?, ?, ?, ?, ?, ?, ?, 'valid')`,
    newIdValue, c.enrollment_id, c.programme, c.programme_title, c.audience, c.credential_type, c.route, c.version,
    iso(now), zonedDate(now, timeZone), c.completed_on, holder, await sha256Hex(nameKeySource(holder)), c.show_name, c.age_group, c.verified_by,
    JSON.stringify(evidence), c.environment),
    stmt(db, "UPDATE academy_certificate_requests SET credential_id = ? WHERE credential_id = ?", newIdValue, c.id),
  ]);
  await audit(db, now, "credential.correct", c.id, { replaced_by: newIdValue });
  return { old: c.id, id: newIdValue };
}

/**
 * Aggregate impact: counts only, never a target or a projection, and never a person. Registrations, completions and
 * assessed competencies are reported separately, as the V6 specification asks.
 */
export async function impactReport(db, now) {
  const one = async (sql, ...a) => (await first(db, sql, ...a)) || {};
  const environment = (await one("SELECT environment FROM academy_credentials ORDER BY issued_at DESC LIMIT 1")).environment || "preview";
  return {
    generated_at: iso(now),
    environment,
    note: environment === "preview"
      ? "Private preview: every record here is fictional test data, created on this computer."
      : "Counts from the live Academy. Registrations, completions and assessed competencies are separate measures.",
    enrollments: await all(db, `SELECT programme, mode, COUNT(*) AS n FROM academy_enrollments GROUP BY programme, mode ORDER BY programme, mode`),
    lessons_completed: (await one("SELECT COUNT(*) AS n FROM academy_progress WHERE status = 'done'")).n || 0,
    assessments: await all(db, `SELECT e.programme, a.kind, COUNT(*) AS taken, SUM(CASE WHEN a.passed = 1 THEN 1 ELSE 0 END) AS passed
      FROM academy_attempts a JOIN academy_enrollments e ON e.id = a.enrollment_id WHERE a.submitted_at IS NOT NULL
      GROUP BY e.programme, a.kind ORDER BY e.programme, a.kind`),
    credentials: await all(db, `SELECT programme, credential_type AS type, status, COUNT(*) AS n FROM academy_credentials
      GROUP BY programme, credential_type, status ORDER BY programme`),
    institutions: await all(db, "SELECT kind, status, COUNT(*) AS n FROM academy_institutions GROUP BY kind, status"),
    certificate_requests: (await one(`SELECT COUNT(*) AS n, SUM(CASE WHEN marketing_consent = 1 AND marketing_withdrawn_at IS NULL
      AND deleted_at IS NULL THEN 1 ELSE 0 END) AS updates FROM academy_certificate_requests`)),
    privacy_requests: await all(db, "SELECT kind, status, COUNT(*) AS n FROM academy_privacy_requests GROUP BY kind, status"),
  };
}

export async function auditTrail(db, { institution = null, limit = 100 } = {}) {
  if (institution) {
    const i = await institutionByRef(db, institution);
    return all(db, "SELECT * FROM academy_audit WHERE institution_id = ? ORDER BY id DESC LIMIT ?", i.id, limit);
  }
  return all(db, "SELECT * FROM academy_audit ORDER BY id DESC LIMIT ?", limit);
}

/** The retention rules in content/academy/academy.json, applied. Returns what was removed or erased. */
export async function purge(db, now) {
  const r = CONFIG.limits.retention_days;
  const before = (days) => iso(addDays(now, -days));
  const out = {};
  out.sessions = (await run(db, "DELETE FROM academy_sessions WHERE expires_at < ?", before(r.session_grace || 1))).meta.changes;
  out.invites = (await run(db, "DELETE FROM academy_invites WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)", iso(now), before(30))).meta.changes;
  out.emails = (await run(db, `UPDATE academy_certificate_requests SET email = NULL, email_key = NULL
    WHERE email IS NOT NULL AND created_at < ? AND NOT (marketing_consent = 1 AND marketing_withdrawn_at IS NULL AND deleted_at IS NULL)`,
  before(r.certificate_email))).meta.changes;
  out.consent_records = (await run(db, `UPDATE academy_certificate_requests SET learner_name = NULL, email = NULL, email_key = NULL,
    deleted_at = COALESCE(deleted_at, ?) WHERE created_at < ? AND (learner_name IS NOT NULL OR email IS NOT NULL)
    AND NOT (marketing_consent = 1 AND marketing_withdrawn_at IS NULL)`, iso(now), before(r.consent_record))).meta.changes;
  const idle = await all(db, "SELECT id FROM academy_accounts WHERE last_seen_at < ?", before(r.inactive_account));
  for (const { id } of idle) {
    const enr = await all(db, "SELECT id FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ?", id);
    await db.batch([...eraseEnrollmentStatements(db, enr.map((e) => e.id), iso(now)),
      ...accountErasureStatements(db, id, iso(now)),
      stmt(db, "DELETE FROM academy_sessions WHERE kind = 'account' AND principal_id = ?", id),
      stmt(db, "DELETE FROM academy_accounts WHERE id = ?", id)]);
  }
  out.inactive_keys = idle.length;
  const ended = await all(db, `SELECT s.id FROM academy_seats s JOIN academy_groups g ON g.id = s.group_id WHERE g.ends_at < ?`,
    before(r.seat_after_group_end));
  for (const { id } of ended) {
    const enr = await all(db, "SELECT id FROM academy_enrollments WHERE owner_type = 'seat' AND owner_id = ?", id);
    await db.batch([...eraseEnrollmentStatements(db, enr.map((e) => e.id), iso(now)),
      stmt(db, "DELETE FROM academy_sessions WHERE kind = 'seat' AND principal_id = ?", id),
      stmt(db, "DELETE FROM academy_seats WHERE id = ?", id)]);
  }
  out.ended_seats = ended.length;
  out.audit = (await run(db, "DELETE FROM academy_audit WHERE at < ?", before(r.audit))).meta.changes;
  await audit(db, now, "retention.purge", null, out);
  return out;
}

/**
 * The package a person carries from the website to the HQ ("securely managed and synchronized with the Ethical
 * Agentic AI HQ", founder directive of Dec 8, 2026). The website never connects to the HQ: the separation rule keeps
 * their systems apart, so this file is the bridge. It holds aggregate counts, the credential register without names,
 * the consent wordings, and the addresses of people who chose to receive updates (only while that choice stands).
 * update_subscribers is the complete list on the day of the export: the HQ replaces its list with it and never adds
 * to it. That is the only way a request made on the website to stop updates, or to be deleted, reaches the HQ.
 */
export async function hqExport(db, now, mode = PRICING.commerce) {
  return {
    format: "autonuity-academy-export/1",
    exported_at: iso(now),
    source: "autonuity.ai website: AUTONUITY Academy",
    handling: "Confidential. Contains email addresses of people who asked for updates, and (under commerce) the contact details of institutions and sponsors who asked about places; no payer's name or email address and no learner key. Carry it to the HQ by hand, store it only there, and delete this copy afterwards. update_subscribers is the complete list on the day of this export: replace the HQ's list with it, never add to it, so that anyone who stopped updates or asked to be deleted since the last export comes off the list. If updates count as commercial electronic messages under Canada's anti-spam law (S.C. 2010, c. 23, s. 11(3)), a request to stop them must take effect within 10 business days: while updates are being sent, carry a new export across well within that time.",
    report: await impactReport(db, now),
    credentials: await all(db, `SELECT c.id, c.programme, c.credential_type AS type, c.route, c.version, c.issued_at, c.completed_on,
      c.status, c.status_reason, c.superseded_by, c.environment, CASE WHEN e.institution_id IS NULL THEN 0 ELSE 1 END AS through_institution
      FROM academy_credentials c LEFT JOIN academy_enrollments e ON e.id = c.enrollment_id ORDER BY c.issued_at`),
    update_subscribers: await all(db, `SELECT r.email, r.created_at AS consented_at, r.marketing_wording AS wording_hash, r.age_group,
      r.email_role FROM academy_certificate_requests r WHERE r.marketing_consent = 1 AND r.marketing_withdrawn_at IS NULL
      AND r.deleted_at IS NULL AND r.email IS NOT NULL ORDER BY r.created_at`),
    withdrawn_updates: await all(db, `SELECT marketing_withdrawn_at AS withdrawn_at FROM academy_certificate_requests
      WHERE marketing_withdrawn_at IS NOT NULL ORDER BY marketing_withdrawn_at`),
    consent_wordings: await all(db, "SELECT hash, wording, first_used FROM academy_consent_wordings ORDER BY first_used"),
    privacy_requests: await all(db, "SELECT created_at, kind, status FROM academy_privacy_requests ORDER BY created_at"),
    institutions: await all(db, "SELECT reference, name, kind, region, status, created_at, verified_at FROM academy_institutions ORDER BY created_at"),
    // Enrolment fees, payments, places and sponsorship, with the pricing configuration they were charged under
    // (version and fingerprint), so the HQ and the website stay aligned (docs/20).
    commerce: await commerceExport(db, mode),
  };
}

/** Fictional institutions, staff, groups and seats for exploring the portal locally. Prints its keys once. */
export async function seedDemo(db, now) {
  const made = [];
  const plans = [
    { name: "Riverside Demonstration School (fictional)", kind: "school", groups: [["Kindergarten Room 2", "kids"], ["Grade 5, Room 14", "junior"], ["Grade 10 Civics", "youth"]] },
    { name: "Harbourline Demonstration College (fictional)", kind: "college", groups: [["First-year seminar", "foundations"]] },
    { name: "Lakeview Demonstration Employer (fictional)", kind: "employer", groups: [["Operations team", "professional"]] },
    { name: "Maple Court Demonstration Residence (fictional)", kind: "care-home", groups: [["Tuesday digital safety circle", "senior"]] },
  ];
  for (const plan of plans) {
    if (await first(db, "SELECT 1 AS y FROM academy_institutions WHERE name = ?", plan.name)) continue;
    const id = newId("ins");
    const reference = `INS-${randomChars(6)}`;
    await run(db, `INSERT INTO academy_institutions (id, reference, name, kind, region, applicant_role, status, created_at, verified_at)
      VALUES (?, ?, ?, ?, 'Demonstration only', 'Demonstration administrator', 'verified', ?, ?)`, id, reference, plan.name, plan.kind, iso(now), iso(now));
    const keys = {};
    for (const [role, label] of [["admin", "Demonstration administrator"], ["facilitator", "Demonstration facilitator"]]) {
      const key = `NSS${randomChars(24)}`;
      const sid = newId("stf");
      await run(db, "INSERT INTO academy_staff (id, institution_id, role, label, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        sid, id, role, label, await sha256Hex(key), iso(now));
      keys[role] = { id: sid, key: `NSS-${groups(key.slice(3))}` };
    }
    // Demonstration places (granted, fictional), so the demo seats work whether or not fees are on.
    const poolId = newId("pool");
    await run(db, `INSERT INTO academy_place_pools (id, reference, source, institution_id, places, note, created_at)
      VALUES (?, ?, 'grant', ?, 30, 'Demonstration places for a fictional institution', ?)`, poolId, `PLC-${groups(randomChars(8))}`, id, iso(now));
    const groupOut = [];
    for (const [gname, programme] of plan.groups) {
      const prog = BANK.programmes[programme];
      if (!prog) continue;
      const gid = newId("grp");
      await run(db, `INSERT INTO academy_groups (id, institution_id, name, programme, created_by, created_at, ends_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, gid, id, gname, programme, keys.admin.id, iso(now), iso(addDays(now, 180)));
      await run(db, "INSERT INTO academy_group_staff (group_id, staff_id) VALUES (?, ?)", gid, keys.facilitator.id);
      const seats = [];
      for (let i = 1; i <= 3; i += 1) {
        const code = randomChars(12);
        const seatId = newId("seat");
        const enrId = newId("enr");
        await db.batch([
          stmt(db, `INSERT INTO academy_seats (id, institution_id, group_id, label, code_hash, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`, seatId, id, gid, `Seat ${i}`, await sha256Hex(code), iso(now), iso(addDays(now, 180))),
          stmt(db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
            requirements, label, created_at, updated_at) VALUES (?, 'seat', ?, ?, ?, ?, ?, 'institution', ?, ?, ?, ?)`,
          enrId, seatId, id, gid, programme, prog.version, JSON.stringify(prog.requirements), `Seat ${i}`, iso(now), iso(now)),
          stmt(db, `INSERT INTO academy_enrollment_access (enrollment_id, pathway, source, pool_id, created_at)
            VALUES (?, 'institution', 'pool', ?, ?)`, enrId, poolId, iso(now)),
        ]);
        seats.push(groups(code));
      }
      groupOut.push({ name: gname, programme, seats });
    }
    await audit(db, now, "demo.seed", id, { name: plan.name }, id);
    made.push({ name: plan.name, reference, admin_key: keys.admin.key, facilitator_key: keys.facilitator.key, groups: groupOut });
  }
  return made;
}

// ------------------------------------------------------------------------------------------------ attempts to review
/**
 * Rescoring past attempts after a correction to the answer key or the scorer (review of Dec 14, 2026: three harmful
 * endings were labelled "ok"). Each submitted final assessment and final task is scored again with today's key; any
 * attempt whose pass, percentage or critical result would differ is listed, and with `record` written to
 * academy_attempt_reviews. Nothing stored is changed: the attempt keeps its result and an issued certificate stays as
 * it is until a person decides (resolveAttemptReview, and revoke or correct for a certificate). Until then, a held
 * attempt doesn't count toward a new certificate (scoring.js, eligibility), and the learner can retake it for free.
 */
export async function reviewAttempts(db, now, { record = false } = {}) {
  const rows = await all(db, `SELECT a.*, e.programme, e.institution_id FROM academy_attempts a JOIN academy_enrollments e ON e.id = a.enrollment_id
    WHERE a.submitted_at IS NOT NULL AND a.kind IN ('final', 'task') ORDER BY a.submitted_at`);
  const found = [];
  for (const a of rows) {
    const prog = BANK.programmes[a.programme];
    if (!prog) continue;
    const all = a.kind === "task" ? (prog.task && prog.task.stages) || [] : (prog.forms || {})[a.form] || [];
    // Rescore only the items this attempt had: by the keys its result recorded, or, for results stored before keys
    // were recorded, by position (items are only ever added at the end), checking each item's type still matches.
    let stored = [];
    try {
      stored = JSON.parse(a.result || "[]");
    } catch {
      stored = [];
    }
    const keyOf = (item, i) => item.id || `stage-${i + 1}`;
    let items;
    if (Array.isArray(stored) && stored.length && stored.every((r) => r && r.key)) {
      const byKey = new Map(all.map((item, i) => [keyOf(item, i), item]));
      items = stored.map((r) => byKey.get(r.key)).filter(Boolean);
      if (items.length !== stored.length) {
        found.push({ attempt: a.id, programme: a.programme, kind: a.kind, reason: "can't be rescored: an item it had is no longer in the bank" });
        continue;
      }
    } else if (Array.isArray(stored) && stored.length) {
      items = all.slice(0, stored.length);
      if (items.length !== stored.length || items.some((item, i) => stored[i] && stored[i].type && stored[i].type !== item.type)) {
        found.push({ attempt: a.id, programme: a.programme, kind: a.kind, reason: "can't be rescored: the items changed since it was taken" });
        continue;
      }
    } else {
      items = all;
    }
    let answers;
    try {
      answers = JSON.parse(a.answers || "{}");
    } catch {
      answers = {};
    }
    let now2;
    try {
      now2 = scoreAttempt(items, answers, a.kind === "task" ? CONFIG.thresholds.task_pass_percent : CONFIG.thresholds.pass_percent);
    } catch (e) {
      found.push({ attempt: a.id, programme: a.programme, kind: a.kind, reason: `can't be rescored: ${e.message}` });
      continue;
    }
    const was = { passed: a.passed === 1, percent: a.percent, critical_ok: a.critical_ok === 1 };
    const reasons = [];
    if (was.passed !== now2.passed) reasons.push(now2.passed ? "would now pass" : "would now not pass");
    if (was.critical_ok !== now2.critical_ok) reasons.push(now2.critical_ok ? "critical result now safe" : "a critical decision now counts as unsafe");
    if (Math.abs((was.percent || 0) - now2.percent) > 0.05) reasons.push(`${was.percent}% would now be ${now2.percent}%`);
    if (!reasons.length) continue;
    const cred = await first(db, "SELECT id FROM academy_credentials WHERE enrollment_id = ? AND status = 'valid' ORDER BY issued_at LIMIT 1", a.enrollment_id);
    const row = { attempt: a.id, enrollment: a.enrollment_id, programme: a.programme, kind: a.kind, reason: reasons.join("; "),
      stored_passed: was.passed, rescored_passed: now2.passed, stored_percent: was.percent, rescored_percent: now2.percent,
      credential: cred ? cred.id : null };
    found.push(row);
    if (record) {
      const r = await run(db, `INSERT OR IGNORE INTO academy_attempt_reviews (attempt_id, enrollment_id, reason, stored_passed, rescored_passed,
        stored_percent, rescored_percent, credential_id, flagged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, a.id, a.enrollment_id, row.reason,
      was.passed ? 1 : 0, now2.passed ? 1 : 0, was.percent, now2.percent, row.credential, iso(now));
      if (r.meta && r.meta.changes === 1) await audit(db, now, "attempt.review_flag", a.id, { reason: row.reason }, a.institution_id);
    }
  }
  return found;
}

export async function attemptReviews(db, { open = true } = {}) {
  return all(db, `SELECT attempt_id, enrollment_id, reason, stored_passed, rescored_passed, stored_percent, rescored_percent,
    credential_id, flagged_at, resolved_at, resolution FROM academy_attempt_reviews ${open ? "WHERE resolved_at IS NULL" : ""} ORDER BY flagged_at`);
}

/** A person's decision: "kept" (the stored result stands and counts) or "not-counted" (the learner retakes, free). */
export async function resolveAttemptReview(db, now, attemptId, resolution) {
  if (!["kept", "not-counted"].includes(resolution)) throw new Error("The decision is kept or not-counted.");
  const r = await first(db, "SELECT * FROM academy_attempt_reviews WHERE attempt_id = ?", attemptId);
  if (!r) throw new Error(`No review is open for ${attemptId}.`);
  if (r.resolved_at) throw new Error(`This review was already decided: ${r.resolution}.`);
  await run(db, "UPDATE academy_attempt_reviews SET resolved_at = ?, resolution = ? WHERE attempt_id = ? AND resolved_at IS NULL", iso(now), resolution, attemptId);
  await audit(db, now, "attempt.review_resolve", attemptId, { resolution });
  return { attempt: attemptId, resolution, credential: r.credential_id,
    note: r.credential_id ? "A certificate was issued on this enrolment: it is unchanged. Revoke or correct it separately if that is your decision." : null };
}
