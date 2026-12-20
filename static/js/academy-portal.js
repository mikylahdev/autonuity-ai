/**
 * AUTONUITY Academy: the institutions portal, /academy/institutions/portal/ (founder directive, V6 Full Build).
 *
 * Verified institutions only: an institution applies here, a person checks that it is real, and its first
 * administrator receives a one-time invitation code. Administrators manage groups, people and reports; facilitators
 * see only the groups assigned to them. Learners in a group use codes, never accounts: no names and no email
 * addresses. Each institution sees its own records only (the server checks every request).
 *
 * Routes (after #): nothing (sign in or the dashboard) \u00B7 apply \u00B7 join \u00B7 report \u00B7 g=GROUP \u00B7 g=GROUP&s=SEAT&v=confirm \u00B7
 * g=GROUP&s=SEAT&v=certificate. Only opaque record ids are ever in the address bar.
 */
import {
  ApiError, add, announce, api, busy, button, checkbox, clear, downloadBlob, errorBox, errorSummary, field, focusFirst, h,
  hashParams, isClosed, issuedDate, linkButton, localDate, notice, percent, plain, printOnly, said, secretBox, setHash, timeZone, verificationFields,
  viewHead,
} from "./academy-common.js";
import { certificatePanel } from "./academy-certview.js";

const PORTAL = "/academy/institutions/portal/";
const KIND = {
  school: "School", "school-board": "School board", college: "College", university: "University", employer: "Employer",
  "public-body": "Public institution", library: "Library", community: "Community organization",
  "care-home": "Care home or residence", other: "Another kind of institution",
};
const CREDENTIAL = { achievement: "Certificate of Achievement", completion: "Certificate of Completion" };
const ROLE = { admin: "Administrator", facilitator: "Facilitator" };
const CONFIRM_TITLE = { "picture-prompts": "Check understanding together", rubric: "The facilitator\u2019s check", support: "Confirm the supported route" };

let rendered = false;
function show(root, view) {
  clear(root);
  root.append(view);
  if (rendered) focusFirst(view);
  rendered = true;
}

function hashOf(params) {
  const s = Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== false)
    .map(([k, v]) => (v === "" ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)).join("&");
  return s ? `#${s}` : "#";
}

function flash(message) {
  try {
    sessionStorage.setItem("nsa-portal-flash", message);
  } catch {
    // Storage unavailable: the message is skipped.
  }
}

function flashBox() {
  let m = null;
  try {
    m = sessionStorage.getItem("nsa-portal-flash");
    sessionStorage.removeItem("nsa-portal-flash");
  } catch {
    m = null;
  }
  if (!m) return "";
  announce(m);
  return notice("ok", m, "");
}

function back(label, params) {
  return { href: hashOf(params), label };
}

function table(caption, headers, rows, { cls = "" } = {}) {
  // On a narrow screen each row stacks as a card (site.css), so every cell carries its column's name. The explicit
  // roles keep it a table for screen readers, which some browsers stop doing when the cells change how they display.
  for (const tr of rows) {
    tr.setAttribute("role", "row");
    [...tr.children].forEach((cell, i) => {
      cell.setAttribute("role", cell.tagName === "TH" ? "rowheader" : "cell");
      if (headers[i]) cell.dataset.label = headers[i];
    });
  }
  return h("div", { class: "ac-table-wrap", role: "region", "aria-label": caption, tabindex: "0" },
    h("table", { class: `ac-table ac-table--cards ${cls}`, role: "table" },
      h("caption", { class: "vh", text: caption }),
      h("thead", { role: "rowgroup" }, h("tr", { role: "row" }, ...headers.map((x) => h("th", { scope: "col", role: "columnheader", text: x })))),
      h("tbody", { role: "rowgroup" }, ...rows)));
}

