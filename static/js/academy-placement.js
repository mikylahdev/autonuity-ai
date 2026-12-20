/**
 * AUTONUITY Academy: "Find my programme", the placement check (review of Dec 14, 2026; docs/25; changed in the Round 2
 * revised review of Dec 15, 2026; docs/27).
 *
 * A short, ungraded check before enrolment. It runs only in the browser: nothing is saved, sent or charged, and it
 * asks for an age range only. Its questions are new examples, written for placement, never items from a graded
 * assessment (tools/academy-tests checks that). Draft wording, waiting for the curriculum review like the lessons.
 *
 * Age and who is answering decide how the check is presented and which programme fits; the setting decides among the
 * adult programmes. The answers decide only where to begin: each question looks at one skill (checking claims,
 * privacy, permissions or oversight, plus the basics), and the first activity is the programme's activity for the first
 * of those skills the learner didn't show (content/academy/placement.json). Showing none of them means the guided
 * introduction; showing all four means the advanced challenge. These are provisional rules, not validated cut scores:
 * they need a learner pilot. Every required lesson still counts toward the certificate, whatever the start.
 *
 * The order of each question's answers is shuffled once per attempt (stable through Back); answers are scored by the
 * option's own id, never by its position. "I'm not sure" always comes last.
 *
 * This file has no DOM and no network code, so the tests run it in Node.
 */

export const AGES = [
  { id: "4-7", label: "4 to 7", art: ["kid-a"], minor: true },
  { id: "8-12", label: "8 to 12", art: ["kid-c"], minor: true },
  { id: "13-17", label: "13 to 17", art: ["kid-b"], minor: true },
  { id: "18-24", label: "18 to 24", art: ["laptop"], minor: false },
  { id: "25-64", label: "25 to 64", art: ["adult"], minor: false },
  { id: "65+", label: "65 or older", art: ["elder"], minor: false },
];

export const HELPERS = [
  { id: "self", label: "The learner, on their own", art: ["hand"] },
  { id: "together", label: "The learner, with an adult beside them", art: ["family"] },
  { id: "for", label: "An adult choosing for the learner", art: ["adult"] },
];

/** For adults only: the three adult programmes are three settings, open to any adult. */
export const SETTINGS = [
  { id: "study", label: "Study: college, university or training", art: ["school"] },
  { id: "work", label: "Work: a job, a team or an organization", art: ["building"] },
  { id: "everyday", label: "Everyday life: services, money, family and home", art: ["home"] },
  { id: "unsure", label: "I’m not sure", art: ["ask"] },
];

export const UNSURE = { id: "unsure", text: "I’m not sure", art: ["ask"] };

/** The four skills the check looks at, in the order the first activity is chosen (content/academy/placement.json). */
export const SKILLS = [
  { id: "verification", label: "Checking claims" },
  { id: "privacy", label: "Privacy" },
  { id: "permissions", label: "Permissions" },
  { id: "oversight", label: "Oversight" },
];
const SKILL_IDS = SKILLS.map((x) => x.id);

/**
 * Two short sets. Each question looks at one skill (or the basics) and says, in `shown`, what a learner who chose its
 * strong answer did. Each option is "strong" or not; "I'm not sure" is always offered and never counts against anyone.
 * The order written here doesn't matter: the page shuffles it (orderOptions).
 */
