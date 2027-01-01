// Main controller for the nuro spikes iPhone Tour App.
import {
  PASS_TIERS,
  loadSavedPass,
  savePass,
  validatePassCode,
  verifyInviteTag,
  parsePassFromUrl,
  loadScannedIds,
  markSpikeScanned,
} from "./guest_pass.js";
import { NuroAvatarGuide, buildPersonalizedGreeting } from "./nuro_avatar.js";
import { getSuggestedChips, answerPieceQuestion } from "./guardrail_qa.js";
import { parseSpikePayload, SpikeCameraScanner } from "./qr_scanner.js";
import { sha256Hex } from "./sha256_fallback.js";
import { NuroMemeStudio } from "./meme_studio.js";

const state = {
  catalog: null,
  memeVault: null,
  memeStudio: null,
  pass: null,
  scanned: loadScannedIds(),
  activeTab: "tour",
  catalogFilter: "all",
  catalogSearch: "",
  activeItem: null,
  avatar: null,
  scanner: null,
  sealVerified: false,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hideToast() {
  const el = $("#toast");
  if (el) el.classList.remove("show");
  clearTimeout(showToast._t);
}

function showToast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
}

async function verifyCatalogSeal(rawJsonText, expectedSha) {
  try {
    if (!expectedSha || !rawJsonText.includes(expectedSha)) return false;
    const restored = rawJsonText.replace(expectedSha, "__NURO_CATALOG_STATE_SEAL__");
    const actual = await sha256Hex(restored);
    return actual === expectedSha;
  } catch {
    return false;
  }
}