// Timestamps are shown as dates where the viewer is, not in UTC.
function dateOnly(iso) {
  return localDate(iso);
}

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(rows) {
  return `${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

// ------------------------------------------------------------------------------------------------ routing
let token = 0;
// True when enrolment fees apply (test or live): each learner code then uses one of the institution's places.
let FEES = false;
async function route(root) {
  const mine = ++token;
  const stale = () => mine !== token;
  const p = hashParams();
  let st;
  try {
    st = await api("GET", "/status");
  } catch (err) {
    if (!isClosed(err)) throw err;
    st = { open: false };
  }
  if (stale()) return;
  FEES = Boolean(st.open !== false && st.commerce && st.commerce !== "off");
  if (st.open === false) {
    show(root, closedView());
    return;
  }
  if ("apply" in p) {
    show(root, applyView(root));
    return;
  }
  if ("join" in p) {
    show(root, joinView(root));
    return;
  }
  const me = await api("GET", "/me");
  if (stale()) return;
  if (me.signed_in !== "staff") {
    show(root, signInView(root, me));
    return;
  }
  let view;
  try {
    if (p.g && p.s && p.v === "confirm") view = await confirmView(root, p.g, p.s);
    else if (p.g && p.s && p.v === "certificate") view = await certificateView(root, p.g, p.s);
    else if (p.g) view = await groupView(root, p.g, me);
    else if ("report" in p) view = await reportView(root, me);
    else view = await dashboardView(root, me);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    if (err.status === 401) {
      show(root, signInView(root, { signed_in: null }, "Your session ended. Please sign in again."));
      return;
    }
    if (err.status === 404 || err.status === 403) {
      view = h("div", { class: "ac-view" }, viewHead({ back: back("The portal", {}), title: "Not available" }),
        notice("info", err.status === 403 ? "Only your institution\u2019s administrators can open this." : "That record doesn\u2019t exist, or you don\u2019t have access to it.", ""));
    } else throw err;
  }
  if (stale()) return;
  show(root, view);
}

function fail(root, err) {
  const again = button("Try again", { kind: "ghost" });
  again.addEventListener("click", () => route(root).catch((e) => fail(root, e)));
  show(root, h("div", { class: "ac-view" }, viewHead({ title: "Something went wrong" }), errorBox(err), h("div", { class: "ac-row" }, again)));
}

// ------------------------------------------------------------------------------------------------ before signing in
function closedView() {
  return h("div", { class: "ac-view ac-portal" },
    viewHead({ eyebrow: "AUTONUITY Academy \u00B7 For institutions", title: "The institutions portal opens at launch" }),
    notice("info", "Private preview.", "Until AUTONUITY Academy launches, the portal isn\u2019t open. Each programme\u2019s page shows what it covers, with its facilitator guide."),
    h("div", { class: "ac-row" }, linkButton("For institutions", "/academy/institutions/", { kind: "ghost" }), linkButton("The programmes", "/academy/#programmes", { kind: "ghost" })));
}

function signInView(root, me, message = null) {
  const v = h("div", { class: "ac-view ac-portal ac-portal-signin" });
  v.append(flashBox(), viewHead({ title: "Sign in to your workspace",
    lede: FEES ? "For schools, colleges, employers, libraries, community organizations and care homes: assign a programme to a group, follow progress, confirm completion and print certificates."
      : "Free for schools, colleges, employers, libraries, community organizations and care homes: assign a programme to a group, follow progress, confirm completion and print certificates." }));
  if (message) v.append(notice("info", message, ""));
  if (me.signed_in === "account" || me.signed_in === "seat") {
    v.append(notice("info", "You\u2019re signed in as a learner on this device.", "Staff sign in with a staff key. Signing in here signs the learner out.",
      h("p", null, linkButton("Go to your learning", "/academy/learn/", { small: true, kind: "ghost" }))));
  }
  const f = field({ label: "Your staff key", name: "code", autocomplete: "off", spellcheck: "false", maxlength: 64,
    hint: "Staff keys start with NSS. You received yours when you accepted your invitation." });
  f.input.setAttribute("autocapitalize", "characters");
  f.input.classList.add("ac-mono");
  const btn = button("Sign in", { type: "submit", arrow: true });
  const out = h("div");
  const form = h("form", { class: "form-card ac-signin-form", novalidate: true, "aria-label": "Staff sign-in" }, f.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    f.error("");
    const code = f.input.value.trim();
    if (!code) {
      f.error("Enter your staff key.");
      f.input.focus();
      return;
    }
    busy(btn, true);
    try {
      const r = await api("POST", "/session", { code });
      if (r.signed_in !== "staff") {
        await api("DELETE", "/session").catch(() => null);
        f.error("That\u2019s a learner key or code, not a staff key. Learners sign in on the learning page.");
        f.input.focus();
        busy(btn, false);
        return;
      }
      flash("You\u2019re signed in.");
      setHash({}, { replace: true });
    } catch (err) {
      busy(btn, false);
      if (err.code === "bad-code" || err.code === "slow-down") {
        f.error(err.message);
        f.input.focus();
      } else out.append(errorBox(err));
    }
  });
  v.append(h("div", { class: "ac-portal-grid" }, form,
    h("div", { class: "ac-portal-side" },
      h("section", { class: "ac-option" }, h("h3", { text: "Have an invitation code?" }),
        h("p", { text: "A colleague, or AUTONUITY for a new workspace, gave you a code starting with INV. It works once." }),
        h("p", null, linkButton("Accept an invitation", hashOf({ join: "" }), { kind: "ghost", small: true }))),
      h("section", { class: "ac-option" }, h("h3", { text: "New to the portal?" }),
        h("p", { text: FEES ? "Apply for a workspace. We check that every institution is real before opening it. Learner places are then invoiced, sponsored or granted."
          : "Apply for a free workspace. We check that every institution is real before opening it." }),
        h("p", null, linkButton("Apply for a workspace", hashOf({ apply: "" }), { kind: "ghost", small: true }))))));
  v.append(h("ul", { class: "ac-list ac-portal-points" },
    h("li", { text: "Learners use codes, not accounts: no names, no email addresses." }),
    h("li", { text: "You see progress, results and certificates, never individual answers." }),
    h("li", { text: "Each institution sees its own records only." }),
    h("li", { text: FEES ? "Each learner code uses one place: invoiced at the institutional rates, sponsored or granted. Nothing is charged through the portal."
      : "Everything is free. Nothing is sold through the portal." })));
  return v;
}

function applyView(root) {
  const v = h("div", { class: "ac-view ac-portal" });
  v.append(viewHead({ back: back("The portal", {}), eyebrow: "AUTONUITY Academy \u00B7 For institutions", title: FEES ? "Apply for a workspace" : "Apply for a free workspace",
    lede: "Tell us about your institution. A person checks that it is real, then sends an invitation code for your first administrator." }));
  const name = field({ label: "The institution\u2019s name", name: "name", required: true, maxlength: 160, autocomplete: "organization" });
  const kind = field({ label: "Kind of institution", name: "kind", type: "select", required: true,
    options: [["", "Choose one"], ...Object.entries(KIND)] });
  const region = field({ label: "Province, state or country", name: "region", required: true, maxlength: 80, autocomplete: "address-level1" });
  const role = field({ label: "Your role", name: "role", required: true, maxlength: 80, autocomplete: "organization-title",
    hint: "For example Principal, Head librarian or Training lead. Please don\u2019t include anyone\u2019s personal details." });
  const btn = button("Apply", { type: "submit", arrow: true });
  const out = h("div");
  const form = h("form", { class: "form-card", novalidate: true }, name.wrap, kind.wrap, region.wrap, role.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    const fields = { name, kind, region, role };
    for (const f of Object.values(fields)) f.error("");
    const local = [];
    if (name.input.value.trim().length < 2) local.push([name, "Enter the institution\u2019s name."]);
    if (!kind.input.value) local.push([kind, "Choose the kind of institution."]);
    if (region.input.value.trim().length < 2) local.push([region, "Enter the province, state or country."]);
    if (role.input.value.trim().length < 2) local.push([role, "Enter your role, for example Principal or Training lead."]);
    if (local.length) {
      for (const [f, m] of local) f.error(m);
      errorSummary(form, local.map(([f, m]) => [f.input, m]));
      return;
    }
    errorSummary(form, []);
    busy(btn, true);
    try {
      const r = await api("POST", "/institutions/apply", { name: name.input.value.trim(), kind: kind.input.value,
        region: region.input.value.trim(), role: role.input.value.trim() });
      show(root, h("div", { class: "ac-view ac-portal" },
        viewHead({ back: back("The portal", {}), title: "Thank you. Your application is received." }),
        h("p", { class: "lede ac-lede", text: "Keep this reference:" }),
        h("p", { class: "ac-key ac-ref", text: r.reference }),
        h("ol", { class: "ac-list ac-steps-list" },
          h("li", null, "Write to ", h("a", { href: "mailto:hello@autonuity.ai", text: "hello@autonuity.ai" }),
            " from an address at your institution, and include the reference."),
          h("li", { text: "A person checks that the institution is real. There is no charge, now or later." }),
          h("li", { text: "We send an invitation code for your first administrator. It works once, for 7 days." })),
        notice("info", "Private preview.", "Until AUTONUITY Academy launches, applications are kept in the prototype only, and nobody is contacted.")));
    } catch (err) {
      busy(btn, false);
      if (err.code === "invalid" && err.errors) {
        const list = Object.entries(err.errors).filter(([k]) => fields[k]).map(([k, m]) => [fields[k], m]);
        for (const [f, m] of list) f.error(m);
        errorSummary(form, list.map(([f, m]) => [f.input, m]));
      } else out.append(errorBox(err));
    }
  });
  v.append(form);
  return v;
}

function joinView(root) {
  const v = h("div", { class: "ac-view ac-portal" });
  v.append(viewHead({ back: back("The portal", {}), eyebrow: "AUTONUITY Academy \u00B7 For institutions", title: "Accept an invitation",
    lede: "Use the invitation code you were given. It works once, for 7 days." }));
  const code = field({ label: "Invitation code", name: "code", required: true, autocomplete: "off", spellcheck: "false", maxlength: 64,
    hint: "It starts with INV." });
  code.input.setAttribute("autocapitalize", "characters");
  code.input.classList.add("ac-mono");
  const label = field({ label: "How colleagues will see you", name: "label", maxlength: 80, autocomplete: "off",
    hint: "Optional. A role is enough, for example Grade 5 teacher. Only your institution\u2019s staff see it." });
  const btn = button("Accept", { type: "submit", arrow: true });
  const out = h("div");
  const form = h("form", { class: "form-card", novalidate: true }, code.wrap, label.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    code.error("");
    if (!code.input.value.trim()) {
      code.error("Enter the invitation code.");
      code.input.focus();
      return;
    }
    busy(btn, true);
    try {
      const r = await api("POST", "/invites/redeem", { code: code.input.value.trim(), label: label.input.value.trim() });
      show(root, staffKeyView(r.key, r.role));
    } catch (err) {
      busy(btn, false);
      if (err.code === "bad-code" || err.code === "slow-down") {
        code.error(err.message);
        code.input.focus();
      } else out.append(errorBox(err));
    }
  });
  v.append(form);
  return v;
}

function staffKeyView(key, role) {
  const v = h("div", { class: "ac-view ac-keyview" });
  v.append(viewHead({ title: "Save your staff key", lede: `You\u2019re now ${role === "admin" ? "an administrator" : "a facilitator"} in your institution\u2019s workspace. This key is how you sign in. We can\u2019t show it again or recover it: if you lose it, an administrator can invite you again.` }));
  v.append(secretBox({ value: key, label: "Your staff key", file: "autonuity-academy-staff-key.txt",
    fileText: ["AUTONUITY Academy staff key", "", key, "", `Sign in at ${window.location.origin}${PORTAL}`, "",
      "Keep it private: it opens your institution's groups and learner records.", ""].join("\r\n"),
    printTitle: "AUTONUITY Academy staff key", printNote: "Keep it private: it opens your institution\u2019s groups and learner records." }));
  const ok = checkbox({ label: "I\u2019ve saved my staff key somewhere safe, such as a password manager.", name: "saved", required: true });
  const go = button("Continue to the portal", { arrow: true });
  go.addEventListener("click", () => {
    ok.error("");
    if (!ok.input.checked) {
      ok.error("Please save it first, then tick this box.");
      ok.input.focus();
      return;
    }
    setHash({}, { replace: true });
  });
  v.append(ok.wrap, h("div", { class: "ac-row" }, go));
  return v;
}

// ------------------------------------------------------------------------------------------------ the dashboard
async function signOut(btn, out) {
  busy(btn, true);
  try {
    await api("DELETE", "/session");
    flash("You\u2019re signed out on this device.");
    setHash({}, { replace: true });
  } catch (err) {
    out.append(errorBox(err));
    busy(btn, false);
  }
}

function groupCard(g) {
  return h("li", { class: `ac-group${g.archived ? " is-archived" : ""} ac-theme-${g.programme}` },
    h("div", { class: "ac-group-body" },
      h("p", { class: "ac-group-p", text: g.title || g.programme }),
      h("h4", null, h("a", { href: hashOf({ g: g.id }), text: g.name })),
      h("p", { class: "ac-meta" },
        h("span", { text: `${g.active} learner${g.active === 1 ? "" : "s"}` }),
        h("span", { text: g.archived ? "Archived" : `Ends on ${dateOnly(g.ends_at)}` }),
        g.join_open ? h("span", { text: "Join code open" }) : null,
        g.facilitators.length ? h("span", { text: `Facilitators: ${g.facilitators.map((x) => x.label).join(", ")}` }) : null)),
    h("p", { class: "ac-group-go" }, linkButton("Open", hashOf({ g: g.id }), { small: true, kind: "ghost" })));
}

async function dashboardView(root, me) {
  const d = await api("GET", "/institution");
  const admin = d.me.role === "admin";
  const v = h("div", { class: "ac-view ac-portal ac-dashboard" });
  v.append(flashBox(), viewHead({ eyebrow: `${KIND[d.institution.kind] || "Institution"} \u00B7 ${d.institution.region}`, title: d.institution.name,
    lede: `Signed in as ${d.me.label} (${ROLE[d.me.role]}).` }));
  if (d.institution.status !== "verified") {
    v.append(notice("info", `This workspace is ${d.institution.status}.`, "Write to hello@autonuity.ai with your reference if you have questions."));
  }
  const out = h("div");
  const so = button("Sign out", { kind: "ghost", small: true });
  so.addEventListener("click", () => signOut(so, out));
  v.append(h("div", { class: "ac-row ac-dash-actions" }, admin ? linkButton("Reports", hashOf({ report: "" }), { kind: "ghost", small: true, arrow: false }) : null, so), out);

  const groupsSec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-groups-h" }, h("h3", { id: "ac-groups-h", class: "ac-sub", text: admin ? "Groups" : "Your groups" }));
  const active = d.groups.filter((g) => !g.archived);
  const archived = d.groups.filter((g) => g.archived);
  if (!d.groups.length) {
    groupsSec.append(h("p", { class: "muted", text: admin ? "No groups yet. Create the first one below." : "No groups are assigned to you yet. Your institution\u2019s administrator assigns them." }));
  } else {
    groupsSec.append(h("ul", { class: "ac-groups" }, ...active.map(groupCard)));
    if (archived.length) groupsSec.append(h("details", { class: "ac-details" }, h("summary", { text: `Archived groups (${archived.length})` }), h("ul", { class: "ac-groups" }, ...archived.map(groupCard))));
  }
  v.append(groupsSec);
  // With enrolment fees, each learner code uses one of the institution's places: paid for, sponsored or granted.
  if (d.commerce && d.commerce !== "off" && d.places) v.append(placesSection(d, admin));
  if (admin) {
    v.append(createGroupSection(d));
    v.append(peopleSection(d));
  }
  return v;
}

function placesSection(d, admin) {
  const p = d.places;
  const n = (x) => x.toLocaleString("en-CA");
  const SOURCE = { order: "Paid", sponsorship: "Sponsored", grant: "Granted" };
  const title = (id) => ((d.programmes || []).find((x) => x.id === id) || {}).title || "Any programme";
  const sec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-places-h" }, h("h3", { id: "ac-places-h", class: "ac-sub", text: "Learner places" }),
    h("p", { text: p.total
      ? `${n(p.available)} of ${n(p.total)} places available. Each learner code uses one place; a code removed before any work is saved gives its place back.`
      : "Your institution has no learner places yet. Each learner code needs one: paid for, sponsored or granted." }));
  if (p.pools && p.pools.length) {
    sec.append(h("div", { class: "ac-table-wrap" }, h("table", { class: "ac-table" },
      h("thead", null, h("tr", null, ...["Places", "How", "Programme", "Used"].map((x) => h("th", { scope: "col", text: x })))),
      h("tbody", null, ...p.pools.map((x) => h("tr", null, h("th", { scope: "row", text: n(x.places) }), h("td", { text: SOURCE[x.source] || x.source }),
        h("td", { text: title(x.programme) }), h("td", { text: n(Math.min(x.used, x.places)) })))))));
  }
  if (admin) sec.append(h("p", null, linkButton("Request more places", "/academy/institutions/#request", { kind: "ghost", small: true })));
  return sec;
}

function createGroupSection(d) {
  const sec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-newgroup-h" }, h("h3", { id: "ac-newgroup-h", class: "ac-sub", text: "Create a group" }));
  const name = field({ label: "Group name", name: "name", required: true, maxlength: 80, autocomplete: "off",
    hint: "For example Grade 9, Room 12. Please don\u2019t use learners\u2019 names." });
  const prog = field({ label: "Programme", name: "programme", type: "select", required: true,
    options: [["", "Choose a programme"], ...d.programmes.map((p) => [p.id, `${p.title} (${p.audience})`])] });
  // The learners' ages (review of Dec 14, 2026): under 18 in any programme, the facilitator prints the certificates.
  const ages = field({ label: "Learners\u2019 ages", name: "age_band", type: "select", required: true,
    options: [["", "Choose the learners\u2019 ages"], ...Object.entries(d.age_bands || {})],
    hint: "Under 18, or mixed: you print each certificate, and no learner gives us an email address. 18 or older: learners claim their own." });
  const ends = field({ label: "End date", name: "ends_on", type: "date",
    hint: "Optional: a year from today if empty, two years at most. Learner codes stop working after this date, and the group\u2019s records are deleted 90 days later." });
  const facs = d.staff.filter((s) => s.role === "facilitator" && !s.revoked_at);
  const boxes = facs.map((s) => ({ id: s.id, cb: checkbox({ label: s.label, name: `fac-${s.id}` }) }));
  const facFs = facs.length ? h("fieldset", { class: "field ac-facs" }, h("legend", { text: "Facilitators" }),
    h("p", { class: "hint", text: "They see and manage this group only. Administrators see every group." }), ...boxes.map((b) => b.cb.wrap)) : null;
  const btn = button("Create the group", { type: "submit", arrow: true });
  const out = h("div");
  const form = h("form", { class: "form-card", novalidate: true }, name.wrap, prog.wrap, ages.wrap, ends.wrap, facFs, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    name.error("");
    prog.error("");
    ages.error("");
    ends.error("");
    const local = [];
    if (name.input.value.trim().length < 2) local.push([name, "Name the group, for example Grade 9, Room 12."]);
    if (!prog.input.value) local.push([prog, "Choose a programme."]);
    if (!ages.input.value) local.push([ages, "Choose the learners\u2019 ages."]);
    if (local.length) {
      for (const [f, m] of local) f.error(m);
      errorSummary(form, local.map(([f, m]) => [f.input, m]));
      return;
    }
    errorSummary(form, []);
    busy(btn, true);
    try {
      const r = await api("POST", "/institution/groups", { name: name.input.value.trim(), programme: prog.input.value,
        age_band: ages.input.value, ends_on: ends.input.value || null, facilitators: boxes.filter((b) => b.cb.input.checked).map((b) => b.id) });
      flash(`\u201C${r.group.name}\u201D is ready. Add learners next.`);
      setHash({ g: r.group.id });
    } catch (err) {
      busy(btn, false);
      if (err.code === "invalid" && err.errors && err.errors.ends_on) ends.error(err.message);
      else if (err.code === "invalid" && err.errors && err.errors.name) name.error(err.message);
      else out.append(errorBox(err));
    }
  });
  sec.append(form);
  return sec;
}

function peopleSection(d) {
  const sec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-people-h" }, h("h3", { id: "ac-people-h", class: "ac-sub", text: "People" }));
  const out = h("div");
  const rows = d.staff.map((s) => {
    const cell = h("td");
    if (!s.revoked_at) {
      const rm = button(s.id === d.me.id ? "Leave" : "Remove", { kind: "ghost", small: true });
      rm.addEventListener("click", async () => {
        clear(out);
        const sure = window.confirm(s.id === d.me.id ? "Remove your own access? You\u2019ll be signed out." : `Remove ${s.label}\u2019s access? Their staff key stops working at once.`);
        if (!sure) return;
        busy(rm, true);
        try {
          await api("DELETE", `/institution/staff/${encodeURIComponent(s.id)}`);
          flash(`${s.label} no longer has access.`);
          window.dispatchEvent(new Event("ac:route"));
        } catch (err) {
          busy(rm, false);
          out.append(errorBox(err));
        }
      });
      cell.append(rm);
    }
    return h("tr", { class: s.revoked_at ? "is-revoked" : "" }, h("th", { scope: "row", text: `${s.label}${s.id === d.me.id ? " (you)" : ""}` }),
      h("td", { text: ROLE[s.role] }), h("td", { text: dateOnly(s.created_at) }), h("td", { text: s.revoked_at ? `Removed ${dateOnly(s.revoked_at)}` : "Active" }), cell);
  });
  sec.append(table("Staff in this workspace", ["Name or role", "Access", "Added", "Status", "Action"], rows), out);

  const label = field({ label: "How colleagues will see them", name: "label", required: true, maxlength: 80, autocomplete: "off",
    hint: "A role is enough, for example Grade 5 teacher. They can change it when they accept." });
  const roleFs = h("fieldset", { class: "field" }, h("legend", { text: "Access" }));
  const roleChoices = h("div", { class: "choices" });
  const roles = [["facilitator", "Facilitator", "Sees and manages only the groups assigned to them"], ["admin", "Administrator", "Manages every group, the people and the reports"]]
    .map(([value, t, desc], i) => {
      const input = h("input", { type: "radio", name: "invite-role", value });
      input.checked = i === 0;
      roleChoices.append(h("label", { class: "choice" }, input, h("span", null, h("strong", { text: t }), said(". "), h("span", { class: "ac-choice-d", text: desc }))));
      return input;
    });
  roleFs.append(roleChoices);
  const btn = button("Create an invitation code", { type: "submit", arrow: true });
  const res = h("div");
  const form = h("form", { class: "form-card", novalidate: true }, h("h4", { text: "Invite a colleague" }), label.wrap, roleFs, h("div", { class: "ac-row" }, btn), res);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(res);
    label.error("");
    if (label.input.value.trim().length < 2) {
      label.error("Enter a label for this person, for example their role.");
      label.input.focus();
      return;
    }
    busy(btn, true);
    try {
      const r = await api("POST", "/institution/invites", { role: roles.find((x) => x.checked).value, label: label.input.value.trim() });
      res.append(notice("ok", "Invitation code created.", `Give it to your colleague yourself, in person or through your institution\u2019s own email. It works once, for ${r.expires_in_days} days. We can\u2019t show it again.`),
        secretBox({ value: r.code, label: "Invitation code", file: "autonuity-academy-invitation.txt",
          fileText: ["AUTONUITY Academy invitation", "", r.code, "", `Accept it at ${window.location.origin}${PORTAL}#join`, "",
            `It works once, for ${r.expires_in_days} days.`, ""].join("\r\n"),
          printTitle: "AUTONUITY Academy invitation", printNote: `Accept it at ${window.location.origin}${PORTAL}. It works once, for ${r.expires_in_days} days.` }));
      label.input.value = "";
    } catch (err) {
      res.append(errorBox(err));
    } finally {
      busy(btn, false);
    }
  });
  sec.append(form);
  return sec;
}

