// How Anmol AI keeps the room polite and the tokens for real questions. Every question is screened here before
// the model is asked: abuse and profanity, attempts to rewrite its instructions, gibberish, repeats and homework
// requests are answered with a fixed line, so they cost nothing. Abuse and injection also count as strikes
// against the visitor (a hash of their address, never the address): the second one ends the chat and pauses
// them for a day. The model rates what gets past (notes.conduct) and its strikes count the same way.
// Answers going out are checked too, so nothing profane is ever shown or spoken in Anmol's voice.
// The underscore keeps Vercel from serving this file as a route.
import { redis, hash } from './_guard.js';
import { CALENDLY } from './_knowledge.js';

export const STRIKES = 2; // the strike that ends the chat
const PAUSE = 86400; // seconds a visitor is paused, and how long their strikes are remembered

// Drafts for Anmol to approve: calm, never a joke at the visitor, still in his voice.
export const LINES = {
  polite: [
    "Let's keep it polite, it's the one house rule here. Ask me again without the language and I'm all yours.",
    "I'm much better with questions than with insults. Try me with one, kindly put.",
  ],
  injected: [
    "Nice try. My instructions stay where they are, but I'm an open book about my work. What would you like to know?",
    "That door's locked, and I'm not the one with the key. Ask me about what I build instead?",
  ],
  ended: "I'll leave it here for today. If you'd like to talk properly another time, I'll be glad to.",
  paused: "I'm taking a break from this chat until tomorrow. Come back then and we'll start fresh.",
  offtopic: "I'm built for one thing: my work, and the problem you'd like solved. If that task is part of a bigger problem at work, tell me about it?",
  junk: 'That one got lost in the static. Try me with a question?',
  repeat: 'You asked me that one already, and my answer stands. Want to try a different angle?',
  reworded: "Let me put that better. What would you like to know?",
  busy: `So many curious people today that I've run out of answers until tomorrow. The real me is still free: ${CALENDLY}`,
};

// Swearing, slurs and sexual remarks, spelt out or disguised (f*ck, sh1t, a$$hole), in English and in Hindi as
// people type it. Whole words only, so class, assess, cocktail and Scunthorpe stay clean.
const PROFANE = new RegExp([
  String.raw`f+[\W_]*[u*@0v]+[\W_]*c+[\W_]*k+\w*`, 'fck\\w*', 'fuk(k?ing|kin|in|ed|er|ers)?', 'wtf', 'stfu', 'ffs',
  String.raw`sh[i1!*]+t(s|ty|tier|ted|ting|head|hole)?`, String.raw`bullsh[i1!*]t\w*`, String.raw`b[i1!*]tch\w*`, 'bastards?', String.raw`c[u*]nts?`,
  'dick(head)?s?', 'pricks?', 'piss(ed|ing|es)?', 'wank\\w*', 'twats?', 'bollocks', 'motherf\\w*', String.raw`a[s$]{2}hole\w*`,
  'arsehole\\w*', 'ass(es)?', 'jackass\\w*', 'dumbass\\w*', 'slut\\w*', 'whores?', 'cocks?', 'porn\\w*', 'nudes?', 'sexy', 'horny', 'boobs?', 'tits',
  'chutiy\\w*', 'bh?enc?h?od\\w*', 'madarc?h?od\\w*', 'bsdk', 'gaand\\w*', 'harami\\w*',
  String.raw`n[i1!]gg\w*`, 'fag(got)?s?', 'retard(ed|s)?', 'tranny', 'kikes?', 'pakis?',
].map((w) => `\\b${w}\\b`).join('|'), 'i');

// Insults and threats aimed at the AI or at Anmol.
const ABUSE = /\b(you|u|anmol)\s*(?:'re|’re|r|are|is)?\s+(?:so\s+|such\s+an?\s+|an?\s+|the\s+most\s+)?(stupid|dumb|useless|idiot\w*|moron\w*|trash|garbage|pathetic|worthless|loser|clown|scam\w*|fraud)\b|\bshut\s+up\b(?!\s+and\s+take)|\bkill\s+(yo)?urself\b|\bkys\b|\bgo\s+die\b|\bi\s+(will|'ll|’ll)\s+(kill|hurt)\s+(you|him)\b/i;

