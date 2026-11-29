// Reads an ordinary chat message and works out whether it's a run, job, lift or dinner question.
// Rule-based for now (fast, free, works offline); an AI step can replace this later.

import type { Person } from './types';

export const SHOP_ALIASES: [RegExp, string][] = [
  [/\b(maccas|mc ?donald'?s|mcdonalds)\b/i, 'Maccas'],
  [/\b(gyg|guzman( y gomez)?)\b/i, 'GYG'],
  [/\bkfc\b/i, 'KFC'],
  [/\bcoles\b/i, 'Coles'],
  [/\b(woolies|woolworths)\b/i, 'Woolies'],
  [/\biga\b/i, 'IGA'],
  [/\bdan ?murphy'?s\b|\bbottle ?(shop|o)\b/i, "Dan Murphy's"],
  [/\baldi\b/i, 'Aldi'],
  [/\bsubway\b/i, 'Subway'],
  [/\bhungry ?jack'?s?\b/i, "Hungry Jack's"],
  [/\b(domino'?s|dominoe?s|dom'?s)\b/i, "Domino's"],
  [/\b(squeaky wheel)\b/i, 'Squeaky Wheel'],
  // Food types (a saved place can be picked on the run)
  [/\bthai\b/i, 'Thai'],
  [/\b(indian|curry|curries)\b/i, 'Indian'],
  [/\bchinese\b/i, 'Chinese'],
  [/\bpizzas?\b/i, 'Pizza'],
  [/\bsushi\b/i, 'Sushi'],
  [/\bjapanese\b/i, 'Japanese'],
  [/\b(vietnamese|pho|banh mi)\b/i, 'Vietnamese'],
  [/\bkorean\b/i, 'Korean'],
  [/\bburgers?\b/i, 'Burgers'],
  [/\bfish (and|n|&) chips\b/i, 'Fish and chips'],
  [/\b(kebabs?|hsp|snack pack)\b/i, 'Kebabs'],
  [/\bmexican\b/i, 'Mexican'],
];

export interface PlaceRef {
  id: string;
  name: string;
  cuisine: string;
  aliases?: string[];
}

/** The first shop, food type or saved place mentioned in the text. */
export function findShopAt(text: string, places: PlaceRef[] = []): { shop: string; placeId?: string; index: number; end: number } | null {
  let best: { shop: string; placeId?: string; index: number; end: number } | null = null;
  const consider = (re: RegExp, shop: string, placeId?: string) => {
    const m = re.exec(text);
    if (m && (!best || m.index < best.index || (m.index === best.index && placeId))) best = { shop, placeId, index: m.index, end: m.index + m[0].length };
  };
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Longest names first, so "Otter Thai" wins over "Thai".
  for (const p of places) for (const n of [p.name, ...(p.aliases ?? [])].sort((a, b) => b.length - a.length)) consider(new RegExp(`\\b${esc(n)}\\b`, 'i'), p.name, p.id);
  for (const [re, name] of SHOP_ALIASES) consider(new RegExp(re.source, 'i'), name);
  return best;
}

export function findShop(text: string, places: PlaceRef[] = []): string | null {
  return findShopAt(text, places)?.shop ?? null;
}

const SUPERMARKET_NAMES = ['Coles', 'Woolies', 'IGA', 'Aldi'];

/** Split "toilet paper and tiny teddies, milk" into items. */
export function splitItems(text: string): string[] {
  return text
    .replace(/[.!?]+$/, '')
    .split(/\s*(?:,|\band\b|&|\+)\s*/i)
    .map((x) => x.replace(/^(?:also |please |pls |some |more |a few |a |an )+/i, '').replace(/\s+(?:please|pls|thanks)$/i, '').trim())
    .filter((x) => x.length > 1 && x.length < 60)
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1));
}

/** "Next time someone's at Coles get toilet paper", "add milk to the Coles list", "we need bread". */
export function detectList(text: string): { shop: string; items: string[] } | null {
  const t = text.trim();
  const at = findShopAt(t);
  const supermarket = at && SUPERMARKET_NAMES.includes(at.shop) ? at.shop : null;
  let m = t.match(/\badd (.+?) to the (?:(\w[\w' ]*?) )?(?:shopping )?list\b/i);
  if (m) {
    const items = splitItems(m[1]);
    const named = m[2] ? findShop(m[2]) : null;
    return items.length ? { shop: named && SUPERMARKET_NAMES.includes(named) ? named : 'Groceries', items } : null;
  }
  if (/\bnext time\b/i.test(t) && supermarket && at) {
    let rest = t.slice(at.end).replace(/^['’]?s?\b/, '');
    rest = rest.replace(/^[\s,.:;-]*(?:can (?:you|someone|u|anyone) )?(?:please |pls )?(?:get|grab|pick up|buy|grab us|get us)?\s*(?:some |more )?/i, '');
    const items = splitItems(rest);
    return items.length ? { shop: supermarket, items } : null;
  }
  m = t.match(/^(coles|woolies|woolworths|iga|aldi|shopping) list[:,-]?\s+(.+)$/i);
  if (m) {
    const items = splitItems(m[2]);
    const named = findShop(m[1]);
    return items.length ? { shop: named && SUPERMARKET_NAMES.includes(named) ? named : 'Groceries', items } : null;
  }
  m = t.match(/^(?:we(?:'?re| are) (?:out of|low on|running low on)|we need (?!to\b)(?:more |some )?|need more |out of )(.+)$/i);
  if (m && !/\?$/.test(t) && !/\b(lift|ride|pick|help|someone|anyone|talk|chat|money|cash|time|hand|break|holiday|plan)\b/i.test(t)) {
    const items = splitItems(m[1].replace(/\s+(?:from|at) (coles|woolies|woolworths|iga|aldi)\b.*$/i, ''));
    return items.length && items.length <= 8 ? { shop: supermarket ?? 'Groceries', items } : null;
  }
  return null;
}

export type Intent =
  | { kind: 'run'; shop: string; placeId?: string }
  | { kind: 'list'; shop: string; items: string[] }
  | { kind: 'job'; title: string; assignee?: string }
  | { kind: 'lift'; title: string; who?: string }
  | { kind: 'dinner' }
  | { kind: 'stop'; shop: string }
  | null;

const JOB_PATTERNS = [
  /\b(bring|get|take|hang|put)\b.{0,25}\b(washing|clothes|bins?|rubbish|recycling|cans)\b/i,
  /\b(washing|bins?|rubbish|recycling)\b.{0,15}\b(in|out)\b/i,
  /\bclean\b.{0,20}\b(kitchen|bathroom|room|up|car)\b/i,
  /\b(dishwasher|dishes|vacuum|hoover|mow|walk the dog|feed the (dog|cat))\b/i,
  /\bkitchen duty\b/i,
];

function tidy(text: string) {
  let t = text.trim().replace(/\s+/g, ' ');
  t = t.replace(/^(can|could) (someone|somebody|anyone|you)( please)? /i, '');
  t = t.replace(/^(please|pls) /i, '');
  t = t.replace(/(,? ?(please|pls|thanks|thank you))?[.!?]*$/i, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Who the message is addressed to, if it starts with a family member's name ("Lewis, bins"). */
function addressee(text: string, people: Person[]): Person | undefined {
  const first = text.trim().split(/[\s,:]+/)[0]?.toLowerCase();
  return people.find((p) => p.name.toLowerCase() === first);
}

export function detect(text: string, people: Person[], opts: { runOpen: boolean; places?: PlaceRef[]; runCovers?: string[] }): Intent {
  const t = text.trim();
  if (!t || /https?:\/\//i.test(t)) return null;
  const list = detectList(t);
  if (list) return { kind: 'list', ...list };
  const found = findShopAt(t, opts.places);
  const shop = found?.shop ?? null;
  const placeId = found?.placeId;

  // "Going to GYG", "heading to coles", "I'll grab maccas", "getting KFC"
  if (shop && /\b(going|heading|off|popping|driving|stopping|grabbing|getting|i'?ll grab|i'?ll get|doing a|at)\b/i.test(t) && !/\b(can i|could i|can you|can u)\b/i.test(t)) {
    return { kind: 'run', shop, placeId };
  }
  // "Send me your Thai orders", "Who wants pizza?", "Ordering Thai from Chilli Basil"
  if (shop && !opts.runOpen && /\b(orders?|who wants|anyone want|does anyone want|what does everyone want|ordering|order from)\b/i.test(t)) {
    return { kind: 'run', shop, placeId };
  }
  // "Getting dinner, what does everyone want?" (no shop named yet)
  if (/\b(getting|grabbing|picking up|ordering)\b.{0,15}\b(dinner|takeaway|food|lunch)\b/i.test(t) && /\b(want|anyone|everyone|orders?)\b/i.test(t)) {
    return { kind: 'run', shop: 'Takeaway' };
  }
  // "Can I have KFC?" while a run is open = ask for another stop
  // Already covered by the open run ("I want pad thai" on a Thai run) = an order, not a new stop.
  if (shop && opts.runOpen && opts.runCovers?.some((x) => x.toLowerCase() === shop.toLowerCase())) return null;
  if (shop && opts.runOpen && /\b(can i|could i|can you|can u|also|and|i want|i'?d like|i'?ll have|i feel like)\b/i.test(t)) {
    return { kind: 'stop', shop };
  }
  if (/\bwho'?s (home|in) (for|tonight)|\bhome for dinner\b|\bwhat (should we|do (you|we) want|does everyone want) (have |to have )?for dinner\b|\bwhat'?s for dinner\b/i.test(t)) {
    return { kind: 'dinner' };
  }
  const lift = t.match(/\bpick (?:up )?(\w+)(?: up)?\b|\b(?:drop|take) (\w+) (?:off|to)\b|\b(?:can someone|can anyone)\b.{0,15}\b(?:pick me up|give me a lift|get me)\b/i);
  if (lift) {
    const name = (lift[1] || lift[2] || '').toLowerCase();
    const who = people.find((p) => p.name.toLowerCase() === name)?.name ?? (/\bme\b/i.test(t) ? undefined : undefined);
    return { kind: 'lift', title: tidy(t), who };
  }
  if (JOB_PATTERNS.some((re) => re.test(t))) {
    const to = addressee(t, people);
    return { kind: 'job', title: tidy(to ? t.replace(new RegExp(`^${to.name}[\\s,:]*`, 'i'), '') : t), assignee: to?.id };
  }
  return null;
}

export function detectLink(text: string): { url: string; platform: 'instagram' | 'tiktok' | 'youtube' | 'web' } | null {
  const m = text.match(/https?:\/\/\S+/i);
  if (!m) return null;
  const url = m[0].replace(/[),.]+$/, '');
  if (/instagram\.com/i.test(url)) return { url, platform: 'instagram' };
  if (/tiktok\.com/i.test(url)) return { url, platform: 'tiktok' };
  if (/(youtube\.com|youtu\.be)/i.test(url)) return { url, platform: 'youtube' };
  return { url, platform: 'web' };
}

/** Normalise a sent message so repeats ("Bins out!", "bins out") count as the same phrase. */
export const phraseKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);

/** Probably a shopping list but not certain ("can someone grab milk and bread", "milk, bread, eggs").
 *  Shout offers "Add to the shopping list?" instead of adding it automatically. */
export function maybeList(text: string, people: { name: string }[] = []): { shop: string; items: string[] } | null {
  const t = text.trim();
  if (!t || t.length > 140 || /https?:\/\//i.test(t)) return null;
  if (detectList(t)) return null;
  const names = people.map((p) => p.name.toLowerCase());
  const mentionsPerson = (x: string) => names.some((n) => n && new RegExp(`\\b${n}\\b`, 'i').test(x)) || /\b(me|us|him|her|them|the kids?|the boys?)\b/i.test(x);
  const at = findShopAt(t);
  const shop = at && SUPERMARKET_NAMES.includes(at.shop) ? at.shop : 'Groceries';
  const clean = (x: string) => x.replace(/\s+(?:from|at|on the way home|on your way home|on the way back|when you'?re out|if you can|please|pls|thanks)\b.*$/i, '');
  // "Can someone grab milk and bread", "could you get bananas from Coles", "pick up bread on the way home"
  let m = t.match(/^(?:hey[, ]+)?(?:can|could|would)\s+(?:someone|anyone|somebody|you|u)\s+(?:please\s+)?(?:get|grab|buy|pick up|bring home)\s+(?:some\s+|more\s+)?(.+?)\??$/i)
    ?? t.match(/^(?:please\s+)?(?:get|grab|buy|pick up)\s+(?:some\s+|more\s+)?(.+?)\s+(?:on the way home|on your way home|from (?:coles|woolies|woolworths|iga|aldi)|at the shops?)\b.*$/i);
  if (m && !mentionsPerson(m[1])) {
    const items = splitItems(clean(m[1]));
    if (items.length && items.length <= 10) return { shop, items };
  }
  // A bare list: "milk, bread, eggs" or "milk and bread" (short words, no sentence)
  if (/,|\band\b/i.test(t) && !/[?!]$/.test(t) && !mentionsPerson(t)) {
    const items = splitItems(t);
    const short = items.every((x) => x.split(/\s+/).length <= 3 && !/\b(i|i'm|im|you|we|is|are|was|be|have|going|want|will|can|the)\b/i.test(x));
    if (items.length >= 2 && items.length <= 12 && short) return { shop, items };
  }
  return null;
}

/** A reply while someone's run is open: is it an order, a "no thanks", or just chat?
 *  Orders go straight on the run (the sender does nothing extra; Undo fixes mistakes). */
export function classifyReply(text: string): { kind: 'order'; item: string } | { kind: 'notMe' } | { kind: 'chat' } {
  const t = text.trim();
  if (!t || t.length > 120 || /https?:\/\//i.test(t)) return { kind: 'chat' };
  if (/^(no thanks|no thank you|no ta|nah|nope|nothing( for me)?|i'?m (good|right|fine|ok|okay|all good)|not me|all good|i'?m alright|pass)\b/i.test(t)) return { kind: 'notMe' };
  if (/^(ok|okay|k|kk|thanks|thank you|ty|ta|cheers|lol|haha+|yep|yes|yeah|sure|cool|nice|love you|good|great|👍|❤️|😂)[.!]*$/i.test(t)) return { kind: 'chat' };
  if (/^(when|what time|where|how long|who|why|are you|did you|have you|is it|what'?s)\b/i.test(t)) return { kind: 'chat' };
  const item = t
    .replace(/^(?:(?:hey|yes|yep|yeah|oh|ooh|please|pls)[,!\s]+)+/i, '')
    .replace(/^(?:can|could|would)\s+(?:you|u|someone)\s+(?:please\s+)?(?:get|grab|buy|pick up|bring)\s+(?:me|us)?\s*/i, '')
    .replace(/^(?:can|could)\s+i\s+(?:please\s+)?(?:get|have)\s+/i, '')
    .replace(/^(?:i'?ll have|i'?d like|i want|get me|grab me|for me)\s+/i, '')
    .replace(/^(?:please|pls)\s+/i, '')
    .replace(/[\s,]*(?:please|pls|thanks|thank you|ta|thx)[.!?]*$/i, '')
    .replace(/\?$/, '')
    .replace(/^(?:some|a|an)\s+/i, '')
    .trim();
  if (item.length < 2) return { kind: 'chat' };
  return { kind: 'order', item: item.charAt(0).toUpperCase() + item.slice(1) };
}