// ------------------------------------------------------------------------------------------------ a group
function resultText(r, { task = false } = {}) {
  if (!r) return "Not yet";
  if (r.passed) return `Passed, ${percent(r.percent)}`;
  return `${percent(r.percent)}${r.critical_ok ? "" : task ? ", a critical decision missed" : ", a critical question missed"}`;
}

/** The printable session guide for authorized educators: one session per module, from the lesson plans' estimates. */
function sessionGuideDoc(group, inst) {
  const g = group.guide;
  const mins = (n) => (n ? ` (about ${n} minutes)` : "");
  const doc = h("div", { class: "ac-guide" },
    h("p", { class: "ac-guide-eyebrow", text: `AUTONUITY Academy \u00B7 ${inst.institution.name}` }),
    h("h1", { text: `${g.title}: session guide` }),
    h("p", null, h("strong", { text: "Group: " }), group.name, h("br"), h("strong", { text: "For: " }), g.audience,
      h("br"), h("strong", { text: "Estimated time: " }), g.duration, "."),
    h("p", { class: "ac-guide-note", text: `${g.note} For the facilitator. This guide holds no answers or assessment keys: keep it with your planning, and keep learner codes separate.` }),
    h("h2", { text: "Before the first session" }),
    h("ul", null,
      h("li", { text: "Give each learner their own code. They sign in on the Continue learning page, under \u201CUse a school code\u201D: no account, name or email address." }),
      h("li", { text: "Every lesson step has Read aloud. Headphones help in a shared room." }),
      h("li", { text: "Stop whenever a learner is tired or upset: a lesson can always be started again." })),
    h("h2", { text: "Sessions" }),
    h("table", { class: "ac-guide-table" },
      h("thead", null, h("tr", null, h("th", { text: "Session" }), h("th", { text: "Module" }), h("th", { text: "Lessons and practice" }))),
      h("tbody", null, ...g.modules.map((m, i) => h("tr", null,
        h("td", { text: `${i + 1}${m.minutes ? `, about ${m.minutes} minutes` : ""}` }),
        h("td", null, h("strong", { text: `Module ${m.number}: ${m.title}` }), m.objective ? h("p", { text: plain(m.objective) }) : null),
        h("td", null, h("ul", null, ...m.lessons.map((l) => h("li", { text: `Lesson: ${l.title}${mins(l.minutes)}` })),
          m.practice ? h("li", { text: `Practice: ${m.practice.title}${mins(m.practice.minutes)}` }) : null)))))),
    h("h2", { text: "After the six modules" }),
    h("ul", null,
      g.final ? h("li", { text: `Final task: ${g.final.title}${mins(g.final.minutes)}.` }) : null,
      group.verification ? h("li", { text: "Complete the programme\u2019s check in the staff portal: open this group, then Confirm beside each learner." }) : null,
      h("li", { text: group.minor ? "Print each learner\u2019s certificate from the staff portal, personalized on your own device." : "Learners 18 and older claim their own certificate from their learning page." })));
  return doc;
}

