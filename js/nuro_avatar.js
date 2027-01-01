// Living digital avatar guide for nuro spikes.
// Renders calm ambient realm-color waves around nuro's real masked portrait.
// Strictly respects prefers-reduced-motion and stays well under 1 Hz (zero strobing).

export class NuroAvatarGuide {
  constructor(canvasEl, photoEl, statusEl) {
    this.canvas = canvasEl;
    this.photo = photoEl;
    this.statusEl = statusEl;
    this.ctx = canvasEl ? canvasEl.getContext("2d") : null;
    this.accent = "#d4af37";
    this.mode = "idle"; // idle | scanning | speaking | thinking
    this.t = 0;
    this.raf = 0;
    this.reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.start();
  }

  setRealmColor(hex) {
    if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
      this.accent = hex;
      document.documentElement.style.setProperty("--realm-accent", hex);
    }
  }

  setMode(mode, label) {
    this.mode = mode;
    if (this.statusEl && label) {
      this.statusEl.textContent = label;
    }
    if (this.reduced) {
      this.drawFrame(0);
    }
  }

  start() {
    if (!this.ctx || !this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 224;
    this.canvas.width = size * dpr;
    this.canvas.height = size * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.reduced) {
      this.drawFrame(0);
      return;
    }

    const tick = () => {
      // Calm 0.55 Hz drift (well below any flicker threshold)
      const speed = this.mode === "speaking" ? 0.032 : this.mode === "scanning" ? 0.024 : 0.012;
      this.t += speed;
      this.drawFrame(this.t);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  drawFrame(phase) {
    const ctx = this.ctx;
    if (!ctx) return;
    const cx = 112;
    const cy = 112;
    ctx.clearRect(0, 0, 224, 224);

    // Outer soft realm aura
    const pulse = Math.sin(phase) * (this.mode === "speaking" ? 5 : 2.5);
    const grad = ctx.createRadialGradient(cx, cy, 74, cx, cy, 108 + pulse);
    grad.addColorStop(0, this.hexAlpha(this.accent, 0.34));
    grad.addColorStop(0.65, this.hexAlpha("#d4af37", 0.14));
    grad.addColorStop(1, "rgba(10, 10, 14, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 108 + pulse, 0, Math.PI * 2);
    ctx.fill();

    // Organic action-potential ring stroke
    ctx.strokeStyle = this.hexAlpha(this.accent, 0.78);
    ctx.lineWidth = 2;
    ctx.beginPath();
    const steps = 96;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wave =
        Math.sin(a * 3 + phase) * (this.mode === "speaking" ? 3.2 : 1.5) +
        Math.cos(a * 5 - phase * 0.7) * 1.1;
      const r = 93 + wave;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Thin inner gold orbital line
    ctx.strokeStyle = "rgba(212, 175, 55, 0.42)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 88, phase * 0.4, phase * 0.4 + Math.PI * 1.45);
    ctx.stroke();
  }

  hexAlpha(hex, alpha) {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) || 212;
    const g = parseInt(clean.slice(2, 4), 16) || 175;
    const b = parseInt(clean.slice(4, 6), 16) || 55;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}

export function buildPersonalizedGreeting(pass, scannedCount, totalSpikes) {
  const name = pass?.guestName ? `, ${pass.guestName}` : "";
  if (!pass) {
    return {
      title: "i am nuro. welcome to the spikes.",
      line: "Point your iPhone at any Spike card on the wall to hear the story behind the piece, watch the film, or solve the riddle.",
    };
  }
  if (scannedCount === 0) {
    return {
      title: `welcome${name}.`,
      line: `${pass.greetingLead} Scan your first Spike on the wall or walk the Book of Spikes below. Audio stays off until you tap play.`,
    };
  }
  if (scannedCount >= totalSpikes) {
    return {
      title: `you walked all ${totalSpikes} spikes${name}.`,
      line: "Every cairn in the room has been witnessed. Spike 49 stays open for whatever you build next.",
    };
  }
  return {
    title: `${scannedCount} of ${totalSpikes} spikes witnessed${name}.`,
    line: `${pass.greetingLead} Ready for the next canvas? Tap Scan a Spike whenever you step up to a piece.`,
  };
}