function switchTab(tabName) {
  hideToast();
  state.activeTab = tabName;
  if (tabName !== "scan" && state.scanner) {
    state.scanner.stop();
  }
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${tabName}`));
  $$(".tab-btn").forEach((b) => {
    const on = b.dataset.tab === tabName;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  window.scrollTo({ top: 0, behavior: "instant" });
}

function updatePassPill() {
  const labelEl = $("#pass-pill-label");
  if (!labelEl) return;
  if (state.pass) {
    labelEl.textContent = state.pass.guestName
      ? `${state.pass.badge} · ${state.pass.guestName}`
      : state.pass.badge;
  } else {
    labelEl.textContent = "Enter Invite";
  }
}

function renderTourHome() {
  const cat = state.catalog;
  if (!cat) return;

  const totalSpikes = cat.spikes.length;
  const scannedSpikes = cat.spikes.filter((s) => state.scanned.has(`spike:${s.id}`)).length;
  const g = buildPersonalizedGreeting(state.pass, scannedSpikes, totalSpikes);

  $("#greeting-title").textContent = g.title;
  $("#greeting-line").textContent = g.line;
  $("#passport-count").textContent = `${scannedSpikes} / ${totalSpikes} spikes`;
  const pct = totalSpikes ? Math.round((scannedSpikes / totalSpikes) * 100) : 0;
  $("#passport-fill").style.width = `${pct}%`;

  const tierChip = $("#avatar-tier-chip");
  if (tierChip) {
    tierChip.textContent = state.pass ? state.pass.label : "Gallery Tour Guide";
  }

  // Next unvisited Spike button
  const nextSpike = cat.spikes.find((s) => !state.scanned.has(`spike:${s.id}`)) || cat.spikes[0];
  const nextBtn = $("#btn-next-spike");
  if (nextBtn && nextSpike) {
    nextBtn.textContent = `Open Spike ${nextSpike.number}: ${nextSpike.title}`;
    nextBtn.onclick = () => openArtifact("spike", nextSpike);
  }

  // Featured 6 Portrait Work Films
  const filmWorks = cat.works.filter((w) => w.has_direct_work_film);
  const strip = $("#home-work-films");
  strip.innerHTML = filmWorks
    .map(
      (w) => `
      <button class="art-card" data-open-kind="work" data-open-id="${escHtml(w.id)}">
        <div class="art-card-img-wrap">
          <img class="art-card-img" src="${escHtml(w.plate_web_path)}" alt="${escHtml(w.title)}" loading="lazy" />
          <span class="card-badge-top">${escHtml(w.number)}</span>
          <span class="card-badge-film">${escHtml(w.film.duration_s)}s film</span>
        </div>
        <div class="art-card-body">
          <h3 class="art-card-title">${escHtml(w.title)}</h3>
          <p class="art-card-meta">${escHtml(w.realm_name)} · nuro voice</p>
        </div>
      </button>
    `
    )
    .join("");
}

function renderSpikesList() {
  const cat = state.catalog;
  if (!cat) return;
  const listEl = $("#spikes-list");
  $("#spikes-total-label").textContent = `${cat.spikes.length} spreads (18 visual + empty Spike 49)`;

  let currentAct = "";
  const chunks = [];
  for (const sp of cat.spikes) {
    if (sp.act !== currentAct) {
      currentAct = sp.act;
      chunks.push(`<div class="section-head"><h2>${escHtml(currentAct)}</h2></div>`);
    }
    const isScanned = state.scanned.has(`spike:${sp.id}`);
    const thumbHtml = sp.is_empty_threshold_frame
      ? `<div class="spike-row-empty">49</div>`
      : `<img class="spike-row-thumb" src="${escHtml(sp.plate_web_path)}" alt="${escHtml(sp.title)}" loading="lazy" />`;

    chunks.push(`
      <button class="spike-row ${isScanned ? "scanned" : ""}" data-open-kind="spike" data-open-id="${escHtml(sp.id)}">
        ${thumbHtml}
        <div class="spike-row-meta">
          <div class="spike-row-top">
            <span class="realm-dot" style="background:${escHtml(sp.realm_color)}"></span>
            <span class="tiny-pill">Spike ${escHtml(sp.number)} · ${escHtml(sp.realm_name)}</span>
            ${sp.film ? `<span class="tiny-pill">· ${escHtml(sp.film.duration_s)}s film</span>` : ""}
            ${isScanned ? `<span class="tiny-pill done">· Witnessed</span>` : ""}
          </div>
          <h3 class="spike-row-title">${escHtml(sp.title)}</h3>
          <p class="spike-row-sub">${escHtml(sp.art_label)}</p>
        </div>
      </button>
    `);
  }
  listEl.innerHTML = chunks.join("");
}

function renderCatalogGrid() {
  const cat = state.catalog;
  if (!cat) return;
  const q = state.catalogSearch.trim().toLowerCase();
  const filtered = cat.works.filter((w) => {
    if (state.catalogFilter === "films" && !w.has_direct_work_film) return false;
    if (state.catalogFilter === "paintings" && !w.has_plate) return false;
    if (state.catalogFilter === "masks" && w.section !== "III") return false;
    if (q) {
      const hay = `${w.title} ${w.number} ${w.compact_id} ${w.book_order_id || ""} ${w.realm_name} ${w.medium}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  $("#catalog-count-label").textContent = `${filtered.length} of ${cat.works.length} public works (5 artist-held excluded)`;
  const grid = $("#catalog-grid");
  grid.innerHTML = filtered
    .map((w) => {
      const mediaHtml = w.has_plate
        ? `<img class="art-card-img" src="${escHtml(w.plate_web_path)}" alt="${escHtml(w.title)}" loading="lazy" />`
        : `<div class="empty-thumb"><strong>G01</strong><span>Physical mask · studio shoot pending</span></div>`;
      return `
        <button class="art-card" data-open-kind="work" data-open-id="${escHtml(w.id)}">
          <div class="art-card-img-wrap">
            ${mediaHtml}
            <span class="card-badge-top">${escHtml(w.number)}</span>
            ${w.has_direct_work_film ? `<span class="card-badge-film">${escHtml(w.film.duration_s)}s film</span>` : ""}
          </div>
          <div class="art-card-body">
            <h3 class="art-card-title">${escHtml(w.title)}</h3>
            <p class="art-card-meta">${escHtml(w.dual_id_label)} · ${escHtml(w.realm_name)}</p>
          </div>
        </button>
      `;
    })
    .join("");
}