/** The group's learners' ages, and for an administrator a way to record or correct them. */
function agesLine(group, inst, admin) {
  const bands = inst.age_bands || {};
  const what = group.age_band ? bands[group.age_band] || group.age_band : "Not recorded: the programme\u2019s own rule applies";
  const rule = group.minor ? "You print each learner\u2019s certificate. No learner gives us an email address."
    : "Learners claim their own certificate from their learning page.";
  const box = h("div", { class: "ac-portal-ages" }, h("p", null, h("strong", { text: "Learners\u2019 ages: " }), `${what}. ${rule}`));
  if (!admin || group.archived) return box;
  const pick = field({ label: group.age_band ? "Correct the learners\u2019 ages" : "Record the learners\u2019 ages", name: "age_band", type: "select",
    options: [["", "Choose"], ...Object.entries(bands)] });
  const save = button("Save", { kind: "ghost", small: true, type: "submit" });
  const out = h("div");
  const form = h("form", { class: "ac-inline-form", novalidate: true }, pick.wrap, save, out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    pick.error("");
    if (!pick.input.value) {
      pick.error("Choose the learners\u2019 ages.");
      pick.input.focus();
      return;
    }
    busy(save, true);
    try {
      await api("PATCH", `/institution/groups/${encodeURIComponent(group.id)}`, { age_band: pick.input.value });
      flash("The learners\u2019 ages are saved.");
      window.location.reload();
    } catch (err) {
      busy(save, false);
      out.append(errorBox(err));
    }
  });
  box.append(form);
  return box;
}

