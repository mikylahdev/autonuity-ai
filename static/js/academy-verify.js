/**
 * AUTONUITY Academy: checking a certificate (/academy/verify/) and managing the information on a certificate request
 * (/academy/privacy/).
 *
 * Verification shows what the certificate says, its status and how it was earned. A name is shown only when an adult
 * holder chose to share it; otherwise someone who already knows the name can check that it matches. The names of
 * learners under 18 are never shown or checked.
 *
 * Privacy: every certificate email carries a private link (#manage=...) to stop updates or erase the name and email
 * address. Without the email, a request with the credential ID and the address used gets the same answer whether or
 * not anything matched, so the form reveals nothing about anyone.
 */
import {
  announce, api, busy, button, checkbox, clear, errorBox, errorSummary, field, focusFirst, h, hashParams, isClosed,
  longDate, notice, said,
} from "./academy-common.js";

const STATUS = {
  valid: ["ok", "This credential is valid."],
  revoked: ["error", "This credential was revoked."],
  superseded: ["info", "This credential was replaced by a corrected one."],
};

/**
 * One status, never two that disagree (review of Dec 14, 2026: a preview page said both "This credential is valid" and
 * "It isn't a real credential"). A record from the private prototype is only ever a preview, whatever its state.
 */
function statusOf(c) {
  if (c.environment !== "production") {
    const state = { valid: "", revoked: " It was then revoked.", superseded: " It was then replaced by a corrected test record." }[c.status];
    return ["info", "Private preview: this is not a real credential.",
      `The Academy\u2019s private prototype made this record for testing.${state === undefined ? ` Its state is ${c.status}.` : state}${c.status_reason ? ` ${c.status_reason}` : ""}`];
  }
  const [kind, title] = STATUS[c.status] || ["info", `This credential is ${c.status}.`];
  return [kind, title, c.status_reason || ""];
}

async function open() {
  try {
    await api("GET", "/status");
    return true;
  } catch (err) {
    if (isClosed(err)) return false;
    throw err;
  }
}

function idField(value = "") {
  const f = field({ label: "Credential ID", name: "id", required: true, autocomplete: "off", spellcheck: "false", maxlength: 24,
    hint: "It\u2019s printed on the certificate, and looks like NSA-ABCD-EFGH-JKLM.", value });
  f.input.setAttribute("autocapitalize", "characters");
  f.input.classList.add("ac-mono");
  return f;
}

// ================================================================================================ verification
async function verifyApp(root) {
  const v = h("div", { class: "ac-view ac-verify" });
  const initial = new URLSearchParams(window.location.search).get("id") || "";
  v.append(h("h2", { text: "Enter the credential ID" }),
    h("p", { class: "ac-lede", text: "It\u2019s printed on the certificate. Scanning the certificate\u2019s QR code opens this page with the ID filled in. You\u2019ll see what the certificate was awarded for, when it was issued and whether it\u2019s still valid." }));
  let isOpen = true;
  try {
    isOpen = await open();
  } catch {
    isOpen = true;
  }
  if (!isOpen) {
    v.append(notice("info", "Verification opens at launch.", "Until AUTONUITY Academy launches, no certificates are issued, so there is nothing to check yet."));
    clear(root);
    root.append(v);
    return;
  }
  const f = idField(initial);
  const btn = button("Check", { type: "submit", arrow: true });
  const form = h("form", { class: "form-card ac-verify-form", novalidate: true, role: "search", "aria-label": "Check a certificate" }, f.wrap, h("div", { class: "ac-row" }, btn));
  // Not a live region: a found credential is announced briefly and its heading takes focus; errors are alerts.
  const result = h("div", { class: "ac-verify-result" });
  v.append(form, result);
  clear(root);
  root.append(v);

  async function check(focusResult) {
    clear(result);
    f.error("");
    const id = f.input.value.trim();
    if (!id) {
      f.error("Enter the credential ID.");
      f.input.focus();
      return;
    }
    busy(btn, true);
    try {
      const { credential } = await api("GET", `/verify?id=${encodeURIComponent(id)}`);
      window.history.replaceState(null, "", `${window.location.pathname}?id=${encodeURIComponent(credential.id)}`);
      f.input.value = credential.id;
      const card = credentialCard(credential);
      result.append(card);
      announce(`${credential.title}, ${credential.programme_title}: ${statusOf(credential)[1]}`);
      if (focusResult) card.querySelector("h2").focus();
    } catch (err) {
      // The address never keeps an earlier credential's ID: it names the ID just checked, or none.
      const keep = err.code === "no-credential" ? `?id=${encodeURIComponent(id.toUpperCase().replace(/\s+/g, ""))}` : "";
      window.history.replaceState(null, "", `${window.location.pathname}${keep}`);
      if (err.code === "bad-id") {
        f.error(err.message);
        f.input.focus();
      } else if (err.code === "no-credential") {
        result.append(notice("error", "No credential has this ID.", "Check the ID on the certificate and try again. If it still doesn\u2019t work, the certificate may not be genuine: write to hello@autonuity.ai."));
      } else result.append(errorBox(err));
    } finally {
      busy(btn, false);
    }
  }

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    check(true);
  });
  if (initial) check(false);
}

