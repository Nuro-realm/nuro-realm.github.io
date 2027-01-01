// Interactive nuro Meme Generator + Dope Meme Vault module for the nuro app.
// 100% local/client-side HTML5 Canvas 2D: upload any photo, slap on official nuro masks
// and Nurospikes, pick classic or nuro typography, export crisp PNG or 4s animated clip,
// and share straight to iMessage, Instagram, X, or AirDrop.

export function normalizeMemeCaption(text, fontStyle = "impact") {
  let clean = String(text ?? "")
    .replace(/\u2014/g, " - ")
    .replace(/[\r\t]+/g, " ")
    .slice(0, 140);
  if (fontStyle === "read2") {
    // Enforce lowercase-safe typography rule for Read II display
    clean = clean.replace(/\bN[Uu][Ee]\b/g, "nue");
  }
  return clean;
}

export function computeAspectDimensions(aspectKey, origW = 1080, origH = 1080) {
  if (aspectKey === "1:1") return { w: 1080, h: 1080 };
  if (aspectKey === "4:5") return { w: 1080, h: 1350 };
  if (aspectKey === "9:16") return { w: 1080, h: 1920 };
  const safeW = Math.max(120, Number(origW) || 1080);
  const safeH = Math.max(120, Number(origH) || 1080);
  const scale = Math.min(1080 / Math.max(safeW, safeH), 1.5);
  return {
    w: Math.max(320, Math.round(safeW * scale)),
    h: Math.max(320, Math.round(safeH * scale)),
  };
}

export function createLayerSpec(sticker, canvasW = 1080, canvasH = 1080, placement = "center") {
  const isSpike = sticker.category === "spike" || sticker.category === "badge";
  let x = 0.5;
  let y = 0.48;
  let scale = isSpike ? 0.24 : 0.36;
  let rotation = 0;

  if (placement === "corner") {
    x = 0.82;
    y = 0.22;
    scale = 0.22;
    rotation = -10;
  } else if (placement === "hero") {
    x = 0.5;
    y = 0.46;
    scale = 0.52;
  } else if (placement === "cat_head") {
    x = 0.435;
    y = 0.31;
    scale = 0.19;
    rotation = -10;
  } else if (placement === "offset") {
    x = 0.5 + (Math.random() - 0.5) * 0.18;
    y = 0.46 + (Math.random() - 0.5) * 0.16;
  }

  return {
    uid: `lyr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    stickerId: sticker.id,
    name: sticker.name,
    src: sticker.path,
    category: sticker.category,
    x,
    y,
    scale,
    rotation,
    flipX: false,
    opacity: 1,
    aspectRatio: canvasW && canvasH ? canvasW / canvasH : 1,
  };
}

export function pickSurprisePreset(vault, seedIndex = null) {
  const templates = vault?.templates || [];
  const masks = (vault?.stickers || []).filter((s) => s.category === "persona-mask" || s.category === "3d-mask");
  const spikes = (vault?.stickers || []).filter((s) => s.category === "spike" || s.category === "badge");
  const captions = vault?.caption_presets || [];

  const pick = (arr, offset = 0) => {
    if (!arr.length) return null;
    if (typeof seedIndex === "number") {
      return arr[Math.abs(seedIndex + offset) % arr.length];
    }
    return arr[Math.floor(Math.random() * arr.length)];
  };

  return {
    template: pick(templates, 0),
    mask: pick(masks, 3),
    spike: pick(spikes, 1),
    caption: pick(captions, 2),
  };
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image load failed: ${src}`));
    img.src = src;
  });
}