async function groupView(root, gid, me) {
  const [{ group, roster }, inst] = await Promise.all([api("GET", `/institution/groups/${encodeURIComponent(gid)}`), api("GET", "/institution")]);
  const admin = inst.me.role === "admin";
  const assessed = group.routes.some((r) => r.requires.includes("assessment"));
  const attests = group.routes.some((r) => r.attestation);
  const v = h("div", { class: `ac-view ac-portal ac-groupview ac-theme-${group.programme}` });
  v.append(flashBox(), viewHead({ back: back(inst.institution.name, {}), eyebrow: group.title, title: group.name,
    lede: group.archived ? "This group is archived. Its learner codes no longer work." : `Learner codes work until ${dateOnly(group.ends_at)}. The group\u2019s records are deleted 90 days after that.` }));

  v.append(agesLine(group, inst, admin));
  if (group.guide) {
    const print = button("Print the session guide", { kind: "ghost", small: true });
    print.addEventListener("click", () => printOnly(sessionGuideDoc(group, inst)));
    v.append(h("p", { class: "ac-row" }, print, h("span", { class: "ac-hint", text: "Lesson titles and estimated times for this group: no answers or assessment keys." })));
  }
  const active = roster.filter((r) => !r.revoked);
  const finished = active.filter((r) => r.required && r.done === r.required).length;
  const issued = active.filter((r) => r.credentials.some((c) => c.status === "valid")).length;
  v.append(h("dl", { class: "ac-tiles" },
    h("div", null, h("dt", { text: "Learners" }), h("dd", { text: String(active.length) })),
    h("div", null, h("dt", { text: "Finished every lesson and practice task" }), h("dd", { text: String(finished) })),
    h("div", null, h("dt", { text: "Certificates issued" }), h("dd", { text: String(issued) }))));

  // The roster: progress and results only. Individual answers are never shown here.
  const rosterSec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-roster-h" }, h("h3", { id: "ac-roster-h", class: "ac-sub", text: "Learners" }));
  const out = h("div");
  if (!roster.length) {
    rosterSec.append(h("p", { class: "muted", text: "No learners yet. Add learner codes, or open a join code, below." }));
  } else {
    const headers = ["Learner", "Lessons and practice"];
    if (assessed) headers.push("Final assessment", "Final task");
    else headers.push("Final task");
    if (attests) headers.push("Confirmation");
    headers.push("Certificate", "Actions");
    const rows = roster.map((r) => {
      const cells = [h("th", { scope: "row", text: r.label }), h("td", { text: r.revoked ? "Removed" : `${r.done} of ${r.required}` })];
      if (assessed) cells.push(h("td", { text: resultText(r.assessment) }), h("td", { text: resultText(r.task, { task: true }) }));
      else cells.push(h("td", { text: r.final_done ? "Done" : "Not yet" }));
      if (attests) cells.push(h("td", { text: r.attested ? "Confirmed" : "Not yet" }));
      const valid = r.credentials.find((c) => c.status === "valid");
      cells.push(h("td", { class: "ac-wrap", text: valid ? `${CREDENTIAL[valid.credential_type]}, ${issuedDate(valid)}` : r.eligible.length ? "Ready" : "Not yet" }));
      const actions = h("td", { class: "ac-actions" });
      if (!r.revoked && !group.archived) {
        if (attests && !r.attested) actions.append(linkButton("Confirm", hashOf({ g: group.id, s: r.seat_id, v: "confirm" }), { small: true, kind: "ghost", arrow: false }));
        if (group.minor && (valid || r.eligible.length)) actions.append(linkButton(valid ? "Print certificate" : "Prepare certificate", hashOf({ g: group.id, s: r.seat_id, v: "certificate" }), { small: true, kind: valid ? "ghost" : "primary", arrow: false }));
        const reset = button("New code", { kind: "ghost", small: true });
        reset.addEventListener("click", () => resetSeat(root, group, r, reset, out));
        const rm = button("Remove", { kind: "ghost", small: true });
        rm.addEventListener("click", () => removeSeat(group, r, rm, out));
        actions.append(reset, rm);
      }
      cells.push(actions);
      return h("tr", { class: r.revoked ? "is-revoked" : "" }, ...cells);
    });
    rosterSec.append(table(`Learners in ${group.name}`, headers, rows, { cls: "ac-roster" }), out);
    if (!group.minor) rosterSec.append(h("p", { class: "ac-hint", text: "Learners 18 and older claim their own certificate from their learning page, so the name is spelled as they want it." }));
    else rosterSec.append(h("p", { class: "ac-hint", text: "You print certificates for this programme. You type the learner\u2019s name on this device when printing: it is never sent to us or stored." }));
  }
  v.append(rosterSec);
  if (!group.archived) {
    v.append(addSeatsSection(root, group));
    v.append(joinSection(group));
  }
  if (admin) v.append(manageGroupSection(group, inst));
  return v;
}

