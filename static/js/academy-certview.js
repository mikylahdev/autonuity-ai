/**
 * AUTONUITY Academy: showing, downloading and printing a certificate in the browser. The drawing is the same
 * layout the server uses for the emailed PDF (academy-cert.js). Here the name is lettered in a script font when the
 * device has one, and any language or script works, because the browser draws the name itself.
 *
 * A facilitator printing a young learner's certificate types the name here. It stays on this device: it is never sent
 * to the Academy or stored.
 */
import { COLORS, fileName, layout, SCRIPT_FONTS, toPDF, toSVG, winAnsi } from "./academy-cert.js";
import { announce, busy, downloadBlob, errorBox, field, h, icon, LOGO_PATH, longDate, notice, printOnly, uid } from "./academy-common.js";

const SERIF = "'Times New Roman', Times, 'Liberation Serif', serif";
let familyCache;

function hasFont(family) {
  const c = document.createElement("canvas").getContext("2d");
  const sample = "AUTONUITY Academy mmwwiill 0123";
  return ["monospace", "serif"].some((base) => {
    c.font = `72px ${base}`;
    const a = c.measureText(sample).width;
    c.font = `72px '${family}', ${base}`;
    return Math.abs(c.measureText(sample).width - a) > 0.5;
  });
}

/** The first script font this device has, from the certificate's list, or null. */
export function scriptFamily() {
  if (familyCache === undefined) familyCache = SCRIPT_FONTS.find(hasFont) || null;
  return familyCache;
}

function widthAt1(stack) {
  const c = document.createElement("canvas").getContext("2d");
  c.font = `100px ${stack}`;
  return (s) => c.measureText(s).width / 100;
}

/** How to draw the name: script lettering where possible, the PDF's own Times Bold Italic for plain Latin names. */
function nameStack(name) {
  const fam = scriptFamily();
  if (fam) return `'${fam}', ${SERIF}`;
  return winAnsi(name) ? null : SERIF;
}

export function previewSVG(cert, name) {
  const text = String(name || "").trim();
  const stack = text ? nameStack(text) : null;
  const opts = { name: stack ? { text, script: { family: stack, widthAt1: widthAt1(stack) } } : { text } };
  return toSVG(layout(cert, opts), { logo: { url: LOGO_PATH }, idPrefix: uid("crt") });
}

let logoPromise = null;
function logoBytes() {
  if (!logoPromise) {
    logoPromise = fetch(LOGO_PATH, { credentials: "same-origin" }).then((r) => {
      if (!r.ok) throw new Error("The certificate logo couldn\u2019t be loaded. Please try again.");
      return r.arrayBuffer();
    }).then((b) => new Uint8Array(b));
    logoPromise.catch(() => { logoPromise = null; });
  }
  return logoPromise;
}

/** The certificate as a PDF Blob, with the name drawn by this browser when it needs a script font or another script. */
export async function pdfBlob(cert, name) {
  const text = String(name || "").trim();
  const assets = { logo: { bytes: await logoBytes() } };
  const stack = text ? nameStack(text) : null;
  let doc;
  if (!text || !stack) {
    doc = layout(cert, { name: { text } });
  } else {
    doc = layout(cert, { name: { text, image: { widthAt1: widthAt1(stack) } } });
    const box = doc.nameBox;
    const scale = 5;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(box.w * scale);
    canvas.height = Math.ceil(box.h * scale);
    const g = canvas.getContext("2d");
    g.fillStyle = COLORS.ink;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.font = `${box.size * scale}px ${stack}`;
    for (const line of box.lines) g.fillText(line.text, canvas.width / 2, line.baseline * scale);
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    assets.name = { width: canvas.width, height: canvas.height, rgba: img.data };
  }
  const bytes = await toPDF(doc, assets, { date: new Date() });
  return new Blob([bytes], { type: "application/pdf" });
}

