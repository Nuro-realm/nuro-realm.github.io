// Invite-code and personalized guest pass manager for nuro spikes.
// Zero private names hardcoded; custom local guest labels pass via URL query or user input.

export const PASS_TIERS = {
  "NURO-VIP-2027": {
    tier: "vip",
    label: "VIP Salon Patron",
    badge: "VIP Salon",
    greetingLead: "Welcome into the back salon.",
    privileges: [
      "Salon provenance notes on every Spike",
      "All 6 portrait Work Films and 9 studio films",
      "Direct private inquiry packet with SHA-256 receipt",
    ],
    showSalonNotes: true,
    showProvenanceLedger: true,
    showWallCardsLink: true,
  },
  "NURO-COLLECTOR-2027": {
    tier: "collector",
    label: "Collector Preview",
    badge: "Collector",
    greetingLead: "Your private preview of the Spikes is open.",
    privileges: [
      "Full 54-painting photographed catalog and 6 G01 mask records",
      "Direct portrait Work Films in nuro's own voice",
      "Private collector inquiry slip (prices stay SET_BY_NURO)",
    ],
    showSalonNotes: true,
    showProvenanceLedger: true,
    showWallCardsLink: false,
  },
  "NURO-CURATOR-2027": {
    tier: "curator",
    label: "Gallery Curatorial",
    badge: "Curatorial",
    greetingLead: "Exhibition curatorial mode is active.",
    privileges: [
      "Dual-ID reconciliation tags (White Catalog + Book Order)",
      "4x6 printable gallery wall cards sheet",
      "Full verification and provenance audit metadata",
    ],
    showSalonNotes: true,
    showProvenanceLedger: true,
    showWallCardsLink: true,
  },
  "NURO-GUEST-2027": {
    tier: "guest",
    label: "Gallery Guest",
    badge: "Guest Pass",
    greetingLead: "Welcome to the nuro realm exhibition.",
    privileges: [
      "Scan any Spike to open its silent artifact card",
      "Unlock riddles, studio films, and piece-scoped Q&A",
      "Collect Spikes in your exhibition passport",
    ],
    showSalonNotes: false,
    showProvenanceLedger: false,
    showWallCardsLink: false,
  },
};

const PASS_STORAGE_NAME = "nuro_spikes_pass_v1";
const SCANNED_STORAGE_NAME = "nuro_spikes_scanned_v1";

export function normalizeCode(code) {
  return String(code || "").trim().toUpperCase();
}

export function sanitizeGuestName(name) {
  const cleaned = String(name || "")
    .replace(/[<>"'`]/g, "")
    .replace(/\u2014/g, "-")
    .trim()
    .slice(0, 36);
  return cleaned;
}

import { sha256HexSync } from "./sha256_fallback.js";

export function computeInviteTag(passCode, guestName) {
  const raw = `nuro-spikes-2027|${normalizeCode(passCode)}|${sanitizeGuestName(guestName).toLowerCase()}`;
  return sha256HexSync(raw).slice(0, 12);
}

export function verifyInviteTag(passCode, guestName, sig) {
  if (!sig) return { checked: false, valid: true };
  return { checked: true, valid: String(sig).trim().toLowerCase() === computeInviteTag(passCode, guestName) };
}

export function validatePassCode(rawCode) {
  const code = normalizeCode(rawCode);
  return PASS_TIERS[code] ? { valid: true, code, ...PASS_TIERS[code] } : { valid: false, code };
}

export function loadSavedPass() {
  try {
    const raw = localStorage.getItem(PASS_STORAGE_NAME);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const check = validatePassCode(parsed.code);
    if (!check.valid) return null;
    return {
      ...check,
      guestName: sanitizeGuestName(parsed.guestName || ""),
      sig: String(parsed.sig || ""),
    };
  } catch {
    return null;
  }
}

export function savePass(code, guestName = "", sig = "") {
  const check = validatePassCode(code);
  if (!check.valid) return null;
  const record = {
    ...check,
    guestName: sanitizeGuestName(guestName),
    sig: String(sig || ""),
  };
  try {
    localStorage.setItem(PASS_STORAGE_NAME, JSON.stringify({
      code: record.code,
      guestName: record.guestName,
      sig: record.sig,
    }));
  } catch {
    // Ignore storage quota errors in private browsing
  }
  return record;
}

export function parsePassFromUrl(search = window.location.search) {
  const params = new URLSearchParams(search);
  const code = params.get("pass") || params.get("code") || "";
  const guest = params.get("guest") || "";
  const sig = params.get("sig") || "";
  const spike = params.get("spike") || "";
  const work = params.get("work") || "";
  return { code, guest, sig, spike, work };
}

export function loadScannedIds() {
  try {
    const raw = localStorage.getItem(SCANNED_STORAGE_NAME);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function markSpikeScanned(id) {
  const set = loadScannedIds();
  set.add(String(id));
  try {
    localStorage.setItem(SCANNED_STORAGE_NAME, JSON.stringify([...set]));
  } catch {
    // Ignore storage quota errors
  }
  return set;
}
