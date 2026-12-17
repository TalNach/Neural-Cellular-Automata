// Share links and saved presets.
//
// A "snapshot" is every setting needed to recreate what you're looking at
// (not the cells themselves: a link starts a fresh random grid). It's
// written as readable key=value pairs after the # in the address, e.g.
//
//   #rule=lenia&speed=30&brush=16&palette=Lenia&...&R=13&mu=0.15
//
// The part after # (the "hash") is never sent to a server and changing it
// doesn't reload the page. Saved presets store the same text in the
// browser's localStorage. No GPU code in here.

import { LOOK_RANGES, PALETTE_NAMES, type Look } from './look';

export interface Snapshot {
  rule: string; // rule id: life, lenia, neural
  stepsPerSecond: number;
  brushSize: number;
  look: Look;
  /** The rule's own settings, from Rule.getSettings(). */
  ruleSettings: Record<string, string>;
}

/** Ranges for the general settings (the panel sliders use the same ones). */
export const SPEED_RANGE: [number, number] = [1, 120];
export const BRUSH_RANGE: [number, number] = [1, 60];

/**
 * Short key names in the link for the general settings. Rule settings use
 * their own keys (see each rule's getSettings), which must not clash with these.
 */
const GENERAL_KEYS = ['rule', 'speed', 'brush', 'palette', 'trail', 'glow', 'glowSize', 'smooth'];

/** Snapshot -> the text after # in a share link. */
export function encodeSnapshot(s: Snapshot): string {
  // URLSearchParams builds "a=1&b=2" and escapes special characters
  // (spaces, &, #, line breaks in Neural code...), like urllib.parse.urlencode.
  const params = new URLSearchParams({
    rule: s.rule,
    speed: String(s.stepsPerSecond),
    brush: String(s.brushSize),
    palette: s.look.palette,
    trail: String(s.look.trailLength),
    glow: String(s.look.glow),
    glowSize: String(s.look.glowSize),
    smooth: String(s.look.smoothing),
  });
  for (const [key, value] of Object.entries(s.ruleSettings)) params.set(key, value);
  // Spaces become "+" by default; %20 reads better in code and survives every app that copies links.
  return params.toString().replace(/\+/g, '%20');
}

/** Read a number and clamp it into range; note a problem if it isn't a number. */
function readClamped(
  params: URLSearchParams,
  key: string,
  [lo, hi]: [number, number],
  fallback: number,
  problems: string[],
): number {
  const text = params.get(key);
  if (text === null) return fallback;
  const v = Number(text);
  if (text.trim() === '' || !Number.isFinite(v)) {
    problems.push(`${key}: "${text}" is not a number`);
    return fallback;
  }
  return Math.min(hi, Math.max(lo, v));
}

/**
 * The text after # -> a snapshot, or null if there's no rule in it (an
 * empty or unrelated hash). Settings missing from the link come from
 * `defaults` (the rule's own defaults, given by the caller). Bad values are
 * skipped or clamped and listed in `problems`.
 */
export function decodeSnapshot(
  hash: string,
  knownRules: string[],
  defaultsFor: (rule: string) => { stepsPerSecond: number; brushSize: number; look: Look },
): { snapshot: Snapshot; problems: string[] } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const rule = params.get('rule');
  if (rule === null) return null;
  const problems: string[] = [];
  if (!knownRules.includes(rule)) {
    problems.push(`rule: "${rule}" is not a known rule`);
    // Fall back to the first rule with its defaults, and say why.
    return { snapshot: emptyFor(knownRules[0], defaultsFor), problems };
  }
  const d = defaultsFor(rule);
  const palette = params.get('palette');
  if (palette !== null && !PALETTE_NAMES.includes(palette)) problems.push(`palette: "${palette}" is not a known palette`);
  const look: Look = {
    palette: palette !== null && PALETTE_NAMES.includes(palette) ? palette : d.look.palette,
    trailLength: Math.round(readClamped(params, 'trail', LOOK_RANGES.trailLength, d.look.trailLength, problems)),
    glow: readClamped(params, 'glow', LOOK_RANGES.glow, d.look.glow, problems),
    glowSize: readClamped(params, 'glowSize', LOOK_RANGES.glowSize, d.look.glowSize, problems),
    smoothing: readClamped(params, 'smooth', LOOK_RANGES.smoothing, d.look.smoothing, problems),
  };
  const ruleSettings: Record<string, string> = {};
  for (const [key, value] of params) if (!GENERAL_KEYS.includes(key)) ruleSettings[key] = value;
  return {
    snapshot: {
      rule,
      stepsPerSecond: Math.round(readClamped(params, 'speed', SPEED_RANGE, d.stepsPerSecond, problems)),
      brushSize: Math.round(readClamped(params, 'brush', BRUSH_RANGE, d.brushSize, problems)),
      look,
      ruleSettings,
    },
    problems,
  };
}

/** A snapshot with just a rule's defaults (used when a link names an unknown rule). */
function emptyFor(
  rule: string,
  defaultsFor: (rule: string) => { stepsPerSecond: number; brushSize: number; look: Look },
): Snapshot {
  const d = defaultsFor(rule);
  return { rule, stepsPerSecond: d.stepsPerSecond, brushSize: d.brushSize, look: { ...d.look }, ruleSettings: {} };
}

// --- Saved presets (localStorage) -------------------------------------------

/** A preset the user saved: a name plus the same text a share link carries. */
export interface SavedPreset {
  name: string;
  hash: string;
}

const PRESETS_KEY = 'nca.presets';

/** All saved presets, oldest first. Broken storage gives an empty list. */
export function loadSavedPresets(): SavedPreset[] {
  try {
    const list = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '[]');
    return Array.isArray(list)
      ? list.filter((p) => typeof p?.name === 'string' && typeof p?.hash === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Save (or overwrite, if the name exists) a preset. Returns the new list. */
export function savePreset(name: string, hash: string): SavedPreset[] {
  const list = loadSavedPresets().filter((p) => p.name !== name);
  list.push({ name, hash });
  localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
  return list;
}

/** Delete a saved preset by name. Returns the new list. */
export function deletePreset(name: string): SavedPreset[] {
  const list = loadSavedPresets().filter((p) => p.name !== name);
  localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
  return list;
}