const DELIVERY_TITLE = {
  outbox: "Private preview: nothing was emailed.",
  held: "Email delivery isn\u2019t switched on yet.",
  sent: "We emailed the certificate.",
  failed: "We couldn\u2019t send the email.",
};

/**
 * The certificate on screen, with Download PDF, Print and Verify.
 * opts.local: a facilitator personalizes it on this device (the name is never sent).
 * opts.delivery: the server's note about the email, after a request.
 */
export function certificatePanel(cert, { name = cert.name || "", local = false, delivery = null, heading = "Your certificate" } = {}) {
  const hid = uid("cert");
  let current = name || "";
  const wrap = h("section", { class: "ac-certpanel", "aria-labelledby": hid });
  wrap.append(h("h2", { id: hid, text: heading }));
  if (delivery) {
    wrap.append(notice(delivery.status === "sent" ? "ok" : "info", DELIVERY_TITLE[delivery.status] || "About the email", delivery.note || ""));
  }
  if (cert.environment !== "production") {
    wrap.append(notice("info", "Private preview.", "Until the Academy launches, certificates are marked PRIVATE PREVIEW and aren\u2019t real credentials."));
  }
  if (cert.status && cert.status !== "valid") {
    wrap.append(notice("error", `This credential is ${cert.status}.`, "It can\u2019t be downloaded as a valid certificate."));
  }
  const preview = h("div", { class: "ac-cert-preview" });
  const draw = () => {
    preview.innerHTML = previewSVG(cert, current);
  };
  if (local) {
    const f = field({ label: "The learner\u2019s name, as it should appear", name: "local-name", maxlength: 120, autocomplete: "off",
      hint: "It stays on this device. It is never sent to us or stored. Leave it empty to print a line for writing the name by hand." });
    f.input.value = current;
    let t = 0;
    f.input.addEventListener("input", () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        current = f.input.value.trim().slice(0, 120);
        draw();
      }, 200);
    });
    wrap.append(f.wrap);
  }
  wrap.append(preview);
  draw();
  const status = h("p", { class: "ac-hint", "aria-live": "polite" });
  const dl = h("button", { type: "button", class: "btn btn-primary" }, h("span", { text: "Download PDF" }), icon("down"));
  dl.addEventListener("click", async () => {
    busy(dl, true);
    status.textContent = "Preparing the PDF\u2026";
    try {
      const blob = await pdfBlob(cert, current);
      downloadBlob(blob, fileName(cert));
      status.textContent = "Downloaded.";
      announce("The certificate PDF is downloaded.");
    } catch (err) {
      status.textContent = "";
      wrap.append(errorBox(err));
    } finally {
      busy(dl, false);
    }
  });
  const pr = h("button", { type: "button", class: "btn btn-ghost", text: "Print" });
  pr.addEventListener("click", () => {
    const sheet = h("div", { class: "ac-print-cert" });
    sheet.innerHTML = previewSVG(cert, current);
    printOnly(sheet, { landscape: true });
  });
  const verify = h("a", { class: "btn btn-ghost", href: `/academy/verify/?id=${encodeURIComponent(cert.id)}` }, h("span", { text: "Check it on the verification page" }), icon("arrow"));
  if (!cert.status || cert.status === "valid") wrap.append(h("div", { class: "ac-row" }, dl, pr, verify), status);
  else wrap.append(h("div", { class: "ac-row" }, verify));
  wrap.append(h("dl", { class: "ac-facts" },
    ...[["Credential ID", cert.id], ["Programme", cert.programme_title], ["Certificate", cert.title],
      ["Completed on", longDate(cert.completed_on)], ["Issued on", longDate(cert.issued_on)],
      ["Curriculum version", cert.version], ["How it was verified", cert.verified_by]]
      .filter(([, v]) => v).map(([k, v]) => h("div", null, h("dt", { text: k }), h("dd", { class: k === "Credential ID" ? "ac-mono" : null, text: v })))));
  wrap.append(h("p", { class: "ac-hint", text: cert.disclaimer || "" }));
  return wrap;
}