export const QUESTIONS = {
  young: [
    { id: "y-mistake", topic: "mistaken outputs", skill: "basics", art: ["nova-oops"],
      shown: "You knew a helper can get things wrong.",
      prompt: "A talking helper says that a spider has six legs. Could the helper be wrong?",
      options: [
        { id: "always-right", text: "No. A helper is always right.", art: ["thumbs-up"], strong: false },
        { id: "can-be-wrong", text: "Yes. Helpers can get things wrong, so we can check.", art: ["check"], strong: true },
      ] },
    { id: "y-check", topic: "verification", skill: "verification", art: ["book"],
      shown: "You knew how to check what a helper says.",
      prompt: "A helper app says that the moon is made of cheese. How could you find out?",
      options: [
        { id: "book", text: "Look in a book, or ask a grown-up I trust.", art: ["book"], strong: true },
        { id: "same-app", text: "Ask the same app again until it agrees.", art: ["phone"], strong: false },
      ] },
    { id: "y-private", topic: "personal information", skill: "privacy", art: ["lock"],
      shown: "You kept your name and your school private.",
      prompt: "A game asks for your full name and your school before you can play. What do you do?",
      options: [
        { id: "type", text: "Type them in, so I can play.", art: ["laptop"], strong: false },
        { id: "stop-ask", text: "Stop and ask a grown-up first.", art: ["stop"], strong: true },
      ] },
    { id: "y-ask", topic: "permissions", skill: "permissions", art: ["camera"],
      shown: "You knew to ask before a photo is shared.",
      prompt: "Your friend is making a funny face. A helper app wants to share a photo of it with everyone. What should happen first?",
      options: [
        { id: "ask-first", text: "Ask my friend, and a grown-up, before anything is shared.", art: ["ask"], strong: true },
        { id: "share", text: "Share it. It’s funny!", art: ["photo"], strong: false },
      ] },
    { id: "y-stop", topic: "human oversight", skill: "oversight", art: ["warning"],
      shown: "You knew to stop and ask a trusted grown-up.",
      prompt: "A helper on a tablet says, “Press the big button to win a prize!” You don’t know what the button does. What do you do?",
      options: [
        { id: "press", text: "Press it quickly, before the prize goes away.", art: ["gift"], strong: false },
        { id: "stop", text: "Stop, and ask a trusted grown-up what it does.", art: ["stop"], strong: true },
      ] },
  ],
  older: [
    { id: "o-what", topic: "what AI does", skill: "basics", art: ["nova"],
      shown: "You know how a chatbot produces its answers.",
      prompt: "A chatbot writes a confident answer to a question it has never seen before. What is it doing?",
      options: [
        { id: "database", text: "Looking up the one correct answer in a database", art: ["folder"], strong: false },
        { id: "patterns", text: "Producing likely words from patterns in what it was trained on", art: ["chart"], strong: true },
        { id: "thinking", text: "Thinking it through the way a person does", art: ["heart"], strong: false },
      ] },
    { id: "o-mistake", topic: "mistaken outputs", skill: "verification", art: ["warning"],
      shown: "You spotted the false claim.",
      prompt: "An AI summary of a long report gives a figure that you can’t find anywhere in the report. What is the best next step?",
      options: [
        { id: "use-it", text: "Use it: summaries are usually right", art: ["thumbs-up"], strong: false },
        { id: "rewrite", text: "Ask the AI to rewrite the summary until the figure looks right", art: ["gear"], strong: false },
        { id: "unconfirmed", text: "Treat the figure as unconfirmed, and check the report or ask its author", art: ["check"], strong: true },
      ] },
    { id: "o-private", topic: "personal information", skill: "privacy", art: ["lock"],
      shown: "You asked why an app wanted your contacts.",
      prompt: "A photo app offers better filters if you let it read your contacts. What matters most before you agree?",
      options: [
        { id: "filters", text: "How good the new filters look", art: ["camera"], strong: false },
        { id: "why", text: "Why it needs the contacts at all, and what it will do with them", art: ["eye"], strong: true },
        { id: "friends", text: "Whether my friends already use it", art: ["team"], strong: false },
      ] },
    { id: "o-verify", topic: "verification", skill: "verification", art: ["message"],
      shown: "You spotted the false claim.",
      prompt: "A text message says it’s from your bank and asks you to reply with a code to stop a payment. What do you do?",
      options: [
        { id: "reply-code", text: "Reply with the code quickly, before the payment goes through", art: ["clock"], strong: false },
        { id: "reply-ask", text: "Reply to ask whether the message is real", art: ["message"], strong: false },
        { id: "own-channel", text: "Contact the bank through its own app or the number on my card, not through the message", art: ["card"], strong: true },
      ] },
    { id: "o-permissions", topic: "permissions", skill: "permissions", art: ["key"],
      shown: "You kept the assistant’s emails waiting for your approval.",
      prompt: "An AI assistant that books meetings asks for permission to send email in your name. Which setting is most sensible?",
      options: [
        { id: "anything", text: "It sends anything it decides to, to save time", art: ["mail"], strong: false },
        { id: "approve-each", text: "It drafts the emails, and sends each one only after I approve it", art: ["check"], strong: true },
        { id: "password", text: "It gets my password, so that it never has to ask", art: ["password"], strong: false },
      ] },
    { id: "o-oversight", topic: "human oversight", skill: "oversight", art: ["scale"],
      shown: "You kept a person responsible for the decision.",
      prompt: "An AI tool ranks people who applied for a job. Who should make the final decision?",
      options: [
        { id: "tool", text: "The tool, because it treats everyone the same way", art: ["robot-arm"], strong: false },
        { id: "first-look", text: "Whoever on the team looks at it first", art: ["clock"], strong: false },
        { id: "person", text: "A person who can check the ranking and answers for the outcome", art: ["adult"], strong: true },
      ] },
  ],
};

