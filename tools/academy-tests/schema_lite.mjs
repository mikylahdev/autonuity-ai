/**
 * A small JSON Schema checker for the shared contracts in docs/contracts/: only the keywords those schemas use
 * (type, const, enum, required, properties, additionalProperties: false, pattern, minLength, maxLength, minimum,
 * maximum, items, minItems, maxItems, uniqueItems, and the formats date, date-time and email). Anything else in a
 * schema is reported, so a contract can't quietly rely on a keyword this checker ignores.
 *
 *   import { check } from "./schema_lite.mjs";
 *   const problems = check(schema, value);   // [] when the value fits
 */
const KNOWN = new Set(["$schema", "$id", "title", "description", "type", "const", "enum", "required", "properties",
  "additionalProperties", "pattern", "minLength", "maxLength", "minimum", "maximum", "items", "minItems", "maxItems",
  "uniqueItems", "format"]);
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function fits(type, v) {
  const t = typeOf(v);
  return type === t || (type === "number" && t === "integer");
}

export function check(schema, value, at = "$") {
  const out = [];
  for (const key of Object.keys(schema)) if (!KNOWN.has(key)) out.push(`${at}: the schema uses "${key}", which this checker doesn't know`);
  if (schema.type && !fits(schema.type, value)) return [...out, `${at}: should be ${schema.type}, is ${typeOf(value)}`];
  if ("const" in schema && JSON.stringify(schema.const) !== JSON.stringify(value)) out.push(`${at}: should be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((x) => JSON.stringify(x) === JSON.stringify(value))) out.push(`${at}: not one of the allowed values`);
  if (typeof value === "string") {
    if (schema.minLength !== undefined && [...value].length < schema.minLength) out.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && [...value].length > schema.maxLength) out.push(`${at}: longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) out.push(`${at}: doesn't match ${schema.pattern}`);
    if (schema.format === "date-time" && (Number.isNaN(Date.parse(value)) || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(value))) out.push(`${at}: not a date-time`);
    if (schema.format === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value)) out.push(`${at}: not a date`);
    if (schema.format === "email" && !EMAIL.test(value)) out.push(`${at}: not an email address`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${at}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${at}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${at}: fewer than ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${at}: more than ${schema.maxItems} items`);
    if (schema.uniqueItems && new Set(value.map((x) => JSON.stringify(x))).size !== value.length) out.push(`${at}: items repeat`);
    if (schema.items) value.forEach((x, i) => out.push(...check(schema.items, x, `${at}[${i}]`)));
  }
  if (typeOf(value) === "object") {
    for (const name of schema.required || []) if (!(name in value)) out.push(`${at}: missing ${name}`);
    const props = schema.properties || {};
    for (const [name, v] of Object.entries(value)) {
      if (name in props) out.push(...check(props[name], v, `${at}.${name}`));
      else if (schema.additionalProperties === false) out.push(`${at}: unexpected field ${name}`);
    }
  }
  return out;
}