function credentialCard(c) {
  const [kind, title, detail] = statusOf(c);
  const card = h("article", { class: `ac-verified ac-verified--${c.environment !== "production" ? "preview" : c.status}` });
  card.append(h("h2", { tabindex: "-1", text: `${c.title}: ${c.programme_title}` }));
  card.append(notice(kind, title, detail));
  if (c.superseded_by) {
    card.append(h("p", null, "The corrected credential: ", h("a", { href: `?id=${encodeURIComponent(c.superseded_by)}`, class: "ac-mono", text: c.superseded_by })));
  }
  const facts = [["Credential ID", c.id], ["Certificate", c.title], ["Programme", c.programme_title], ["For", c.audience],
    ["Completed on", longDate(c.completed_on)], ["Issued on", longDate(c.issued_on)], ["Curriculum version", c.version],
    ["How it was earned", c.verified_by], ["Issued by", c.issuer]];
  if (c.name && c.name.shown) facts.splice(1, 0, ["Issued to", c.name.value]);
  card.append(h("dl", { class: "ac-facts" }, ...facts.filter(([, x]) => x).map(([k, x]) => h("div", null, h("dt", { text: k }),
    h("dd", { class: k === "Credential ID" ? "ac-mono" : null, text: x })))));
  if (c.name && !c.name.shown) {
    card.append(h("p", { class: "ac-hint", text: c.name.note }));
    if (c.name.checkable) card.append(nameCheck(c.id));
  }
  card.append(h("p", { class: "ac-hint", text: c.disclaimer }));
  return card;
}

function nameCheck(id) {
  const f = field({ label: "Check a name", name: "name", maxlength: 120, autocomplete: "off", spellcheck: "false",
    hint: "Type the holder\u2019s full name as it appears on the certificate. We only say whether it matches." });
  const btn = button("Check the name", { kind: "ghost", type: "submit", small: true });
  const out = h("div", { "aria-live": "polite" });
  const form = h("form", { class: "ac-namecheck", novalidate: true }, f.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    f.error("");
    if (!f.input.value.trim()) {
      f.error("Enter a name to check.");
      f.input.focus();
      return;
    }
    busy(btn, true);
    try {
      const r = await api("POST", "/verify/name", { id, name: f.input.value });
      out.append(r.match ? notice("ok", "The name matches this certificate.", "")
        : notice("info", "That name doesn\u2019t match.", "Check the spelling, including accents, or ask the holder."));
    } catch (err) {
      out.append(errorBox(err));
    } finally {
      busy(btn, false);
    }
  });
  return form;
}

// ================================================================================================ privacy
async function privacyApp(root) {
  let isOpen = true;
  try {
    isOpen = await open();
  } catch {
    isOpen = true;
  }
  const draw = () => {
    clear(root);
    const p = hashParams();
    if (!isOpen) {
      root.append(h("div", { class: "ac-view" }, notice("info", "These requests open at launch.",
        "Until AUTONUITY Academy launches, no certificate requests are collected. For any privacy question, write to privacy@autonuity.ai.")));
    } else if (p.manage) {
      // Arriving from the private link in a certificate email: the request is what this visit is about.
      root.append(manageView(p.manage));
      focusFirst(root);
    } else root.append(requestView());
  };
  window.addEventListener("hashchange", draw);
  draw();
}

function manageView(manage) {
  const v = h("div", { class: "ac-view ac-manage" });
  v.append(h("h2", { tabindex: "-1", text: "Your certificate request" }));
  // After an action, focus moves to its confirmation (the button that was pressed is gone); errors are alerts.
  const box = h("div");
  v.append(box);
  const run = async (action) => {
    const r = await api("POST", "/privacy/manage", { manage, action });
    return r.request;
  };
  const drawState = (q, message = null) => {
    clear(box);
    const done = message ? notice("ok", message, "") : null;
    if (done) {
      done.tabIndex = -1;
      box.append(done);
    }
    box.append(h("dl", { class: "ac-facts" },
      h("div", null, h("dt", { text: "Credential ID" }), h("dd", { class: "ac-mono", text: q.credential_id })),
      q.programme_title ? h("div", null, h("dt", { text: "Programme" }), h("dd", { text: q.programme_title })) : null,
      h("div", null, h("dt", { text: "Updates from AUTONUITY" }), h("dd", { text: q.updates ? "You receive them" : "You don\u2019t receive them" })),
      h("div", null, h("dt", { text: "Name and email address" }), h("dd", { text: q.erased ? "Deleted" : "Kept for this certificate request" }))));
    const out = h("div");
    if (q.updates) {
      const stop = button("Stop updates", { kind: "ghost" });
      stop.addEventListener("click", async () => {
        clear(out);
        busy(stop, true);
        try {
          drawState(await run("stop-updates"), "Done: you won\u2019t receive updates any more.");
        } catch (err) {
          busy(stop, false);
          out.append(errorBox(err));
        }
      });
      box.append(h("div", { class: "ac-row" }, stop));
    }
    if (!q.erased) {
      const sure = checkbox({ label: "I understand: the name and email address are deleted for good.", name: "sure", required: true });
      const del = button("Delete the name and email address", { kind: "ghost" });
      del.classList.add("ac-btn-danger");
      del.addEventListener("click", async () => {
        clear(out);
        sure.error("");
        if (!sure.input.checked) {
          sure.error("Tick the box to confirm.");
          sure.input.focus();
          return;
        }
        busy(del, true);
        try {
          drawState(await run("erase"), "Deleted. We no longer hold the name or email address from this request.");
        } catch (err) {
          busy(del, false);
          out.append(errorBox(err));
        }
      });
      box.append(h("section", { class: "ac-danger", "aria-label": "Delete the name and email address" },
        h("p", { text: "The certificate stays checkable by its ID, without a name. If you have a learner key, you can still download the certificate from your learning page." }),
        sure.wrap, h("div", { class: "ac-row" }, del)));
    }
    box.append(out);
    if (done) done.focus();
  };
  run("status").then((q) => drawState(q), (err) => {
    clear(box);
    box.append(errorBox(err), h("p", null, "You can also ", h("a", { href: "#", text: "ask with the credential ID and email address" }), "."));
  });
  return v;
}