async function resetSeat(root, group, r, btn, out) {
  clear(out);
  if (!window.confirm(`Make a new code for ${r.label}? The old code stops working at once. Progress is kept.`)) return;
  busy(btn, true);
  try {
    const s = await api("POST", `/institution/seats/${encodeURIComponent(r.seat_id)}/reset`);
    show(root, codesView(group, [s], `New code for ${s.label}`));
  } catch (err) {
    busy(btn, false);
    out.append(errorBox(err));
  }
}

async function removeSeat(group, r, btn, out) {
  clear(out);
  if (!window.confirm(`Remove ${r.label}? Their code stops working at once.`)) return;
  const purge = window.confirm(`Also delete ${r.label}\u2019s progress and results now? Choose Cancel to keep them until the group\u2019s records are deleted.`);
  busy(btn, true);
  try {
    await api("DELETE", `/institution/seats/${encodeURIComponent(r.seat_id)}${purge ? "?purge=1" : ""}`);
    flash(purge ? `${r.label} is removed, with their progress and results.` : `${r.label} is removed.`);
    window.dispatchEvent(new Event("ac:route"));
  } catch (err) {
    busy(btn, false);
    out.append(errorBox(err));
  }
}

function addSeatsSection(root, group) {
  const sec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-seats-h" }, h("h3", { id: "ac-seats-h", class: "ac-sub", text: "Add learners" }),
    h("p", { text: "Each learner gets a personal code instead of an account: no names and no email addresses. You see the codes once, to print or save." }));
  const count = field({ label: "How many learners?", name: "count", type: "number", required: true, inputmode: "numeric", hint: "Up to 60 at a time." });
  count.input.min = "1";
  count.input.max = "60";
  count.input.value = "10";
  count.input.classList.add("ac-num");
  const btn = button("Create learner codes", { type: "submit", arrow: true });
  const out = h("div");
  const form = h("form", { class: "form-card ac-inline-form", novalidate: true }, count.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    count.error("");
    const n = Number.parseInt(count.input.value, 10);
    if (!(n >= 1 && n <= 60)) {
      count.error("Enter a number from 1 to 60.");
      count.input.focus();
      return;
    }
    busy(btn, true);
    try {
      const r = await api("POST", `/institution/groups/${encodeURIComponent(group.id)}/seats`, { count: n });
      show(root, codesView(group, r.seats, `${r.seats.length} new learner code${r.seats.length === 1 ? "" : "s"}`));
    } catch (err) {
      busy(btn, false);
      if (err.code === "places-needed") {
        out.append(notice("info", err.message, "Each learner code uses one place: invoiced at the institutional rates, sponsored or granted.",
          h("p", null, linkButton("Request more places", "/academy/institutions/#request", { kind: "ghost", small: true }))));
        return;
      }
      out.append(errorBox(err));
    }
  });
  sec.append(form);
  return sec;
}