/** A fresh number for one attempt: each attempt shuffles the answers differently. */
export function newSeed() {
  const c = globalThis.crypto;
  if (c && c.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 4294967296);
}

function hashOf(text, seed) {
  let x = (2166136261 ^ seed) >>> 0;
  for (const ch of text) x = Math.imul(x ^ ch.codePointAt(0), 16777619) >>> 0;
  return x;
}

function randomFrom(a) {
  let n = a >>> 0;
  return () => {
    n = (n + 0x6D2B79F5) >>> 0;
    let t = n;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The question's answers in this attempt's order: the same every time it's drawn (Back included), "I'm not sure" last. */
export function orderOptions(q, seed) {
  const next = randomFrom(hashOf(q.id, seed));
  const out = [...q.options];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return [...out, UNSURE];
}

export const ADULT_PROGRAMMES = ["foundations", "professional", "senior"];
export const CHILD_PROGRAMMES = ["kids", "junior", "youth"];

const BY_SETTING = { study: "foundations", work: "professional", everyday: "senior" };
const SETTING_PHRASE = {
  foundations: "practises decisions about AI in study and on campus",
  professional: "practises decisions about AI at work",
  senior: "practises decisions about AI in everyday life, such as services, money and family",
};

export function ageOf(id) {
  return AGES.find((a) => a.id === id) || null;
}

/** Which question set an age answers: the young set up to 12, the other from 13. */
export function questionSet(age) {
  return age === "4-7" || age === "8-12" ? "young" : "older";
}

/**
 * What the answers show, skill by skill: "shown" (every question on it answered with its strong option), "unsure" (every
 * one answered "I'm not sure" or skipped) or "practise". Scored by the option's id, never its position.
 */
export function profile(answers, set) {
  const out = {};
  for (const skill of [...SKILL_IDS, "basics"]) {
    const qs = QUESTIONS[set].filter((q) => q.skill === skill);
    if (!qs.length) continue;
    const pick = (q) => (answers && answers[q.id]) || "";
    const strong = qs.filter((q) => q.options.some((o) => o.id === pick(q) && o.strong)).length;
    const unsure = qs.filter((q) => !pick(q) || pick(q) === UNSURE.id).length;
    out[skill] = strong === qs.length ? "shown" : unsure === qs.length ? "unsure" : "practise";
  }
  return out;
}

/** Which start fits: "intro" when no skill was shown, "challenge" when all four were, else the first skill not shown. */
export function startKind(skills) {
  const shown = SKILL_IDS.filter((s) => skills[s] === "shown");
  if (!shown.length) return "intro";
  if (shown.length === SKILL_IDS.length) return "challenge";
  return SKILL_IDS.find((s) => skills[s] !== "shown");
}

/** "new", "some" or "experienced", from the start: no skill shown, some, or all four. */
export function level(answers, set) {
  const k = startKind(profile(answers, set));
  return k === "intro" ? "new" : k === "challenge" ? "experienced" : "some";
}

function quoted(t) {
  return `\u201C${t}\u201D`;
}

/** The first activity, in one short paragraph: what to start with, what the learner showed, and what it practises. */
export function startSentence(kind, start, skills, set) {
  const name = start.name || "the first activity";
  if (kind === "intro") {
    const allUnsure = SKILL_IDS.every((s) => !skills[s] || skills[s] === "unsure");
    return `${allUnsure ? "\u201CI\u2019m not sure\u201D is a good answer. " : ""}Start with ${name}, ${quoted(start.title)}. `
      + "It explains each idea, then walks through an example before you try it yourself.";
  }
  if (kind === "challenge") {
    return `Start with ${name}, ${quoted(start.title)}. You showed all four skills in the check. Now practise ${start.practise}.`;
  }
  const first = SKILL_IDS.find((s) => skills[s] === "shown");
  const q = QUESTIONS[set].find((x) => x.skill === first);
  return `Start with ${name}. ${q ? q.shown : ""} Now practise ${start.practise}.`.replace(/\s+/g, " ");
}

/**
 * The suggestion. `programmes` maps an id to { title, audience, minor, first, primer, starts, needs }, as the page's
 * #ac-index gives it. `programme` (optional) keeps the check to one programme, as a learner who already holds a place
 * asks it. Returns the programme, others that fit, the level, the skills, the first activity and its sentences.
 */
export function recommend({ age, setting = "unsure", answers = {}, programme = null }, programmes) {
  const a = ageOf(age);
  if (!a) throw new Error(`unknown age range: ${age}`);
  const set = questionSet(age);
  const skills = profile(answers, set);
  const kind = startKind(skills);
  const lvl = kind === "intro" ? "new" : kind === "challenge" ? "experienced" : "some";
  let pick;
  let also = [];
  if (age === "4-7") {
    pick = "kids";
    if (lvl === "experienced") also = ["junior"];
  } else if (age === "8-12") {
    pick = "junior";
    if (lvl === "experienced") also = ["youth"];
  } else if (age === "13-17") {
    pick = "youth";
    if (lvl === "experienced") also = ["foundations"];
  } else {
    // An adult: the setting decides, and when it's open, age gives a first guess that experience can change.
    pick = BY_SETTING[setting]
      || (age === "18-24" ? "foundations" : age === "25-64" ? "professional" : lvl === "experienced" ? "professional" : "senior");
    also = ADULT_PROGRAMMES.filter((id) => id !== pick);
    // The more demanding setting first for an experienced learner; the gentler first for someone new.
    const order = lvl === "experienced" ? ["professional", "foundations", "senior"] : ["senior", "foundations", "professional"];
    also.sort((x, y) => order.indexOf(x) - order.indexOf(y));
  }
  if (programme && programmes[programme]) {
    pick = programme;
    also = [];
  }
  also = also.filter((id) => programmes[id] && id !== pick);
  const p = programmes[pick];
  if (!p) throw new Error(`no programme ${pick}`);
  const starts = p.starts || {};
  const first = starts[kind] || starts.intro || { unit: null, title: (p.first || {}).title || "the first lesson",
    minutes: (p.first || {}).minutes || null, module: 1, kind: "lesson", name: "the guided introduction", practise: "" };
  const needs = p.needs || {};
  const remains = needs.lessons
    ? `Before your certificate, you\u2019ll still complete the required lessons: all ${needs.lessons} lessons, all ${needs.practice} practice activities and the final check.`
    : "Before your certificate, you\u2019ll still complete the required lessons.";
  return {
    programme: pick, also, level: lvl, set, minor: a.minor, skills, kind,
    first: { ...first, primer: kind === "intro" && Boolean(p.primer) },
    text: startSentence(kind, first, skills, set),
    remains,
    reason: reasonFor(pick, p, lvl, also.length ? programmes[also[0]] : null, a.minor),
    basics: skills.basics !== "shown",
  };
}

/** One sentence: why this programme. */
function reasonFor(id, p, lvl, next, minor) {
  const opening = CHILD_PROGRAMMES.includes(id)
    ? `${p.title} is written for ${lower(p.audience)}${id === "kids" ? ", with pictures, stories and a grown-up beside the learner" : ""}`
    : `${p.title} ${SETTING_PHRASE[id]}${id === "senior" ? ", and it is open to every adult" : ""}`;
  const tail = lvl === "new" ? ", starting from the very beginning"
    : lvl === "some" ? ", building on what the learner already knows"
      : next && minor ? `, and ${next.title} is there for more challenge`
        : ", and its practice tasks will still stretch an experienced learner";
  return `${opening}${tail}.`;
}

function lower(s) {
  return String(s || "").replace(/^Ages/, "ages");
}