function requestView() {
  const v = h("div", { class: "ac-view ac-privacy-form" });
  v.append(h("h2", { text: "Stop updates or delete your information" }),
    h("p", { text: "Every certificate email has a private link that does this in one step. Without the email, use this form with the credential ID and the email address the certificate was sent to." }));
  const kindFs = h("fieldset", { class: "field" }, h("legend", null, "What would you like us to do?", h("span", { class: "req", text: "Required" })));
  const choices = h("div", { class: "choices" });
  const kinds = [["withdraw-marketing", "Stop sending updates", "Educational resources, research updates and announcements"],
    ["delete", "Delete the name and email address", "From the certificate request. The certificate stays checkable by its ID, without a name."]]
    .map(([value, t, d]) => {
      const input = h("input", { type: "radio", name: "kind", value, id: `ac-kind-${value}` });
      choices.append(h("label", { class: "choice" }, input, h("span", null, h("strong", { text: t }), said(". "), h("span", { class: "ac-choice-d", text: d }))));
      return input;
    });
  kindFs.append(choices);
  const kindError = (m) => {
    kindFs.classList.toggle("has-error", Boolean(m));
    const old = kindFs.querySelector(".error-msg");
    if (old) old.remove();
    if (m) kindFs.append(h("p", { class: "error-msg", text: m }));
  };
  const id = idField();
  const email = field({ label: "Email address", name: "email", type: "email", required: true, autocomplete: "email", maxlength: 254,
    inputmode: "email", spellcheck: "false", hint: "The address the certificate was sent to." });
  const btn = button("Send the request", { type: "submit", arrow: true });
  const out = h("div", { "aria-live": "polite" });
  const form = h("form", { class: "form-card", novalidate: true }, kindFs, id.wrap, email.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    kindError("");
    id.error("");
    email.error("");
    const kind = (kinds.find((k) => k.checked) || {}).value;
    const errs = [];
    if (!kind) errs.push([{ error: kindError, input: kinds[0] }, "Choose what you\u2019d like us to do."]);
    if (!id.input.value.trim()) errs.push([id, "Enter the credential ID from the certificate."]);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.input.value.trim())) errs.push([email, "Enter the email address the certificate was sent to."]);
    if (errs.length) {
      for (const [f, m] of errs) f.error(m);
      errorSummary(form, errs.map(([f, m]) => [f.input, m]));
      return;
    }
    errorSummary(form, []);
    busy(btn, true);
    try {
      const r = await api("POST", "/privacy/requests", { kind, credential_id: id.input.value.trim(), email: email.input.value.trim() });
      out.append(notice("ok", "Request received.", r.message));
      form.reset();
    } catch (err) {
      if (err.code === "invalid" && err.errors) {
        const map = { kind: { error: kindError, input: kinds[0] }, credential_id: id, email };
        const list = Object.entries(err.errors).filter(([k]) => map[k]).map(([k, m]) => [map[k], m]);
        for (const [f, m] of list) f.error(m);
        errorSummary(form, list.map(([f, m]) => [f.input, m]));
      } else out.append(errorBox(err));
    } finally {
      busy(btn, false);
    }
  });
  v.append(form, h("ul", { class: "ac-list" },
    h("li", null, "Have a learner key? ", h("a", { href: "/academy/learn/#data", text: "Download or delete everything saved with it" }), "."),
    h("li", { text: "Learning with a school, library or workplace code? Your facilitator can remove your record at any time." }),
    h("li", null, "Anything else: write to ", h("a", { href: "mailto:privacy@autonuity.ai", text: "privacy@autonuity.ai" }), ".")));
  return v;
}

// ================================================================================================ go
const root = document.querySelector("[data-academy-app]");
if (root && root.dataset.academyApp === "verify") verifyApp(root).catch((err) => { clear(root); root.append(errorBox(err)); });
if (root && root.dataset.academyApp === "privacy") privacyApp(root).catch((err) => { clear(root); root.append(errorBox(err)); });