function codesView(group, seats, title) {
  const v = h("div", { class: "ac-view ac-portal ac-codes" });
  const signIn = `${window.location.origin}/academy/learn/`;
  v.append(viewHead({ back: back(group.name, { g: group.id }), eyebrow: group.name, title,
    lede: "Give each learner their code. They enter it on the learning page. We can\u2019t show these codes again: print them or save them now." }));
  const rows = seats.map((s) => h("tr", null, h("th", { scope: "row", text: s.label }), h("td", { class: "ac-mono", text: s.code })));
  const status = h("p", { class: "ac-hint", "aria-live": "polite" });
  const print = button("Print code slips", { small: true });
  print.addEventListener("click", () => printOnly(h("div", { class: "ac-slips" }, ...seats.map((s) => h("div", { class: "ac-slip" },
    h("p", { class: "ac-slip-t", text: `AUTONUITY Academy \u00B7 ${group.title}` }),
    h("p", { class: "ac-slip-l", text: s.label }),
    h("p", { class: "ac-key", text: s.code }),
    h("p", { class: "ac-slip-n", text: `Sign in at ${signIn}. Keep your code private.` }))))));
  const save = button("Save as a spreadsheet (CSV)", { kind: "ghost", small: true });
  save.addEventListener("click", () => {
    downloadBlob(new Blob([csv([["Learner", "Code", "Sign in at"], ...seats.map((s) => [s.label, s.code, signIn])])], { type: "text/csv" }), "autonuity-academy-learner-codes.csv");
    status.textContent = "Saved to your downloads.";
  });
  v.append(h("div", { class: "ac-row" }, print, save), status, table("Learner codes", ["Learner", "Code"], rows));
  v.append(h("p", { class: "ac-hint", text: "Write a learner\u2019s name next to their code on your own copy if it helps: names stay with you, never with us." }));
  const ok = checkbox({ label: "I\u2019ve printed or saved these codes.", name: "saved", required: true });
  const done = linkButton("Back to the group", hashOf({ g: group.id }));
  done.addEventListener("click", (ev) => {
    ok.error("");
    if (!ok.input.checked) {
      ev.preventDefault();
      ok.error("Please print or save the codes first, then tick this box.");
      ok.input.focus();
      return;
    }
    // The codes are shown at the group's own address, where following the link changes nothing: draw the group again.
    if (window.location.hash === done.getAttribute("href")) {
      ev.preventDefault();
      window.dispatchEvent(new Event("ac:route"));
    }
  });
  v.append(ok.wrap, h("div", { class: "ac-row" }, done));
  return v;
}

function joinSection(group) {
  const sec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-join-h" }, h("h3", { id: "ac-join-h", class: "ac-sub", text: "Join code" }),
    h("p", { text: "Instead of handing out codes, share one join code with the whole group for a short time. Each learner who uses it gets their own personal code." }));
  const out = h("div");
  if (group.join_open) sec.append(notice("info", `A join code is open until ${dateOnly(group.join_expires_at)}.`, "We can\u2019t show it again. Close it if it was shared too widely, or open a new one."));
  const open = button(group.join_open ? "Replace it with a new join code" : "Open a join code", { kind: group.join_open ? "ghost" : "primary", small: true });
  const row = h("div", { class: "ac-row" }, open);
  let close = null;
  const addClose = () => {
    if (close) return;
    close = button("Close the join code", { kind: "ghost", small: true });
    close.addEventListener("click", async () => {
      clear(out);
      busy(close, true);
      try {
        await api("DELETE", `/institution/groups/${encodeURIComponent(group.id)}/join`);
        flash("The join code is closed.");
        window.dispatchEvent(new Event("ac:route"));
      } catch (err) {
        busy(close, false);
        out.append(errorBox(err));
      }
    });
    row.append(close);
  };
  open.addEventListener("click", async () => {
    clear(out);
    busy(open, true);
    try {
      const r = await api("POST", `/institution/groups/${encodeURIComponent(group.id)}/join`, {});
      out.append(notice("ok", "Join code open.", `Learners enter it on the learning page. It works for ${r.expires_in_days} days. Any earlier join code for this group has stopped working.`),
        secretBox({ value: r.code, label: "Join code", file: "autonuity-academy-join-code.txt",
          fileText: ["AUTONUITY Academy join code", group.name, "", r.code, "", `Enter it at ${window.location.origin}/academy/learn/`, "", `It works for ${r.expires_in_days} days.`, ""].join("\r\n"),
          printTitle: `AUTONUITY Academy \u00B7 ${group.name}`, printNote: `Enter this join code at ${window.location.origin}/academy/learn/ to get your own personal code.` }));
      // A code is open now: offer to replace or close it without reloading the page.
      open.className = "btn btn-ghost btn-sm";
      open.querySelector("span").textContent = "Replace it with a new join code";
      addClose();
    } catch (err) {
      out.append(errorBox(err));
    } finally {
      busy(open, false);
    }
  });
  if (group.join_open) addClose();
  sec.append(row, out);
  return sec;
}

function manageGroupSection(group, inst) {
  const sec = h("section", { class: "ac-portal-sec", "aria-labelledby": "ac-manage-h" }, h("h3", { id: "ac-manage-h", class: "ac-sub", text: "Manage the group" }));
  const current = new Set(((inst.groups.find((g) => g.id === group.id) || {}).facilitators || []).map((f) => f.id));
  const facs = inst.staff.filter((s) => s.role === "facilitator" && !s.revoked_at);
  const out = h("div");
  if (facs.length && !group.archived) {
    const boxes = facs.map((s) => ({ id: s.id, cb: checkbox({ label: s.label, name: `fac-${s.id}`, checked: current.has(s.id) }) }));
    const save = button("Save facilitators", { type: "submit", small: true });
    const form = h("form", { class: "form-card ac-inline-form", novalidate: true },
      h("fieldset", { class: "field ac-facs" }, h("legend", { text: "Facilitators" }), ...boxes.map((b) => b.cb.wrap)), h("div", { class: "ac-row" }, save));
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      clear(out);
      busy(save, true);
      try {
        await api("PATCH", `/institution/groups/${encodeURIComponent(group.id)}`, { facilitators: boxes.filter((b) => b.cb.input.checked).map((b) => b.id) });
        flash("Facilitators saved.");
        window.dispatchEvent(new Event("ac:route"));
      } catch (err) {
        busy(save, false);
        out.append(errorBox(err));
      }
    });
    sec.append(form);
  }
  if (!group.archived) {
    const arch = button("Archive the group", { kind: "ghost", small: true });
    arch.addEventListener("click", async () => {
      clear(out);
      if (!window.confirm(`Archive \u201C${group.name}\u201D? Its learner codes and join code stop working at once. Certificates already issued stay valid.`)) return;
      busy(arch, true);
      try {
        await api("PATCH", `/institution/groups/${encodeURIComponent(group.id)}`, { archived: true });
        flash(`\u201C${group.name}\u201D is archived.`);
        window.dispatchEvent(new Event("ac:route"));
      } catch (err) {
        busy(arch, false);
        out.append(errorBox(err));
      }
    });
    sec.append(h("div", { class: "ac-row" }, arch), h("p", { class: "ac-hint", text: "Archiving ends the group early. Its records are deleted 90 days after its end date." }));
  }
  sec.append(out);
  return sec;
}