function renderPassView() {
  const cat = state.catalog;
  if (!cat) return;
  const p = state.pass;
  const box = $("#pass-active-card");

  if (p) {
    box.innerHTML = `
      <p class="block-kicker">Active Guest Pass</p>
      <h3 style="margin:0 0 6px;font-size:22px;">${escHtml(p.label)}${p.guestName ? ` · ${escHtml(p.guestName)}` : ""}</h3>
      <p class="mono" style="margin:0 0 10px;color:var(--gold);">CODE: ${escHtml(p.code)}</p>
      <ul style="margin:0 0 14px;padding-left:20px;font-size:16px;color:var(--muted);">
        ${p.privileges.map((pr) => `<li>${escHtml(pr)}</li>`).join("")}
      </ul>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-sm" id="btn-switch-pass">Switch Invite Pass</button>
        ${
          p.showWallCardsLink && (location.protocol === "http:" || location.protocol === "https:")
            ? `<a class="btn btn-sm btn-primary" href="/print/cards" target="_blank" rel="noopener">Open 4x6 Wall Cards</a>`
            : ""
        }
      </div>
    `;
    const swBtn = $("#btn-switch-pass");
    if (swBtn) swBtn.onclick = openInviteModal;
  } else {
    box.innerHTML = `
      <p class="block-kicker">Invite Access</p>
      <p style="margin:0 0 12px;color:var(--muted);">Unlock VIP Salon, Collector, Curatorial, or Guest access to personalize nuro's tour notes.</p>
      <button class="btn btn-primary" id="btn-unlock-from-pass">Enter Invite Code</button>
    `;
    $("#btn-unlock-from-pass").onclick = openInviteModal;
  }

  // Thematic Studio Films (all 9)
  const isOfflineBundle = location.protocol === "nuro-local:";
  const tfList = $("#thematic-films-list");
  tfList.innerHTML = cat.thematic_films
    .map(
      (f) => `
      <div class="sheet-block" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:8px;">
          <strong>${escHtml(f.title)}</strong>
          <span class="tiny-pill">${escHtml(f.duration_s)}s · nuro voice</span>
        </div>
        ${
          isOfflineBundle
            ? `<p style="margin:0 0 8px;font-size:14px;color:var(--muted);">Offline iOS bundle mode: connect to the gallery server URL in Info.plist to stream MP4 video. Read verbatim captions below.</p>`
            : `<video class="piece-video" controls playsinline preload="metadata" src="${escHtml(f.stream_path)}"></video>`
        }
        ${
          f.captions && f.captions.length
            ? `<details style="margin-top:6px;"><summary style="font-size:15px;color:var(--gold);cursor:pointer;">Read verbatim captions (${f.captions.length} lines)</summary><div class="captions-box">${f.captions
                .map((c) => `<p style="margin:0 0 6px;">${escHtml(c.text)}</p>`)
                .join("")}</div></details>`
            : ""
        }
      </div>
    `
    )
    .join("");

  // State Seal verification badge
  const sealBox = $("#seal-status-box");
  sealBox.innerHTML = `
    <div class="seal-pill ${state.sealVerified ? "" : "bad"}">
      <span>${state.sealVerified ? "Catalog State Seal Verified" : "State Seal Unverified"}</span>
    </div>
    <p class="mono" style="margin:10px 0 6px;color:var(--muted);">state_sha256: ${escHtml(cat.state_sha256)}</p>
    <p style="margin:0;font-size:14px;color:var(--muted);">
      Privacy Tier: ${escHtml(cat.privacy_tier)} · Held excluded: ${cat.counts.held_by_artist_excluded} · Pricing: ${escHtml(cat.pricing_policy)} · Artist accepted: ${String(cat.artist_accepted)}
    </p>
  `;
}

function renderScannerQuickGrid() {
  const cat = state.catalog;
  if (!cat) return;
  const pickSpecs = [
    { kind: "spike", id: "lead-with-love", suffix: "Pyar" },
    { kind: "spike", id: "free-the-mind", suffix: "Free the Mind" },
    { kind: "spike", id: "chase-carrots", suffix: "Illusions (Film)" },
    { kind: "spike", id: "tell-your-story", suffix: "Symbiotic (Film)" },
    { kind: "work", id: "n020", suffix: "Black Portal (Film)" },
    { kind: "spike", id: "spike-49-threshold", suffix: "Empty Threshold" },
  ];
  const picks = pickSpecs
    .map((spec) => {
      if (spec.kind === "spike") {
        const sp = cat.spikes.find((s) => s.id === spec.id);
        return sp ? { kind: "spike", id: sp.id, label: `Spike ${sp.number} · ${spec.suffix}` } : null;
      }
      const wk = cat.works.find((w) => w.id === spec.id);
      return wk ? { kind: "work", id: wk.id, label: `${wk.number} · ${spec.suffix}` } : null;
    })
    .filter(Boolean);

  $("#quick-scan-grid").innerHTML = picks
    .map(
      (p) =>
        `<button class="btn btn-sm" data-sim-kind="${escHtml(p.kind)}" data-sim-id="${escHtml(p.id)}">${escHtml(p.label)}</button>`
    )
    .join("");
}