function wrapCanvasLines(ctx, text, maxWidth) {
  const rawLines = String(text || "").split("\n");
  const out = [];
  for (const raw of rawLines) {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let line = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const test = `${line} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        line = test;
      } else {
        out.push(line);
        line = words[i];
      }
    }
    out.push(line);
  }
  return out;
}

export class NuroMemeStudio {
  constructor(rootEl, vault, showToastFn) {
    this.root = rootEl;
    this.vault = vault;
    this.showToast = showToastFn || (() => {});

    this.subTab = "studio";
    this.stickerFilter = "all";
    this.stillsFilter = "all";

    this.bgMode = "image"; // "image" | "cosmic" | "gold"
    this.bgImage = null;
    this.bgLabel = "Snow Cat (Original)";
    this.aspect = "original";
    this.vibe = "clean";
    this.topText = "";
    this.bottomText = "WHEN YOU STEP INTO THE NURO REALM";
    this.fontStyle = "impact";
    this.textColor = "#ffffff";
    this.fontSizePct = 100;
    this.showWatermark = true;

    this.layers = [];
    this.selectedUid = null;
    this.imgCache = new Map();
    this.dragging = null;
    this.isRecording = false;
    this.watermarkSpikeImg = null;
  }

  async getCachedImage(src) {
    if (this.imgCache.has(src)) return this.imgCache.get(src);
    const img = await loadImage(src);
    this.imgCache.set(src, img);
    return img;
  }

  async init() {
    this.renderShell();
    this.canvas = this.root.querySelector("#meme-canvas");
    this.ctx = this.canvas.getContext("2d");

    // Preload small watermark spike
    const goldSpike = (this.vault.stickers || []).find((s) => s.id === "spike_gold");
    if (goldSpike) {
      try {
        this.watermarkSpikeImg = await this.getCachedImage(goldSpike.path);
      } catch {}
    }

    this.wireEvents();
    this.renderStickerShelf();
    this.renderStillsGrid();
    this.renderVideosGrid();

    // Load default starting scene: original snow cat + canonical nuro mask ready to drag!
    const firstTpl = (this.vault.templates || [])[0];
    if (firstTpl) {
      await this.loadBackgroundFromUrl(firstTpl.path, firstTpl.name);
      const defMask = (this.vault.stickers || []).find((s) => s.id === "mask_01_nuro_default");
      if (defMask) {
        await this.addSticker(defMask, "cat_head");
      }
      if (goldSpike) {
        await this.addSticker(goldSpike, "corner");
      }
      this.selectLayer(this.layers[0]?.uid || null);
    } else {
      this.bgMode = "cosmic";
      this.redraw();
    }
  }

  renderShell() {
    const counts = this.vault.counts || { stills: 0, videos: 0, stickers: 0 };
    const presets = this.vault.caption_presets || [];
    const templates = this.vault.templates || [];

    this.root.innerHTML = `
      <div class="meme-subbar" role="tablist" aria-label="Meme Lab sections">
        <button class="meme-subtab active" data-meme-subtab="studio" type="button" role="tab" aria-selected="true">Make a Meme</button>
        <button class="meme-subtab" data-meme-subtab="stills" type="button" role="tab" aria-selected="false">Dope Stills (${counts.stills})</button>
        <button class="meme-subtab" data-meme-subtab="videos" type="button" role="tab" aria-selected="false">Meme Videos (${counts.videos})</button>
      </div>

      <!-- SUB-VIEW 1: INTERACTIVE MEME GENERATOR -->
      <div id="meme-pane-studio" class="meme-pane active">
        <div class="meme-canvas-stage">
          <canvas id="meme-canvas" class="meme-canvas" width="1080" height="780" aria-label="Interactive nuro meme canvas"></canvas>
          <p class="meme-canvas-hint" id="meme-canvas-hint">Drag any mask or Spike directly on the image. Tap outside to preview clean.</p>
        </div>

        <div class="meme-primary-actions">
          <label class="btn btn-primary btn-sm meme-upload-label">
            <span>Upload Photo</span>
            <input id="meme-photo-upload" type="file" accept="image/*" hidden />
          </label>
          <button class="btn btn-sm" id="btn-meme-surprise" type="button">Surprise Me</button>
          <button class="btn btn-sm" id="btn-meme-share" type="button">Share</button>
          <button class="btn btn-sm" id="btn-meme-download" type="button">Save PNG</button>
        </div>

        <div class="meme-secondary-actions">
          <button class="btn btn-ghost btn-sm" id="btn-meme-copy" type="button">Copy Image</button>
          <button class="btn btn-ghost btn-sm" id="btn-meme-video" type="button">Export 4s Clip</button>
          <button class="btn btn-ghost btn-sm" id="btn-meme-clear-stickers" type="button">Clear Masks</button>
        </div>

        <!-- SELECTED LAYER CONTROLS -->
        <div class="sheet-block meme-layer-bar" id="meme-layer-bar" hidden>
          <div class="meme-layer-head">
            <strong id="meme-layer-name">Selected Sticker</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="chip" id="btn-layer-fit" type="button">Center</button>
              <button class="chip" id="btn-layer-flip" type="button">Flip</button>
              <button class="chip" id="btn-layer-dup" type="button">Clone</button>
              <button class="chip" id="btn-layer-front" type="button">Top</button>
              <button class="chip meme-danger-chip" id="btn-layer-del" type="button">Remove</button>
            </div>
          </div>
          <div class="meme-sliders">
            <label class="meme-slider-row">
              <span>Size</span>
              <input id="layer-scale" type="range" min="8" max="115" value="25" />
            </label>
            <label class="meme-slider-row">
              <span>Tilt</span>
              <input id="layer-rotate" type="range" min="-180" max="180" value="0" />
            </label>
          </div>
        </div>

        <!-- STEP 1: PUT THE MASK OR SPIKE ON IT -->
        <div class="sheet-block">
          <div class="meme-block-head">
            <p class="block-kicker" style="margin:0;">1 · Put a Mask or Spike on It (${counts.stickers} transparent stickers)</p>
          </div>
          <div class="chip-row" style="margin:8px 0 10px;" id="meme-sticker-filters">
            <button class="chip active" data-st-filter="all" type="button">All (${counts.stickers})</button>
            <button class="chip" data-st-filter="persona-mask" type="button">9 Personas</button>
            <button class="chip" data-st-filter="3d-mask" type="button">3D Grail Masks</button>
            <button class="chip" data-st-filter="spike" type="button">Spikes & Stamps</button>
          </div>
          <div class="meme-sticker-shelf" id="meme-sticker-shelf"></div>
        </div>

        <!-- STEP 2: PICK A TEMPLATE OR BACKDROP -->
        <div class="sheet-block">
          <p class="block-kicker">2 · Pick a Template or Upload Your Own Above</p>
          <div class="meme-template-strip" id="meme-template-strip">
            ${templates
              .map(
                (t) => `
              <button class="meme-tpl-btn" data-tpl-src="${escHtml(t.path)}" data-tpl-name="${escHtml(t.name)}" type="button">
                <img src="${escHtml(t.path)}" alt="${escHtml(t.name)}" loading="lazy" />
                <span>${escHtml(t.name)}</span>
              </button>
            `
              )
              .join("")}
            <button class="meme-tpl-btn" data-tpl-backdrop="cosmic" type="button">
              <div class="meme-backdrop-swatch cosmic">nuro</div>
              <span>Cosmic Void</span>
            </button>
            <button class="meme-tpl-btn" data-tpl-backdrop="gold" type="button">
              <div class="meme-backdrop-swatch gold">realm</div>
              <span>Brainbow Glow</span>
            </button>
          </div>
        </div>

        <!-- STEP 3: CAPTION, FONT & FORMAT -->
        <div class="sheet-block">
          <p class="block-kicker">3 · Caption, Font & Format</p>
          <input class="text-input" id="meme-top-text" type="text" placeholder="Top text (optional)" style="width:100%;margin-bottom:8px;" value="${escHtml(this.topText)}" />
          <input class="text-input" id="meme-bottom-text" type="text" placeholder="Bottom punchline" style="width:100%;margin-bottom:10px;" value="${escHtml(this.bottomText)}" />

          <div class="meme-preset-row" id="meme-caption-presets">
            ${presets
              .map(
                (p, idx) =>
                  `<button class="chip" data-cap-idx="${idx}" type="button">${escHtml(p.label)}</button>`
              )
              .join("")}
          </div>

          <div class="meme-options-grid">
            <div>
              <span class="meme-mini-label">Frame</span>
              <div class="chip-row" id="meme-aspect-row">
                <button class="chip active" data-aspect="original" type="button">Original</button>
                <button class="chip" data-aspect="1:1" type="button">1:1</button>
                <button class="chip" data-aspect="4:5" type="button">4:5</button>
                <button class="chip" data-aspect="9:16" type="button">9:16</button>
              </div>
            </div>
            <div>
              <span class="meme-mini-label">Font</span>
              <div class="chip-row" id="meme-font-row">
                <button class="chip active" data-font="impact" type="button">Meme Bold</button>
                <button class="chip" data-font="nueblack" type="button">Nueblack</button>
                <button class="chip" data-font="read2" type="button">Read II</button>
              </div>
            </div>
            <div>
              <span class="meme-mini-label">Vibe</span>
              <div class="chip-row" id="meme-vibe-row">
                <button class="chip active" data-vibe="clean" type="button">Clean</button>
                <button class="chip" data-vibe="golden" type="button">Golden</button>
                <button class="chip" data-vibe="cosmic" type="button">Cosmic</button>
                <button class="chip" data-vibe="noir" type="button">Noir</button>
              </div>
            </div>
            <div>
              <span class="meme-mini-label">Text Color & Stamp</span>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <button class="meme-swatch active" data-color="#ffffff" style="background:#ffffff;" aria-label="White text" type="button"></button>
                <button class="meme-swatch" data-color="#f5d976" style="background:#f5d976;" aria-label="Gold text" type="button"></button>
                <button class="meme-swatch" data-color="#70ffd0" style="background:#70ffd0;" aria-label="Cyan text" type="button"></button>
                <button class="meme-swatch" data-color="#ffc6dc" style="background:#ffc6dc;" aria-label="Pyar pink text" type="button"></button>
                <label class="meme-wm-toggle">
                  <input id="meme-wm-check" type="checkbox" checked />
                  <span>nuro-realm.github.io stamp</span>
                </label>
              </div>
            </div>
          </div>
          <label class="meme-slider-row" style="margin-top:10px;">
            <span>Text Size</span>
            <input id="meme-font-size" type="range" min="65" max="155" value="100" />
          </label>
        </div>
      </div>

      <!-- SUB-VIEW 2: DOPE MEME STILLS VAULT -->
      <div id="meme-pane-stills" class="meme-pane">
        <div class="chip-row" id="meme-stills-filters" style="margin-bottom:12px;">
          <button class="chip active" data-still-tag="all" type="button">All (${counts.stills})</button>
          <button class="chip" data-still-tag="dafuq" type="button">da fuck ova der</button>
          <button class="chip" data-still-tag="masks" type="button">Masks</button>
          <button class="chip" data-still-tag="spike" type="button">The Spike</button>
          <button class="chip" data-still-tag="realm" type="button">nuro Realm</button>
          <button class="chip" data-still-tag="vibes" type="button">Good Vibes</button>
        </div>
        <div class="meme-vault-grid" id="meme-stills-grid"></div>
      </div>

      <!-- SUB-VIEW 3: DOPE MEME VIDEOS VAULT -->
      <div id="meme-pane-videos" class="meme-pane">
        <p style="margin:0 0 12px;font-size:15px;color:var(--muted);">
          Original 109 Hz synth grooves and beat-synced nuro clips ready for Reels, Stories, X, and group chats.
        </p>
        <div class="meme-video-list" id="meme-videos-list"></div>
      </div>
    `;
  }

  switchSubTab(name) {
    this.subTab = name;
    this.root.querySelectorAll(".meme-subtab").forEach((b) => {
      const on = b.dataset.memeSubtab === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    this.root.querySelectorAll(".meme-pane").forEach((p) => {
      p.classList.toggle("active", p.id === `meme-pane-${name}`);
    });
  }

  renderStickerShelf() {
    const shelf = this.root.querySelector("#meme-sticker-shelf");
    const list = (this.vault.stickers || []).filter((s) => {
      if (this.stickerFilter === "all") return true;
      if (this.stickerFilter === "spike") return s.category === "spike" || s.category === "badge";
      return s.category === this.stickerFilter;
    });
    shelf.innerHTML = list
      .map(
        (s) => `
      <button class="meme-sticker-btn" data-add-sticker="${escHtml(s.id)}" type="button" title="${escHtml(s.name)}">
        <img src="${escHtml(s.path)}" alt="${escHtml(s.name)}" loading="lazy" />
        <span>${escHtml(s.name)}</span>
      </button>
    `
      )
      .join("");
  }

  renderStillsGrid() {
    const grid = this.root.querySelector("#meme-stills-grid");
    const items = (this.vault.stills || []).filter((m) => this.stillsFilter === "all" || m.tag === this.stillsFilter);
    grid.innerHTML = items
      .map(
        (m) => `
      <article class="meme-card">
        <div class="meme-card-media">
          <img src="${escHtml(m.path)}" alt="${escHtml(m.title)}" loading="lazy" />
        </div>
        <div class="meme-card-body">
          <h3 class="meme-card-title">${escHtml(m.title)}</h3>
          <p class="meme-card-desc">${escHtml(m.description)}</p>
          <div class="meme-card-actions">
            <button class="chip" data-remix-src="${escHtml(m.path)}" data-remix-title="${escHtml(m.title)}" type="button">Remix</button>
            <button class="chip" data-share-url="${escHtml(m.path)}" data-share-name="${escHtml(m.id)}.jpg" data-share-title="${escHtml(m.title)}" type="button">Share</button>
            <a class="chip" href="${escHtml(m.path)}" download="${escHtml(m.id)}.jpg">Save</a>
          </div>
        </div>
      </article>
    `
      )
      .join("");
  }

  renderVideosGrid() {
    const list = this.root.querySelector("#meme-videos-list");
    const vids = this.vault.videos || [];
    list.innerHTML = vids
      .map(
        (v) => `
      <article class="sheet-block meme-video-card">
        <div class="meme-video-head">
          <strong>${escHtml(v.title)}</strong>
          <span class="tiny-pill">${escHtml(v.duration_s)}s · ${escHtml(v.aspect)}</span>
        </div>
        <p style="margin:0 0 8px;font-size:15px;color:var(--muted);">${escHtml(v.caption)}</p>
        <video class="piece-video" controls playsinline preload="metadata" poster="${escHtml(v.poster)}" src="${escHtml(v.path)}"></video>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <button class="btn btn-primary btn-sm" data-share-url="${escHtml(v.path)}" data-share-name="${escHtml(v.id)}.mp4" data-share-title="${escHtml(v.title)}" type="button">Share Video</button>
          <a class="btn btn-sm" href="${escHtml(v.path)}" download="${escHtml(v.id)}.mp4">Download MP4</a>
        </div>
      </article>
    `
      )
      .join("");
  }

  async loadBackgroundFromUrl(src, label = "Custom") {
    try {
      const img = await this.getCachedImage(src);
      this.bgImage = img;
      this.bgMode = "image";
      this.bgLabel = label;
      this.syncCanvasSize();
      this.redraw();
    } catch {
      this.showToast("Could not load that image");
    }
  }

  async loadBackgroundFromFile(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      this.bgImage = img;
      this.bgMode = "image";
      this.bgLabel = file.name || "Your Photo";
      this.syncCanvasSize();
      this.redraw();
      this.showToast("Photo loaded! Tap any mask below to slap it on.");
    } catch {
      this.showToast("Unsupported image file");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  syncCanvasSize() {
    const origW = this.bgImage ? this.bgImage.naturalWidth || this.bgImage.width : 1080;
    const origH = this.bgImage ? this.bgImage.naturalHeight || this.bgImage.height : 1080;
    const { w, h } = computeAspectDimensions(this.aspect, origW, origH);
    this.canvas.width = w;
    this.canvas.height = h;
  }

  async addSticker(sticker, placement = "center") {
    try {
      await this.getCachedImage(sticker.path);
      const spec = createLayerSpec(sticker, this.canvas.width, this.canvas.height, placement);
      this.layers.push(spec);
      this.selectLayer(spec.uid);
      this.redraw();
    } catch {
      this.showToast("Sticker failed to load");
    }
  }

  getSelectedLayer() {
    return this.layers.find((l) => l.uid === this.selectedUid) || null;
  }

  selectLayer(uid) {
    this.selectedUid = uid;
    const layer = this.getSelectedLayer();
    const bar = this.root.querySelector("#meme-layer-bar");
    if (!bar) return;
    if (!layer) {
      bar.hidden = true;
    } else {
      bar.hidden = false;
      this.root.querySelector("#meme-layer-name").textContent = layer.name;
      this.root.querySelector("#layer-scale").value = String(Math.round(layer.scale * 100));
      this.root.querySelector("#layer-rotate").value = String(Math.round(layer.rotation));
    }
    this.redraw();
  }

  getLayerBox(layer) {
    const img = this.imgCache.get(layer.src);
    const ratio = img && img.width ? img.height / img.width : 1.25;
    const drawW = this.canvas.width * layer.scale;
    const drawH = drawW * ratio;
    const cx = layer.x * this.canvas.width;
    const cy = layer.y * this.canvas.height;
    return { cx, cy, drawW, drawH };
  }

  hitTestLayer(canvasX, canvasY) {
    for (let i = this.layers.length - 1; i >= 0; i -= 1) {
      const layer = this.layers[i];
      const { cx, cy, drawW, drawH } = this.getLayerBox(layer);
      const rad = (-layer.rotation * Math.PI) / 180;
      const dx = canvasX - cx;
      const dy = canvasY - cy;
      const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(rx) <= drawW * 0.55 && Math.abs(ry) <= drawH * 0.55) {
        return layer;
      }
    }
    return null;
  }

  redraw(opts = {}) {
    const { hideSelection = false, animProgress = null } = opts;
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    // 1. Background (with optional gentle animation zoom during 4s clip export)
    const zoom = animProgress !== null ? 1.0 + 0.08 * animProgress : 1.0;

    if (this.bgMode === "cosmic") {
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.35, W * 0.05, W * 0.5, H * 0.5, W * 0.8);
      grad.addColorStop(0, "#1d2b45");
      grad.addColorStop(0.55, "#101222");
      grad.addColorStop(1, "#07070c");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    } else if (this.bgMode === "gold") {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, "#142736");
      grad.addColorStop(0.45, "#42254d");
      grad.addColorStop(0.8, "#b07b22");
      grad.addColorStop(1, "#0e131e");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    } else if (this.bgImage) {
      const img = this.bgImage;
      const sr = img.width / img.height;
      const dr = W / H;
      let dw = W * zoom;
      let dh = H * zoom;
      if (sr > dr) {
        dh = H * zoom;
        dw = dh * sr;
      } else {
        dw = W * zoom;
        dh = dw / sr;
      }
      ctx.save();
      if (this.vibe === "noir") {
        ctx.filter = "grayscale(92%) contrast(1.18)";
      } else if (this.vibe === "golden") {
        ctx.filter = "saturate(1.22) contrast(1.06) sepia(0.14)";
      } else if (this.vibe === "cosmic") {
        ctx.filter = "saturate(1.3) contrast(1.12) hue-rotate(-12deg)";
      }
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.fillStyle = "#101119";
      ctx.fillRect(0, 0, W, H);
    }

    // Vibe color wash
    if (this.vibe === "golden") {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.25, 20, W * 0.5, H * 0.5, W * 0.8);
      g.addColorStop(0, "rgba(212, 175, 55, 0.20)");
      g.addColorStop(1, "rgba(10, 10, 14, 0.28)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (this.vibe === "cosmic") {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "rgba(56, 189, 248, 0.16)");
      g.addColorStop(1, "rgba(168, 85, 247, 0.22)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 2. Stickers / Masks
    for (let idx = 0; idx < this.layers.length; idx += 1) {
      const layer = this.layers[idx];
      const img = this.imgCache.get(layer.src);
      if (!img) continue;
      const { cx, cy, drawW, drawH } = this.getLayerBox(layer);
      let animScale = 1.0;
      let animYOffset = 0;
      if (animProgress !== null) {
        const delay = idx * 0.14;
        const local = Math.max(0, Math.min(1, (animProgress - delay) / 0.35));
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const pop = local <= 0 ? 0.01 : 1 + c3 * Math.pow(local - 1, 3) + c1 * Math.pow(local - 1, 2);
        animScale = pop;
        animYOffset = -H * 0.06 * (1 - local);
      }

      ctx.save();
      ctx.translate(cx, cy + animYOffset);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.scale((layer.flipX ? -1 : 1) * animScale, animScale);
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

      if (!hideSelection && layer.uid === this.selectedUid) {
        ctx.strokeStyle = "#d4af37";
        ctx.lineWidth = Math.max(3, W * 0.004);
        ctx.setLineDash([12, 8]);
        ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
      }
      ctx.restore();
    }

    // 3. Meme Captions
    const topStr = normalizeMemeCaption(this.topText, this.fontStyle).trim();
    const botStr = normalizeMemeCaption(this.bottomText, this.fontStyle).trim();
    const basePx = Math.round(W * 0.062 * (this.fontSizePct / 100));
    const fontFamily =
      this.fontStyle === "nueblack"
        ? '"Nueblack", Georgia, serif'
        : this.fontStyle === "read2"
          ? '"NUE Read II", Georgia, serif'
          : 'Impact, "Arial Black", "Helvetica Neue", sans-serif';
    const weight = this.fontStyle === "impact" ? "900" : "400";

    ctx.font = `${weight} ${basePx}px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(6, Math.round(basePx * 0.14));
    ctx.strokeStyle = "#09090e";
    ctx.fillStyle = this.textColor;

    const maxLineW = W * 0.90;
    const lineStep = Math.round(basePx * 1.15);

    if (topStr) {
      const lines = wrapCanvasLines(ctx, topStr, maxLineW);
      ctx.textBaseline = "top";
      let y = Math.round(H * 0.032);
      for (const ln of lines) {
        ctx.strokeText(ln, W / 2, y);
        ctx.fillText(ln, W / 2, y);
        y += lineStep;
      }
    }

    if (botStr) {
      const lines = wrapCanvasLines(ctx, botStr, maxLineW);
      ctx.textBaseline = "bottom";
      let y = H - Math.round(H * 0.036) - (lines.length - 1) * lineStep;
      for (const ln of lines) {
        ctx.strokeText(ln, W / 2, y);
        ctx.fillText(ln, W / 2, y);
        y += lineStep;
      }
    }

    // 4. Optional subtle nuro-realm.github.io + Gold Nurospike Watermark
    if (this.showWatermark) {
      const wmSize = Math.max(20, Math.round(W * 0.024));
      ctx.save();
      ctx.font = `700 ${wmSize}px "NUE Read II", Georgia, serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(10, 10, 14, 0.85)";
      ctx.fillStyle = "rgba(244, 239, 230, 0.92)";
      const pad = Math.round(W * 0.024);
      const spikeW = Math.round(W * 0.045);
      if (this.watermarkSpikeImg) {
        const sh = spikeW * (this.watermarkSpikeImg.height / this.watermarkSpikeImg.width);
        ctx.drawImage(this.watermarkSpikeImg, W - pad - spikeW, H - pad - sh, spikeW, sh);
        ctx.strokeText("nuro-realm.github.io", W - pad - spikeW - 10, H - pad - 2);
        ctx.fillText("nuro-realm.github.io", W - pad - spikeW - 10, H - pad - 2);
      } else {
        ctx.strokeText("nuro-realm.github.io", W - pad, H - pad);
        ctx.fillText("nuro-realm.github.io", W - pad, H - pad);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  async exportPngBlob() {
    this.redraw({ hideSelection: true });
    const blob = await new Promise((resolve) => this.canvas.toBlob(resolve, "image/png"));
    this.redraw({ hideSelection: false });
    return blob;
  }

  async downloadPng() {
    const blob = await this.exportPngBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nuro-meme-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    this.showToast("Saved crisp PNG meme!");
  }

  async copyPngToClipboard() {
    try {
      const blob = await this.exportPngBlob();
      if (!blob || !navigator.clipboard || typeof ClipboardItem === "undefined") {
        await this.downloadPng();
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      this.showToast("Copied meme to clipboard! Paste anywhere.");
    } catch {
      await this.downloadPng();
    }
  }

  async shareCurrentMeme() {
    try {
      const blob = await this.exportPngBlob();
      if (!blob) return;
      const file = new File([blob], "nuro-realm-meme.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "nuro realm meme",
          text: "made in the nuro meme lab · nuro-realm.github.io",
        });
        this.showToast("Shared!");
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
    await this.downloadPng();
  }

  async shareAssetUrl(url, filename, title) {
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: title || "nuro realm", text: "from the nuro realm · nuro-realm.github.io" });
        this.showToast("Shared!");
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.showToast("Downloaded! Ready to drop in your socials.");
  }

  async exportAnimatedClip() {
    if (this.isRecording) return;
    if (typeof this.canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      this.showToast("Video recording is unsupported in this browser. Saved PNG instead.");
      await this.downloadPng();
      return;
    }
    this.isRecording = true;
    const btn = this.root.querySelector("#btn-meme-video");
    const prevLabel = btn ? btn.textContent : "";
    if (btn) btn.textContent = "Rendering 4s...";

    try {
      const mimeTypes = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
      const mime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const stream = this.canvas.captureStream(24);
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise((resolve) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: mime || "video/webm" }));
      });

      rec.start();
      const durationMs = 3600;
      const start = performance.now();
      await new Promise((resolve) => {
        const tick = (now) => {
          const prog = Math.min(1, (now - start) / durationMs);
          this.redraw({ hideSelection: true, animProgress: prog });
          if (prog < 1) {
            requestAnimationFrame(tick);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(tick);
      });
      rec.stop();
      const blob = await done;
      const ext = (mime || "").includes("mp4") ? "mp4" : "webm";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nuro-meme-clip-${Date.now()}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      this.showToast(`Exported animated ${ext.toUpperCase()} meme clip!`);
    } catch {
      this.showToast("Could not record clip here. Saved PNG instead.");
      await this.downloadPng();
    } finally {
      this.isRecording = false;
      if (btn) btn.textContent = prevLabel;
      this.redraw({ hideSelection: false });
    }
  }

  async runSurprise() {
    const combo = pickSurprisePreset(this.vault);
    if (combo.template) {
      await this.loadBackgroundFromUrl(combo.template.path, combo.template.name);
    }
    this.layers = [];
    if (combo.mask) {
      await this.addSticker(combo.mask, "center");
    }
    if (combo.spike) {
      await this.addSticker(combo.spike, "corner");
    }
    if (combo.caption) {
      this.topText = combo.caption.top;
      this.bottomText = combo.caption.bottom;
      const topEl = this.root.querySelector("#meme-top-text");
      const botEl = this.root.querySelector("#meme-bottom-text");
      if (topEl) topEl.value = this.topText;
      if (botEl) botEl.value = this.bottomText;
    }
    this.selectLayer(this.layers[0]?.uid || null);
    this.redraw();
    this.showToast("Cooked a fresh nuro remix!");
  }

  wireEvents() {
    // Sub-tabs
    this.root.querySelectorAll(".meme-subtab").forEach((btn) => {
      btn.onclick = () => this.switchSubTab(btn.dataset.memeSubtab);
    });

    // Photo upload
    this.root.querySelector("#meme-photo-upload").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) this.loadBackgroundFromFile(file);
      e.target.value = "";
    });

    // Primary / secondary action buttons
    this.root.querySelector("#btn-meme-surprise").onclick = () => this.runSurprise();
    this.root.querySelector("#btn-meme-download").onclick = () => this.downloadPng();
    this.root.querySelector("#btn-meme-share").onclick = () => this.shareCurrentMeme();
    this.root.querySelector("#btn-meme-copy").onclick = () => this.copyPngToClipboard();
    this.root.querySelector("#btn-meme-video").onclick = () => this.exportAnimatedClip();
    this.root.querySelector("#btn-meme-clear-stickers").onclick = () => {
      this.layers = [];
      this.selectLayer(null);
      this.showToast("Cleared all masks and stickers");
    };

    // Delegated clicks inside Meme Lab
    this.root.addEventListener("click", async (e) => {
      const stBtn = e.target.closest("[data-add-sticker]");
      if (stBtn) {
        const sticker = (this.vault.stickers || []).find((s) => s.id === stBtn.dataset.addSticker);
        if (sticker) {
          await this.addSticker(sticker, this.layers.length === 0 ? "center" : "offset");
          this.showToast(`Added ${sticker.name}`);
        }
        return;
      }

      const stFilter = e.target.closest("[data-st-filter]");
      if (stFilter) {
        this.stickerFilter = stFilter.dataset.stFilter;
        this.root.querySelectorAll("[data-st-filter]").forEach((c) => c.classList.toggle("active", c === stFilter));
        this.renderStickerShelf();
        return;
      }

      const tplBtn = e.target.closest("[data-tpl-src]");
      if (tplBtn) {
        await this.loadBackgroundFromUrl(tplBtn.dataset.tplSrc, tplBtn.dataset.tplName);
        this.showToast(`Loaded ${tplBtn.dataset.tplName}`);
        return;
      }

      const bgBtn = e.target.closest("[data-tpl-backdrop]");
      if (bgBtn) {
        this.bgMode = bgBtn.dataset.tplBackdrop;
        this.bgImage = null;
        if (this.aspect === "original") this.aspect = "1:1";
        this.syncCanvasSize();
        this.redraw();
        return;
      }

      const capBtn = e.target.closest("[data-cap-idx]");
      if (capBtn) {
        const preset = (this.vault.caption_presets || [])[Number(capBtn.dataset.capIdx)];
        if (preset) {
          this.topText = preset.top;
          this.bottomText = preset.bottom;
          this.root.querySelector("#meme-top-text").value = this.topText;
          this.root.querySelector("#meme-bottom-text").value = this.bottomText;
          this.redraw();
        }
        return;
      }

      const aspectBtn = e.target.closest("[data-aspect]");
      if (aspectBtn) {
        this.aspect = aspectBtn.dataset.aspect;
        this.root.querySelectorAll("[data-aspect]").forEach((c) => c.classList.toggle("active", c === aspectBtn));
        this.syncCanvasSize();
        this.redraw();
        return;
      }

      const fontBtn = e.target.closest("[data-font]");
      if (fontBtn) {
        this.fontStyle = fontBtn.dataset.font;
        this.root.querySelectorAll("[data-font]").forEach((c) => c.classList.toggle("active", c === fontBtn));
        this.redraw();
        return;
      }

      const vibeBtn = e.target.closest("[data-vibe]");
      if (vibeBtn) {
        this.vibe = vibeBtn.dataset.vibe;
        this.root.querySelectorAll("[data-vibe]").forEach((c) => c.classList.toggle("active", c === vibeBtn));
        this.redraw();
        return;
      }

      const swBtn = e.target.closest("[data-color]");
      if (swBtn) {
        this.textColor = swBtn.dataset.color;
        this.root.querySelectorAll("[data-color]").forEach((c) => c.classList.toggle("active", c === swBtn));
        this.redraw();
        return;
      }

      const stillTag = e.target.closest("[data-still-tag]");
      if (stillTag) {
        this.stillsFilter = stillTag.dataset.stillTag;
        this.root.querySelectorAll("[data-still-tag]").forEach((c) => c.classList.toggle("active", c === stillTag));
        this.renderStillsGrid();
        return;
      }

      const remixBtn = e.target.closest("[data-remix-src]");
      if (remixBtn) {
        this.layers = [];
        this.topText = "";
        this.bottomText = "";
        this.root.querySelector("#meme-top-text").value = "";
        this.root.querySelector("#meme-bottom-text").value = "";
        this.aspect = "original";
        await this.loadBackgroundFromUrl(remixBtn.dataset.remixSrc, remixBtn.dataset.remixTitle);
        this.selectLayer(null);
        this.switchSubTab("studio");
        window.scrollTo({ top: 0, behavior: "smooth" });
        this.showToast("Loaded into Studio! Slap on masks or captions.");
        return;
      }

      const shareBtn = e.target.closest("[data-share-url]");
      if (shareBtn) {
        await this.shareAssetUrl(
          shareBtn.dataset.shareUrl,
          shareBtn.dataset.shareName,
          shareBtn.dataset.shareTitle
        );
      }
    });

    // Live caption & slider controls
    this.root.querySelector("#meme-top-text").addEventListener("input", (e) => {
      this.topText = e.target.value;
      this.redraw();
    });
    this.root.querySelector("#meme-bottom-text").addEventListener("input", (e) => {
      this.bottomText = e.target.value;
      this.redraw();
    });
    this.root.querySelector("#meme-font-size").addEventListener("input", (e) => {
      this.fontSizePct = Number(e.target.value);
      this.redraw();
    });
    this.root.querySelector("#meme-wm-check").addEventListener("change", (e) => {
      this.showWatermark = e.target.checked;
      this.redraw();
    });

    // Selected layer toolbar
    this.root.querySelector("#layer-scale").addEventListener("input", (e) => {
      const l = this.getSelectedLayer();
      if (!l) return;
      l.scale = Number(e.target.value) / 100;
      this.redraw();
    });
    this.root.querySelector("#layer-rotate").addEventListener("input", (e) => {
      const l = this.getSelectedLayer();
      if (!l) return;
      l.rotation = Number(e.target.value);
      this.redraw();
    });
    this.root.querySelector("#btn-layer-fit").onclick = () => {
      const l = this.getSelectedLayer();
      if (!l) return;
      l.x = 0.5;
      l.y = 0.45;
      l.rotation = 0;
      this.selectLayer(l.uid);
    };
    this.root.querySelector("#btn-layer-flip").onclick = () => {
      const l = this.getSelectedLayer();
      if (!l) return;
      l.flipX = !l.flipX;
      this.redraw();
    };
    this.root.querySelector("#btn-layer-dup").onclick = () => {
      const l = this.getSelectedLayer();
      if (!l) return;
      const clone = {
        ...l,
        uid: `lyr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        x: Math.min(0.88, l.x + 0.08),
        y: Math.min(0.88, l.y + 0.06),
      };
      this.layers.push(clone);
      this.selectLayer(clone.uid);
    };
    this.root.querySelector("#btn-layer-front").onclick = () => {
      const idx = this.layers.findIndex((l) => l.uid === this.selectedUid);
      if (idx === -1 || idx === this.layers.length - 1) return;
      const [item] = this.layers.splice(idx, 1);
      this.layers.push(item);
      this.redraw();
    };
    this.root.querySelector("#btn-layer-del").onclick = () => {
      this.layers = this.layers.filter((l) => l.uid !== this.selectedUid);
      this.selectLayer(this.layers[this.layers.length - 1]?.uid || null);
    };

    // Canvas pointer drag interactions (works smoothly on iPhone touch + desktop mouse)
    const toCanvasPt = (ev) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - rect.left) / rect.width) * this.canvas.width,
        y: ((ev.clientY - rect.top) / rect.height) * this.canvas.height,
      };
    };

    this.canvas.addEventListener("pointerdown", (ev) => {
      const pt = toCanvasPt(ev);
      const hit = this.hitTestLayer(pt.x, pt.y);
      if (hit) {
        this.selectLayer(hit.uid);
        this.dragging = {
          uid: hit.uid,
          offsetX: pt.x - hit.x * this.canvas.width,
          offsetY: pt.y - hit.y * this.canvas.height,
        };
        try { this.canvas.setPointerCapture(ev.pointerId); } catch {}
      } else {
        this.selectLayer(null);
      }
    });

    this.canvas.addEventListener("pointermove", (ev) => {
      if (!this.dragging) return;
      const l = this.layers.find((item) => item.uid === this.dragging.uid);
      if (!l) return;
      const pt = toCanvasPt(ev);
      l.x = Math.max(0.03, Math.min(0.97, (pt.x - this.dragging.offsetX) / this.canvas.width));
      l.y = Math.max(0.03, Math.min(0.97, (pt.y - this.dragging.offsetY) / this.canvas.height));
      this.redraw();
    });

    const endDrag = (ev) => {
      if (this.dragging) {
        try { this.canvas.releasePointerCapture(ev.pointerId); } catch {}
        this.dragging = null;
      }
    };
    this.canvas.addEventListener("pointerup", endDrag);
    this.canvas.addEventListener("pointercancel", endDrag);
  }
}
