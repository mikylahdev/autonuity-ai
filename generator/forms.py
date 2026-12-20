"""Moderated forms: rendered at build time from content/forms.json, validated again on the server.

The same definitions drive three things, so they can never drift apart:
1. the HTML form (works without JavaScript; site.js adds inline validation and submission),
2. server-side validation in serve.py (local prototype) and the production Worker (worker/forms.js),
3. the schema exported for the production Worker (worker/_schema.json).
"""
from __future__ import annotations

import re
import secrets
from typing import Any, Dict, List, Optional, Tuple

from . import markdown
from .icons import icon
from .util import attrs, esc

EMAIL = re.compile(r'^[^\s@<>()\[\]\\,;:"]+@[^\s@<>()\[\]\\,;:"]+\.[^\s@<>()\[\]\\,;:"]{2,}$')
URL = re.compile(r"^https?://[^\s]+\.[^\s]+$", re.I)
CHOICE_TYPES = ("checkboxes", "radios")
HONEYPOT = "website"


# ---------------------------------------------------------------- rendering
def _fid(form_id: str, name: str, suffix: str = "") -> str:
    return f"f-{form_id}-{name}{suffix}".replace("_", "-")


def _label_suffix(field: Dict[str, Any]) -> str:
    return "" if field.get("required") else '<span class="req">(optional)</span>'


def render_field(ctx: Any, form_id: str, field: Dict[str, Any]) -> str:
    ftype = field["type"]
    name = field["name"]
    fid = _fid(form_id, name)
    hint_id = _fid(form_id, name, "-hint") if field.get("hint") else None
    hint = f'<p class="hint" id="{hint_id}">{ctx.mdi(field["hint"])}</p>' if hint_id else ""
    required = bool(field.get("required"))

    if ftype in CHOICE_TYPES:
        input_type = "checkbox" if ftype == "checkboxes" else "radio"
        cls = "choices" + (" choices--3" if field.get("columns") == 3 else "")
        opts = []
        # Each option has its own id, so the error summary can link to the first one (a bare "#" would jump to the top).
        for n, opt in enumerate(field["options"], start=1):
            desc = f' {esc(opt["desc"])}' if opt.get("desc") else ""
            req_attr = " required" if (required and input_type == "radio") else ""
            opts.append(f'<label class="choice"><input type="{input_type}" id="{fid}-{n}" name="{esc(name)}" value="{esc(opt["value"])}"'
                        f'{req_attr}{attrs(aria_describedby=hint_id)}><span><b>{esc(opt["label"])}</b>{desc}</span></label>')
        data = attrs(data_field=name, data_kind=ftype, data_required=required, data_min=field.get("min"))
        return (f'<fieldset class="field"{data}><legend>{esc(field["label"])}{_label_suffix(field)}</legend>'
                f'{hint}<div class="{cls}">{"".join(opts)}</div></fieldset>')

    if ftype == "consent":
        text = ctx.s.forms["consent_texts"][field["text"]]
        data = attrs(data_field=name, data_kind="consent", data_required=required, data_msg=field.get("message"))
        return (f'<div class="field"{data}><span class="label-text vh">{esc(field.get("label", "Consent"))}</span>'
                f'<label class="consent"><input type="checkbox" id="{fid}" name="{esc(name)}" value="yes"{" required" if required else ""}>'
                f'<span>{ctx.mdi(text)}</span></label>{hint}</div>')

    common = attrs(id=fid, name=name, required=required, maxlength=field.get("max"),
                   autocomplete=field.get("autocomplete", "off" if ftype in ("text", "textarea") else None),
                   placeholder=field.get("placeholder"), aria_describedby=hint_id,
                   inputmode=field.get("inputmode"), spellcheck="false" if ftype in ("email", "url") else None)
    label = f'<label for="{fid}">{esc(field["label"])}{_label_suffix(field)}</label>'
    if ftype == "textarea":
        control = f'<textarea class="textarea"{common} rows="{field.get("rows", 6)}"></textarea>'
    elif ftype == "select":
        options = ['<option value="">Choose…</option>'] + [
            f'<option value="{esc(o["value"])}">{esc(o["label"])}</option>' for o in field["options"]]
        control = f'<select class="select"{common}>{"".join(options)}</select>'
    else:
        control = f'<input class="input" type="{esc(ftype)}"{common}>'
    return f'<div class="field"{attrs(data_field=name, data_kind=ftype)}>{label}{hint}{control}</div>'