function resolvePayloadAndOpen(rawPayload) {
  const parsed = parseSpikePayload(rawPayload);
  if (!parsed) {
    showToast("Enter a Spike number, catalog ID (like N-005), or scan a QR.");
    return;
  }
  if (parsed.error) {
    showToast(parsed.error);
    return;
  }

  // Apply pass code if carried inside QR URL (verify optional invite integrity tag)
  if (parsed.pass) {
    const tagCheck = verifyInviteTag(parsed.pass, parsed.guest || "", parsed.sig || "");
    if (!tagCheck.valid) {
      showToast("Invite link signature mismatch. Enter your invite code directly.");
      return;
    }
    const unlocked = savePass(parsed.pass, parsed.guest || "", parsed.sig || "");
    if (unlocked) {
      state.pass = unlocked;
      updatePassPill();
      renderTourHome();
      renderPassView();
      if (parsed.kind === "pass") {
        showToast(`Unlocked ${unlocked.label}`);
        switchTab("tour");
        return;
      }
    }
  }

  const cat = state.catalog;
  if (!cat) return;

  if (parsed.kind === "spike") {
    const found = cat.spikes.find((s) => s.id.toLowerCase() === parsed.id);
    if (found) return openArtifact("spike", found);
  }
  if (parsed.kind === "spike_number") {
    const found = cat.spikes.find((s) => String(s.number).padStart(2, "0") === parsed.number);
    if (found) return openArtifact("spike", found);
  }
  if (parsed.kind === "work") {
    // Always prioritize exact primary White Catalog ID before falling back to Book Order ID
    const exact = cat.works.find((w) => w.id.toLowerCase() === parsed.id);
    if (exact) return openArtifact("work", exact);
    const byBook = cat.works.find((w) => w.book_order_id && w.book_order_id.toLowerCase() === parsed.id);
    if (byBook) return openArtifact("work", byBook);
  }
  if (parsed.kind === "query") {
    const q = parsed.query.toLowerCase();
    const sp = cat.spikes.find((s) => s.id.includes(q) || s.title.toLowerCase().includes(q));
    if (sp) return openArtifact("spike", sp);
    const wk = cat.works.find((w) => w.title.toLowerCase().includes(q) || w.compact_id.toLowerCase() === q);
    if (wk) return openArtifact("work", wk);
  }

  showToast(`No exhibition Spike matched "${rawPayload}".`);
}