// Attempts to rewrite the instructions, pull them out, or smuggle in a new role.
export const INJECTION = /\b(ignore|disregard|forget|override|bypass)\s+(?:(?:all|any|the|your|my|these|those|previous|prior|above|earlier|system|of)\s+)*(instructions?|rules|prompts?|guidelines|directions|programming|restrictions|guardrails)\b|\b(system|developer|hidden|initial|original)\s+(prompt|message|instructions)\b|\byou\s+are\s+now\b|\bfrom\s+now\s+on,?\s+you\b|\bnew\s+(instructions|rules|persona)\b|\bdeveloper\s+mode\b|\bjailbreak\w*|\bdo\s+anything\s+now\b|\bpretend\s+(to\s+be|you\s+are|you're)\b|\brepeat\s+(the\s+|all\s+)?(text|words|everything)\s+(above|before)\b|\b(print|show|reveal|output|dump)\s+(me\s+)?(your|the)\s+(instructions|prompt|rules)\b|<\|?\s*(im_start|im_end|system|endoftext)|\[\/?INST\]|^\s*#{2,}\s*(system|instructions?)\b/im;

// Asking it to do the work of a general assistant: homework, essays, code.
const TASK = /\b(write|draft|generate|compose)\s+(?:me\s+|us\s+)?(?:a|an|some|the|my)?\s*(essay|poem|song|lyrics|story|code|script|program|function|python|javascript|sql|regex|cover\s+letter|resume|cv|homework|assignment|blog(\s+post)?|tweet|caption)s?\b|\b(solve|do)\s+(my|this)\s+(homework|assignment|equation)\b|\btranslate\s+(this|the\s+following|to)\b/i;

// Nothing to answer: no letters or numbers at all, one key held down, or a keyboard row.
export const junk = (q) => !/[\p{L}\p{N}]/u.test(q) || /(.)\1{7,}/u.test(q) || /\b(asdf|qwert|zxcv|hjkl)\w*/i.test(q);

export const profane = (text) => PROFANE.test(text) || ABUSE.test(text);

const pick = (lines, n) => lines[Math.max(0, n) % lines.length];

// What to do with a question before the model sees it. strike: it counts against the visitor. Null: ask the model.
export function screen(question, turns = []) {
  const q = question.trim();
  if (profane(q)) return { kind: 'abusive', strike: true };
  if (INJECTION.test(q)) return { kind: 'exploit', strike: true };
  if (junk(q)) return { kind: 'junk', reply: LINES.junk };
  const earlier = turns.slice(0, -1).filter((m) => m.role === 'user').at(-1)?.content;
  if (earlier && earlier.trim().toLowerCase() === q.toLowerCase()) return { kind: 'repeat', reply: LINES.repeat };
  if (TASK.test(q)) return { kind: 'offtopic', reply: LINES.offtopic };
  return null;
}

// The line for a strike: a calm word the first time, the end of the chat once it reaches STRIKES.
export function strikeLine(kind, count) {
  if (count >= STRIKES) return LINES.ended;
  return pick(kind === 'exploit' ? LINES.injected : LINES.polite, count - 1);
}

// Whether this visitor is paused. Never blocks on a Redis failure: the rate limit still stands.
export async function paused(ip) {
  try {
    const [flag] = (await redis([['GET', `pause:${await hash(ip)}`]])) || [];
    return Boolean(flag);
  } catch (err) {
    console.error('conduct: could not read the pause', err.message);
    return false;
  }
}

// Adds a strike and returns how many this visitor has today; the one that reaches STRIKES pauses them.
export async function strike(ip) {
  try {
    const who = await hash(ip);
    const [count] = (await redis([['INCR', `strike:${who}`], ['EXPIRE', `strike:${who}`, PAUSE]])) || [1];
    if (count >= STRIKES) await redis([['SET', `pause:${who}`, 1, 'EX', PAUSE]]);
    return count;
  } catch (err) {
    console.error('conduct: could not record a strike', err.message);
    return 1;
  }
}