def render_form(ctx: Any, form_id: str, *, variant: str = "card", heading: Optional[str] = None,
                heading_level: int = 2, intro: Optional[str] = None) -> str:
    form = ctx.s.forms["forms"][form_id]
    fields_html: List[str] = []
    row: List[str] = []
    privacy = form.get("privacy")
    privacy_html = ""
    if privacy:
        # How the answers are used, shown just before the consent box so it is read before agreeing.
        points = "".join(f"<li>{ctx.mdi(pt)}</li>" for pt in privacy["points"])
        privacy_html = (f'<div class="form-privacy">{icon("lock", 18)}<div><h{heading_level + 1} class="fp-title">{esc(privacy["title"])}'
                        f'</h{heading_level + 1}><ul>{points}</ul></div></div>')
    for field in form["fields"]:
        if privacy_html and field["type"] == "consent":
            if row:
                fields_html.append(f'<div class="form-row">{"".join(row)}</div>')
                row = []
            fields_html.append(privacy_html)
            privacy_html = ""
        html = render_field(ctx, form_id, field)
        if field.get("width") == "half":
            row.append(html)
            if len(row) == 2:
                fields_html.append(f'<div class="form-row">{"".join(row)}</div>')
                row = []
            continue
        if row:
            fields_html.append(f'<div class="form-row">{"".join(row)}</div>')
            row = []
        fields_html.append(html)
    if row:
        fields_html.append(f'<div class="form-row">{"".join(row)}</div>')

    honeypot = (f'<div class="hp" aria-hidden="true"><label for="{_fid(form_id, HONEYPOT)}">Leave this field empty</label>'
                f'<input id="{_fid(form_id, HONEYPOT)}" name="{HONEYPOT}" type="text" tabindex="-1" autocomplete="off"></div>')
    sender = ""
    if any(f.get("casl") for f in form["fields"]):
        sender = f'<p class="small muted">{sender_line(ctx)}</p>'
    note = ctx.mdi(form.get("privacy_note") or ctx.s.forms["privacy_note"])
    before = (f'<p class="form-eoi">{icon("info", 18)}<span>{ctx.mdi(form["before_submit"])}</span></p>'
              if form.get("before_submit") else "")
    body = (f'<form class="form" data-form="{esc(form_id)}" action="/api/forms/{esc(form_id)}" '
            f'method="post" accept-charset="utf-8">'
            f'<div class="error-summary" data-error-summary role="alert" hidden></div>'
            f'{"".join(fields_html)}{honeypot}{sender}{before}'
            f'<div class="form-footer"><button class="btn btn-primary" type="submit">{esc(form["submit"])}{icon("arrow", 16)}</button>'
            f'<p class="small muted">{note}</p></div></form>')
    if variant == "plain":
        return body
    title = heading if heading is not None else form["title"]
    intro_text = intro if intro is not None else form.get("intro", "")
    head = f"<h{heading_level}>{esc(title)}</h{heading_level}>" if title else ""
    intro_html = f'<p class="form-intro">{ctx.mdi(intro_text)}</p>' if intro_text else ""
    return f'<div class="form-card reveal" id="form-{esc(form_id)}">{head}{intro_html}{body}</div>'


def sender_line(ctx: Any) -> str:
    """CASL: a consent request identifies the sender, a mailing address and a contact method."""
    org = ctx.s.site["organisation"]
    address = org.get("mailing_address") or ""
    if not address:
        address_html = ('<span class="chip chip--draft">Launch gate: company mailing address (PO box) required here</span>'
                        if ctx.dev else "")
    else:
        address_html = esc(address.rstrip(". ")) + "."
    contact = ctx.s.site["contacts"]["general"]["email"]
    return (f'Sent by {esc(org["name"])}, {esc(org["locality"])}. {address_html} '
            f'Contact: <a href="mailto:{esc(contact)}">{esc(contact)}</a>. '
            'You can withdraw your consent at any time with the unsubscribe link in every email.')


def sender_text(site: Dict[str, Any]) -> str:
    """The sender identification as plain text, for pages the production Worker builds itself (CASL)."""
    org = site["organisation"]
    parts = [f'Sent by {org["name"]}, {org["locality"]}']
    if org.get("mailing_address"):
        parts.append(org["mailing_address"])
    parts.append(f'Contact: {site["contacts"]["general"]["email"]}')
    return ". ".join(parts) + "."