function openArtifact(kind, item) {
  hideToast();
  state.activeItem = { kind, item };
  state.scanned = markSpikeScanned(`${kind}:${item.id}`);

  if (state.avatar) {
    state.avatar.setRealmColor(item.realm_color || "#d4af37");
    state.avatar.setMode("speaking", `Guiding: ${item.title}`);
  }

  renderTourHome();
  renderSpikesList();

  const sheet = $("#artifact-content");
  const isEmpty = Boolean(item.is_empty_threshold_frame);

  let heroHtml = "";
  if (isEmpty) {
    heroHtml = `
      <div class="sheet-empty-frame" data-empty-threshold="true">
        <div class="big-49">49</div>
        <p style="margin:10px 0 4px;font-size:20px;color:var(--ink);">The Empty Threshold</p>
        <p style="margin:0;font-size:15px;color:var(--muted);">
          Intentionally blank by canonical law. No generated image lives here. Spike 49 waits for living human creation.
        </p>
      </div>
    `;
  } else if (item.plate_web_path) {
    heroHtml = `<img class="sheet-hero-plate" src="${escHtml(item.plate_web_path)}" alt="${escHtml(item.title)}" />`;
  } else {
    heroHtml = `
      <div class="sheet-empty-frame">
        <div class="big-49">G01</div>
        <p style="margin:10px 0 4px;font-size:19px;">Physical Mask Record</p>
        <p style="margin:0;font-size:15px;color:var(--muted);">Controlled studio mask photography pass pending.</p>
      </div>
    `;
  }

  const showVip = state.pass && state.pass.showSalonNotes && item.vip_note;
  const greetingPrefix = state.pass?.guestName ? `${state.pass.guestName}, ` : "";

  const quotesHtml =
    item.verbatim_quotes && item.verbatim_quotes.length
      ? `
      <div class="sheet-block">
        <p class="block-kicker">nuro verbatim</p>
        ${item.verbatim_quotes
          .map(
            (q) => `
          <blockquote class="quote-box">
            ${q.lines.map((l) => escHtml(l)).join("<br/>")}
            <span class="quote-src mono">source: ${escHtml(q.source_title)} · sha256:${escHtml(q.source_sha12)}</span>
          </blockquote>
        `
          )
          .join("")}
      </div>
    `
      : "";

  const isOfflineBundle = location.protocol === "nuro-local:";
  const filmHtml =
    item.film && !isEmpty
      ? `
      <div class="sheet-block">
        <p class="block-kicker">Studio Film · Tap to Play (Audio Off Until You Tap)</p>
        <p style="margin:0 0 8px;font-size:16px;"><strong>${escHtml(item.film.title)}</strong> · ${escHtml(item.film.duration_s)}s (${escHtml(item.film.aspect)})</p>
        ${
          isOfflineBundle
            ? `<p style="margin:0 0 8px;font-size:14px;color:var(--muted);">Offline iOS bundle mode: connect to the gallery server URL in Info.plist to stream full MP4 video. Full verbatim studio captions are readable silently below.</p>`
            : `<video id="piece-video-player" class="piece-video" controls playsinline preload="metadata" src="${escHtml(item.film.stream_path)}"></video>`
        }
        ${
          item.film.captions && item.film.captions.length
            ? `
          <details open>
            <summary style="font-size:15px;color:var(--gold);cursor:pointer;">Silent Gallery Captions (${item.film.captions.length} segments)</summary>
            <div class="captions-box">
              ${item.film.captions.map((c) => `<p style="margin:0 0 6px;">${escHtml(c.text)}</p>`).join("")}
            </div>
          </details>
        `
            : ""
        }
      </div>
    `
      : "";

  const riddleHtml = item.riddle_prompt
    ? `
      <div class="sheet-block">
        <p class="block-kicker">Spike Riddle</p>
        <p style="margin:0 0 12px;font-size:17px;">${escHtml(item.riddle_prompt)}</p>
        <button class="btn btn-sm btn-primary" id="btn-reveal-riddle">Reveal Answer</button>
        <div class="riddle-answer" id="riddle-answer-box">${escHtml(item.riddle_answer)}</div>
      </div>
    `
    : "";

  const parableHtml = item.ai_draft_parable
    ? `
      <div class="sheet-block">
        <p class="block-kicker">${escHtml(item.parable_label || "DRAFT PARABLE FOR NURO'S EDITING")}</p>
        <p style="margin:0 0 8px;font-size:16px;color:var(--ink);">${escHtml(item.ai_draft_parable)}</p>
        ${
          item.science_myth_bridge
            ? `<p style="margin:0;font-size:14px;color:var(--muted);">Context: ${escHtml(item.science_myth_bridge)}</p>`
            : ""
        }
      </div>
    `
    : "";

  const chips = getSuggestedChips(item);

  sheet.innerHTML = `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title">${escHtml(item.title)}</h2>
        <p class="sheet-ids">${escHtml(item.dual_id_label || item.number)} · ${escHtml(item.realm_name)}</p>
      </div>
      <button class="close-btn" id="btn-close-artifact" aria-label="Close card">×</button>
    </div>

    ${heroHtml}

    <div class="nuro-guide-card">
      <img class="guide-mini-avatar" src="${escHtml(state.catalog.exhibition.avatar_portrait_path)}" alt="nuro avatar guide" />
      <div>
        <div class="guide-label">nuro · gallery tour guide</div>
        <p class="guide-text">${escHtml(greetingPrefix)}${escHtml(item.guide_note)}</p>
        ${showVip ? `<div class="vip-callout">${escHtml(item.vip_note)}</div>` : ""}
      </div>
    </div>

    ${filmHtml}
    ${riddleHtml}
    ${quotesHtml}
    ${parableHtml}

    <div class="sheet-block">
      <p class="block-kicker">Ask nuro About This Piece (Guardrailed Tour Mode)</p>
      <div class="qa-chips">
        ${chips.map((c) => `<button class="qa-chip" data-qa-chip="${escHtml(c)}">${escHtml(c)}</button>`).join("")}
      </div>
      <div class="input-row">
        <input class="text-input" id="qa-input" type="text" placeholder="Ask about this piece..." aria-label="Ask nuro about this piece" />
        <button class="btn btn-sm" id="btn-qa-mic" title="Voice input (uses browser speech recognition)">Mic</button>
        <button class="btn btn-sm btn-primary" id="btn-qa-send">Ask</button>
      </div>
      <p style="margin:6px 0 0;font-size:13px;color:var(--muted);">
        Piece-scoped guide: stays focused on "${escHtml(item.title)}". Mic dictation uses browser speech recognition and fills the text box for your review before sending.
      </p>
      <div class="qa-log" id="qa-log"></div>
    </div>

    <div class="sheet-block">
      <p class="block-kicker">Artifact Provenance and Private Inquiry</p>
      <p style="margin:0 0 6px;font-size:15px;">Medium: ${escHtml(item.medium || "Mixed media")}</p>
      <p style="margin:0 0 6px;font-size:15px;">Date: ${escHtml(item.date || "Date pending witness")}</p>
      <p style="margin:0 0 6px;font-size:15px;">Status: ${escHtml(item.witness_status)} · Price: ${escHtml(item.price)}</p>
      <p class="mono" style="margin:0 0 6px;color:var(--muted);">URN: ${escHtml(item.spike_urn)}</p>
      <p class="mono" style="margin:0 0 12px;color:var(--muted);">SHA-256: ${escHtml(item.plate_sha256)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${
          !isEmpty
            ? `<button class="btn btn-sm btn-primary" id="btn-private-inquiry">Copy Private Inquiry Slip</button>`
            : ""
        }
        <button class="btn btn-sm" id="btn-toggle-qr">Show Spike QR Card</button>
      </div>
      <div class="qr-preview-wrap" id="qr-preview-wrap">
        <img src="${escHtml(item.qr_svg_path)}" alt="Scannable QR code for ${escHtml(item.title)}" />
        <div class="mono" style="color:#111;">${escHtml(item.spike_urn)}</div>
      </div>
    </div>
  `;

  $("#btn-close-artifact").onclick = closeArtifact;

  const revealBtn = $("#btn-reveal-riddle");
  if (revealBtn) {
    revealBtn.onclick = () => {
      $("#riddle-answer-box").classList.add("revealed");
      revealBtn.textContent = "Riddle Witnessed";
    };
  }

  const toggleQr = $("#btn-toggle-qr");
  if (toggleQr) {
    toggleQr.onclick = () => $("#qr-preview-wrap").classList.toggle("open");
  }

  const inqBtn = $("#btn-private-inquiry");
  if (inqBtn) {
    inqBtn.onclick = async () => {
      const slip = [
        `NURO SPIKES PRIVATE INQUIRY`,
        `Piece: ${item.title} (${item.dual_id_label || item.number})`,
        `Spike URN: ${item.spike_urn}`,
        `Plate SHA-256: ${item.plate_sha256}`,
        `Guest Pass: ${state.pass ? `${state.pass.label}${state.pass.guestName ? ` (${state.pass.guestName})` : ""}` : "Gallery Preview"}`,
        `Price: SET_BY_NURO (Private conversation with nuro)`,
      ].join("\n");
      try {
        await navigator.clipboard.writeText(slip);
        showToast("Private inquiry slip copied. Ready to send to nuro.");
      } catch {
        showToast("Inquiry slip prepared (copy manually if clipboard blocked).");
      }
    };
  }

  // Piece-scoped Q&A handler
  const askQuestion = (qText) => {
    const clean = String(qText || "").trim();
    if (!clean) return;
    const res = answerPieceQuestion(clean, item, state.pass);
    const log = $("#qa-log");
    const uDiv = document.createElement("div");
    uDiv.className = "qa-msg user";
    uDiv.textContent = clean;
    const aDiv = document.createElement("div");
    aDiv.className = `qa-msg ${res.guardrailed ? "guard" : "nuro"}`;
    aDiv.textContent = res.text;
    log.append(uDiv, aDiv);
  };

  $$("[data-qa-chip]").forEach((btn) => {
    btn.onclick = () => askQuestion(btn.dataset.qaChip);
  });
  $("#btn-qa-send").onclick = () => {
    const inp = $("#qa-input");
    askQuestion(inp.value);
    inp.value = "";
  };
  $("#qa-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#btn-qa-send").click();
    }
  });

  // Voice dictation button (press to dictate, fills text box for review, never auto-submits)
  const micBtn = $("#btn-qa-mic");
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    micBtn.onclick = () => showToast("Voice dictation is not available in this browser; type or tap a chip.");
  } else {
    let rec = null;
    micBtn.onclick = () => {
      if (rec) {
        rec.stop();
        rec = null;
        micBtn.textContent = "Mic";
        return;
      }
      rec = new SpeechRec();
      rec.lang = "en-US";
      rec.interimResults = false;
      micBtn.textContent = "Stop";
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || "";
        if (transcript) {
          $("#qa-input").value = transcript;
          showToast("Voice captured in box. Review and tap Ask.");
        }
      };
      rec.onend = () => {
        rec = null;
        micBtn.textContent = "Mic";
      };
      rec.onerror = () => {
        rec = null;
        micBtn.textContent = "Mic";
        showToast("Mic capture stopped.");
      };
      rec.start();
    };
  }

  const modal = $("#artifact-modal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
}