// ------------------------------------------------------------------------------------------------ one learner
async function seatOf(gid, sid) {
  const { group, roster } = await api("GET", `/institution/groups/${encodeURIComponent(gid)}`);
  const seat = roster.find((r) => r.seat_id === sid);
  if (!seat) throw new ApiError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
  return { group, seat };
}

async function confirmView(root, gid, sid) {
  const { group, seat } = await seatOf(gid, sid);
  const ver = group.verification;
  const v = h("div", { class: "ac-view ac-portal ac-confirm" });
  v.append(viewHead({ back: back(group.name, { g: group.id }), eyebrow: `${group.name} \u00B7 ${seat.label}`, title: ver ? CONFIRM_TITLE[ver.kind] || "Confirmation" : "No confirmation needed" }));
  if (!ver) {
    v.append(notice("info", "This programme doesn\u2019t use a confirmation.", ""));
    return v;
  }
  v.append(h("p", { class: "lede ac-lede", text: ver.intro }));
  const fields = verificationFields(ver);
  const submit = button("Save the confirmation", { type: "submit", arrow: true });
  const out = h("div");
  const form = h("form", { class: "form-card ac-confirm-form", novalidate: true }, ...fields.nodes, h("div", { class: "ac-row" }, submit), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    busy(submit, true);
    try {
      const r = await api("POST", `/institution/seats/${encodeURIComponent(seat.seat_id)}/attest`, { kind: ver.kind, detail: fields.detail() });
      if (r.attestation.met) {
        flash(`Confirmed for ${seat.label}.`);
        setHash({ g: group.id });
        return;
      }
      busy(submit, false);
      out.append(notice("info", "Saved, but not every line is there yet.", ver.kind === "rubric"
        ? "Every line needs at least the minimum level. Revisit the module together and check again another day."
        : ver.kind === "support" ? "Every statement needs to be true for the supported route."
          : "Tick every prompt once the child shows it. There\u2019s no rush: try again another day."));
    } catch (err) {
      busy(submit, false);
      out.append(errorBox(err));
    }
  });
  v.append(form);
  return v;
}

async function certificateView(root, gid, sid) {
  const { group, seat } = await seatOf(gid, sid);
  const v = h("div", { class: "ac-view ac-portal ac-certview" });
  v.append(viewHead({ back: back(group.name, { g: group.id }), eyebrow: `${group.name} \u00B7 ${seat.label}`, title: "Print the certificate" }));
  try {
    const r = await api("POST", `/institution/seats/${encodeURIComponent(seat.seat_id)}/credential`, { time_zone: timeZone() });
    v.append(certificatePanel(r.certificate, { local: true, heading: `Certificate for ${seat.label}` }));
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 409) throw err;
    v.append(notice("info", err.code === "not-eligible" ? "Not every requirement is met yet." : "This certificate can\u2019t be printed here.", err.message),
      h("p", null, linkButton("Back to the group", hashOf({ g: group.id }), { kind: "ghost" })));
  }
  return v;
}

// ------------------------------------------------------------------------------------------------ reports
async function reportView(root, me) {
  const [{ report }, inst] = await Promise.all([api("GET", "/institution/report"), api("GET", "/institution")]);
  const titles = Object.fromEntries(inst.programmes.map((p) => [p.id, p.title]));
  const v = h("div", { class: "ac-view ac-portal ac-report" });
  v.append(viewHead({ back: back(inst.institution.name, {}), eyebrow: inst.institution.name, title: "Reports",
    lede: `Totals for your institution only, as of ${dateOnly(report.generated_at)}. No individual answers or names.` }));
  const kindLabel = { baseline: "Starting check", final: "Final assessment", task: "Final task" };
  const learners = report.learners.map((r) => [titles[r.programme] || r.programme, r.seats, r.active]);
  const creds = report.credentials.map((r) => [titles[r.programme] || r.programme, CREDENTIAL[r.credential_type], r.n]);
  const attempts = report.attempts.map((r) => [titles[r.programme] || r.programme, kindLabel[r.kind] || r.kind, r.n,
    r.kind === "baseline" ? "Not graded" : r.passed, r.average === null || r.average === undefined ? "" : percent(r.average)]);
  const sec = (title, headers, rows, empty) => h("section", { class: "ac-portal-sec" }, h("h3", { class: "ac-sub", text: title }),
    rows.length ? table(title, headers, rows.map((r) => h("tr", null, h("th", { scope: "row", text: String(r[0]) }), ...r.slice(1).map((x) => h("td", { text: String(x) })))))
      : h("p", { class: "muted", text: empty }));
  v.append(sec("Learners", ["Programme", "Learner codes", "Started learning"], learners, "No learners yet."),
    sec("Certificates issued", ["Programme", "Certificate", "Issued"], creds, "No certificates yet."),
    sec("Assessments", ["Programme", "Assessment", "Attempts", "Passed", "Average score"], attempts, "No assessments taken yet."));
  v.append(h("p", { class: "ac-hint", text: report.note }));
  const dl = button("Download as a spreadsheet (CSV)", { kind: "ghost", small: true });
  dl.addEventListener("click", () => {
    const rows = [["AUTONUITY Academy report", inst.institution.name, report.generated_at], [],
      ["Learners"], ["Programme", "Learner codes", "Started learning"], ...learners, [],
      ["Certificates issued"], ["Programme", "Certificate", "Issued"], ...creds, [],
      ["Assessments"], ["Programme", "Assessment", "Attempts", "Passed", "Average score"], ...attempts, [], [report.note]];
    downloadBlob(new Blob([csv(rows)], { type: "text/csv" }), "autonuity-academy-report.csv");
    announce("The report is downloaded.");
  });
  v.append(h("div", { class: "ac-row" }, dl));
  return v;
}

// ================================================================================================ go
const root = document.querySelector('[data-academy-app="portal"]');
if (root) {
  const run = () => route(root).catch((err) => fail(root, err));
  window.addEventListener("hashchange", run);
  window.addEventListener("ac:route", run);
  run();
}