# ---------------------------------------------------------------- validation (server side)
def as_list(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v) for v in value]
    return [str(value)]


def validate(form: Dict[str, Any], data: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, str]]:
    clean: Dict[str, Any] = {}
    errors: Dict[str, str] = {}
    for field in form["fields"]:
        name, ftype = field["name"], field["type"]
        required = bool(field.get("required"))
        if ftype in CHOICE_TYPES:
            allowed = {o["value"] for o in field["options"]}
            values = [v for v in as_list(data.get(name)) if v]
            if any(v not in allowed for v in values):
                errors[name] = "Choose from the options shown."
                continue
            if ftype == "radios" and len(values) > 1:
                errors[name] = "Choose one option."
                continue
            if required and len(values) < max(1, int(field.get("min") or 0)):
                errors[name] = "A choice is required." if ftype == "radios" else "Choose at least one option."
                continue
            clean[name] = values if ftype == "checkboxes" else (values[0] if values else "")
            continue
        if ftype == "consent":
            given = str(data.get(name, "")).lower() in ("yes", "on", "true", "1")
            if required and not given:
                errors[name] = field.get("message") or "Please confirm to continue."
                continue
            clean[name] = given
            continue
        raw = data.get(name)
        if isinstance(raw, list):
            raw = raw[0] if raw else ""
        if raw is None:  # a JSON null counts as empty, never as the text "None"
            raw = ""
        value = str(raw).replace("\r\n", "\n").strip()
        if required and not value:
            errors[name] = "This field is required."
            continue
        limit = int(field.get("max") or 5000)
        if len(value.encode("utf-16-le")) // 2 > limit:  # counted as browsers and the Worker count (UTF-16 units)
            errors[name] = f"Please shorten this to {limit} characters or fewer."
            continue
        if value and ftype == "email" and not EMAIL.match(value):
            errors[name] = "Enter an email address in the format name@example.com."
            continue
        if value and ftype == "url" and not URL.match(value):
            errors[name] = "Enter a full web address, starting with https://"
            continue
        if value and ftype == "select" and value not in {o["value"] for o in field["options"]}:
            errors[name] = "Choose from the options shown."
            continue
        clean[name] = value
    return clean, errors


def spam_signals(data: Dict[str, Any]) -> List[str]:
    signals = []
    if str(data.get(HONEYPOT, "")).strip():
        signals.append("honeypot filled")
    elapsed = data.get("_elapsed")
    try:
        if elapsed is not None and float(elapsed) < 2500:
            signals.append("submitted in under 2.5 seconds")
    except (TypeError, ValueError):
        signals.append("malformed timing field")
    text = " ".join(str(v) for v in data.values() if isinstance(v, str))
    if len(re.findall(r"https?://", text)) > 5:
        signals.append("more than five links")
    return signals


def new_reference() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "EAA-" + "".join(secrets.choice(alphabet) for _ in range(6))


def schema(forms: Dict[str, Any], site: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """What the production form function needs from forms.json: the rules, field labels and the exact
    consent wording (kept with each consent as proof under CASL), plus the registry's page texts (with their
    Markdown turned into HTML here, so the Worker never renders Markdown) and the sender identification.
    Generated on every build."""
    out: Dict[str, Any] = {}
    for fid, form in forms["forms"].items():
        out[fid] = {
            "title": form["title"],
            "destination": form["destination"],
            "success": form["success"],
            "fields": [{k: f[k] for k in ("name", "type", "label", "required", "max", "min", "text", "casl", "message") if k in f}
                       | ({"options": [o["value"] for o in f["options"]]} if "options" in f else {})
                       for f in form["fields"]],
        }
    result: Dict[str, Any] = {"version": 1, "forms": out, "consent_texts": forms["consent_texts"]}
    registry = forms.get("registry")
    if registry:
        inline = markdown.Renderer().inline

        def with_html(texts: Dict[str, Any]) -> Dict[str, Any]:
            done: Dict[str, Any] = {}
            for key, value in texts.items():
                if key.startswith("_"):
                    continue
                if isinstance(value, dict):
                    done[key] = with_html(value)
                else:
                    done[key] = value
                    done[key + "_html"] = inline(value)
            return done

        result["registry"] = with_html(registry)
    if site is not None:
        result["sender"] = sender_text(site)
    return result