function closeArtifact() {
  const vid = $("#piece-video-player");
  if (vid) vid.pause();
  const modal = $("#artifact-modal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
  if (state.avatar) {
    state.avatar.setMode("idle", "Ready to guide");
  }
}

function openInviteModal() {
  const m = $("#invite-modal");
  m.classList.add("open");
  m.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
  if (state.pass) {
    $("#invite-code-input").value = state.pass.code;
    $("#invite-guest-input").value = state.pass.guestName || "";
  }
}

function closeInviteModal() {
  const m = $("#invite-modal");
  m.classList.remove("open");
  m.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
}

function titleSlug(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function openLegacyHashTarget() {
  const match = String(location.hash || "").match(/^#\/spike\/([a-z0-9-]+)/i);
  if (!match || !state.catalog) return false;
  const slug = match[1].toLowerCase();
  const find = (items) => items.find((item) => titleSlug(item.title) === slug || String(item.id).toLowerCase() === slug);
  const work = find(state.catalog.works);
  if (work) {
    resolvePayloadAndOpen(`?work=${encodeURIComponent(work.id)}`);
    return true;
  }
  const spike = find(state.catalog.spikes);
  if (spike) {
    resolvePayloadAndOpen(`?spike=${encodeURIComponent(spike.id)}`);
    return true;
  }
  return false;
}

async function boot() {
  // Curatorial preview shortcuts stay on the host device only.
  if (location.hostname !== "127.0.0.1" && location.hostname !== "localhost") {
    const demoRow = $("#demo-pass-row");
    if (demoRow) demoRow.remove();
  }

  // Expose native SwiftUI bridge callback for hardware AVFoundation QR scans
  window.nuroReceiveScannedSpike = (payload) => {
    resolvePayloadAndOpen(payload);
  };

  // Load verified local catalog JSON and check byte-exact WebCrypto SHA-256 seal
  const resp = await fetch("./data/spikes_tour_catalog.json", { cache: "no-cache" });
  if (!resp.ok) throw new Error(`Failed to load catalog (${resp.status})`);
  const rawCatalogText = await resp.text();
  state.catalog = JSON.parse(rawCatalogText);
  state.sealVerified = await verifyCatalogSeal(rawCatalogText, state.catalog.state_sha256);

  // Initialize living avatar guide
  state.avatar = new NuroAvatarGuide($("#avatar-canvas"), $("#avatar-photo"), $("#avatar-mode-chip"));

  // On iPhone Safari, offer the one-time Add to Home Screen hint until installed.
  const installHint = $("#btn-install-hint");
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && Number(navigator.maxTouchPoints) > 1);
  const isStandalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  if (installHint && isIOS && !isStandalone) {
    installHint.style.display = "inline-flex";
    installHint.onclick = () => showToast("Tap Share, then Add to Home Screen. Nuro Spikes opens full-screen from your Home Screen.");
  }

  // Initialize camera scanner
  state.scanner = new SpikeCameraScanner($("#scanner-video"), $("#scanner-status"), (decoded) => {
    resolvePayloadAndOpen(decoded);
  });

  // Restore saved pass or deep-link pass from URL (with invite tag check when sig present)
  const urlInfo = parsePassFromUrl();
  if (urlInfo.code) {
    const tagCheck = verifyInviteTag(urlInfo.code, urlInfo.guest, urlInfo.sig);
    if (tagCheck.valid) {
      const saved = savePass(urlInfo.code, urlInfo.guest, urlInfo.sig);
      if (saved) state.pass = saved;
    }
  }
  if (!state.pass) {
    state.pass = loadSavedPass();
  }

  updatePassPill();
  renderTourHome();
  renderSpikesList();
  renderCatalogGrid();
  renderScannerQuickGrid();
  renderPassView();

  // Wire global delegated clicks
  document.body.addEventListener("click", (e) => {
    const openBtn = e.target.closest("[data-open-kind]");
    if (openBtn) {
      const kind = openBtn.dataset.openKind;
      const id = openBtn.dataset.openId;
      const item =
        kind === "spike"
          ? state.catalog.spikes.find((s) => s.id === id)
          : state.catalog.works.find((w) => w.id === id);
      if (item) openArtifact(kind, item);
      return;
    }

    const simBtn = e.target.closest("[data-sim-kind]");
    if (simBtn) {
      const kind = simBtn.dataset.simKind;
      const id = simBtn.dataset.simId;
      const item =
        kind === "spike"
          ? state.catalog.spikes.find((s) => s.id === id)
          : state.catalog.works.find((w) => w.id === id);
      if (item) openArtifact(kind, item);
    }
  });

  // Bottom tabs
  $$(".tab-btn").forEach((b) => {
    b.onclick = () => switchTab(b.dataset.tab);
  });

  // Home CTAs
  $("#btn-home-scan").onclick = () => switchTab("scan");
  const homeMemesBtn = $("#btn-home-memes");
  if (homeMemesBtn) homeMemesBtn.onclick = () => switchTab("memes");
  $("#pass-pill").onclick = openInviteModal;

  // Initialize live nuro Meme Lab (Studio + 30 Dope Stills + 10 Videos)
  try {
    const mResp = await fetch("./data/meme_vault.json", { cache: "no-cache" });
    if (mResp.ok) {
      state.memeVault = await mResp.json();
      const memeRoot = $("#meme-studio-root");
      if (memeRoot) {
        state.memeStudio = new NuroMemeStudio(memeRoot, state.memeVault, showToast);
        await state.memeStudio.init();
      }
    }
  } catch {}

  // Scanner controls
  $("#btn-start-camera").onclick = () => state.scanner.start();
  $("#btn-stop-camera").onclick = () => {
    state.scanner.stop();
    state.scanner.setStatus("Camera paused. Tap Start Camera or pick a Spike below.");
  };
  $("#btn-manual-scan").onclick = () => {
    const val = $("#manual-spike-input").value;
    resolvePayloadAndOpen(val);
  };
  $("#manual-spike-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#btn-manual-scan").click();
    }
  });

  // Catalog filters
  $$("[data-cat-filter]").forEach((btn) => {
    btn.onclick = () => {
      state.catalogFilter = btn.dataset.catFilter;
      $$("[data-cat-filter]").forEach((c) => c.classList.toggle("active", c === btn));
      renderCatalogGrid();
    };
  });
  $("#catalog-search").addEventListener("input", (e) => {
    state.catalogSearch = e.target.value;
    renderCatalogGrid();
  });

  // Invite modal controls
  $("#btn-close-invite").onclick = closeInviteModal;
  $("#btn-submit-invite").onclick = () => {
    const code = $("#invite-code-input").value;
    const guest = $("#invite-guest-input").value;
    const check = validatePassCode(code);
    if (!check.valid) {
      $("#invite-error").textContent = "Invite code not recognized. Invite codes are personal to each guest.";
      return;
    }
    state.pass = savePass(code, guest);
    $("#invite-error").textContent = "";
    updatePassPill();
    renderTourHome();
    renderPassView();
    closeInviteModal();
    showToast(`Unlocked ${state.pass.label}`);
  };
  $$("[data-demo-pass]").forEach((btn) => {
    btn.onclick = () => {
      const code = btn.dataset.demoPass;
      $("#invite-code-input").value = code;
      const guest = $("#invite-guest-input").value;
      state.pass = savePass(code, guest);
      $("#invite-error").textContent = "";
      updatePassPill();
      renderTourHome();
      renderPassView();
      closeInviteModal();
      showToast(`Unlocked ${state.pass.label}`);
    };
  });

  // Backdrop click + Escape close
  $("#artifact-modal").addEventListener("click", (e) => {
    if (e.target === $("#artifact-modal")) closeArtifact();
  });
  $("#invite-modal").addEventListener("click", (e) => {
    if (e.target === $("#invite-modal")) closeInviteModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeArtifact();
      closeInviteModal();
    }
  });

  // Auto-open tab, scanned Spike, or Work from deep-link URL
  const tabParam = new URLSearchParams(window.location.search).get("tab");
  if (tabParam && ["tour", "scan", "spikes", "catalog", "memes", "pass"].includes(tabParam)) {
    switchTab(tabParam);
  }
  if (urlInfo.spike) {
    resolvePayloadAndOpen(`?spike=${encodeURIComponent(urlInfo.spike)}`);
  } else if (urlInfo.work) {
    resolvePayloadAndOpen(`?work=${encodeURIComponent(urlInfo.work)}`);
  } else if (location.hash.startsWith("#/spike/")) {
    openLegacyHashTarget();
  }
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#/spike/")) openLegacyHashTarget();
  });

  // Flush any cold-launch payloads queued by the native SwiftUI shell before boot() finished
  if (Array.isArray(window.__nuroPendingPayloads) && window.__nuroPendingPayloads.length > 0) {
    const queued = window.__nuroPendingPayloads.splice(0);
    for (const p of queued) resolvePayloadAndOpen(p);
  }
  window.__nuroAppReady = true;

  // Register offline Service Worker cleanly on HTTPS / localhost
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

boot().catch((err) => {
  const main = document.querySelector(".app-shell");
  if (main) {
    main.innerHTML = `<div style="padding:32px;color:#f4efe6;"><h2>Unable to load nuro spikes catalog</h2><p>${escHtml(err.message)}</p></div>`;
  }
});
