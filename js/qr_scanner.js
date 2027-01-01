// Live iPhone camera Spike QR scanner + native SwiftUI AVFoundation bridge + universal Spike URI parser.

function normalizeWorkId(rawId) {
  const m = String(rawId || "").trim().toLowerCase().match(/^n-?(\d{1,3})$/i);
  if (m) return `n${m[1].padStart(3, "0")}`;
  return String(rawId || "").trim().toLowerCase();
}

export function parseSpikePayload(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return null;

  // Reject unsafe URI schemes explicitly
  if (/^(javascript|file|data|vbscript|bitcoin|ethereum):/i.test(raw)) {
    return { error: "Unsupported URI scheme refused for safety." };
  }

  // 1. Custom native deep link: nurospikes://spike/<id>?pass=... or nurospikes://work/<id>?pass=...
  if (/^nurospikes:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase();
      const idSeg = u.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
      const pass = u.searchParams.get("pass") || u.searchParams.get("code") || "";
      const guest = u.searchParams.get("guest") || "";
      const sig = u.searchParams.get("sig") || "";
      if (host === "spike" && idSeg) return { kind: "spike", id: idSeg, pass, guest, sig };
      if (host === "work" && idSeg) return { kind: "work", id: normalizeWorkId(idSeg), pass, guest, sig };
      if (pass) return { kind: "pass", pass, guest, sig };
    } catch {
      const customMatch = raw.match(/^nurospikes:\/\/(spike|work)\/([a-z0-9_-]+)/i);
      if (customMatch) {
        const k = customMatch[1].toLowerCase();
        return { kind: k, id: k === "work" ? normalizeWorkId(customMatch[2]) : customMatch[2].toLowerCase() };
      }
    }
  }

  // 2. Canonical Spike URN: urn:nuro:spike:work-n005 or urn:nuro:spike:lead-with-love
  const urnMatch = raw.match(/^urn:nuro:spike:(work-)?([a-z0-9_-]+)$/i);
  if (urnMatch) {
    return {
      kind: urnMatch[1] ? "work" : "spike",
      id: urnMatch[1] ? normalizeWorkId(urnMatch[2]) : urnMatch[2].toLowerCase(),
    };
  }

  // 3. HTTP/HTTPS URL query params (?spike=... or ?work=... plus optional ?pass=...&guest=...)
  if (/^https?:\/\//i.test(raw) || raw.startsWith("?")) {
    try {
      const baseOrigin = typeof window !== "undefined" && window.location && window.location.origin !== "null"
        ? window.location.origin
        : "https://nuro-realm.github.io";
      const u = raw.startsWith("?") ? new URL(raw, baseOrigin) : new URL(raw);
      const sp = u.searchParams.get("spike");
      const wk = u.searchParams.get("work");
      const pass = u.searchParams.get("pass") || u.searchParams.get("code") || "";
      const guest = u.searchParams.get("guest") || "";
      const sig = u.searchParams.get("sig") || "";
      if (sp) return { kind: "spike", id: sp.trim().toLowerCase(), pass, guest, sig };
      if (wk) return { kind: "work", id: normalizeWorkId(wk), pass, guest, sig };
      if (pass) return { kind: "pass", pass, guest, sig };
    } catch {
      // Fall through to plain code lookup
    }
  }

  // 4. Plain catalog number (N-005 / N005 / 005) or Spike number (01..18, 49) or slug
  const workNum = raw.match(/^n-?(\d{1,3})$/i);
  if (workNum) {
    const padded = workNum[1].padStart(3, "0");
    return { kind: "work", id: `n${padded}` };
  }

  const spikeNum = raw.match(/^(?:spike\s*#?\s*)?(\d{1,2})$/i);
  if (spikeNum) {
    return { kind: "spike_number", number: spikeNum[1].padStart(2, "0") };
  }

  // 5. Pass code directly (NURO-VIP-2027, etc.)
  if (/^NURO-[A-Z]+-2027$/i.test(raw)) {
    return { kind: "pass", pass: raw.toUpperCase() };
  }

  // 6. Direct slug or title search fallback
  return { kind: "query", query: raw };
}

export class SpikeCameraScanner {
  constructor(videoEl, statusEl, onDecoded) {
    this.video = videoEl;
    this.status = statusEl;
    this.onDecoded = onDecoded;
    this.stream = null;
    this.raf = 0;
    this.active = false;
    this.detector = null;
    this.lastDecoded = "";
    this.lastDecodedAt = 0;
    this.lastAttempt = 0;
    this.canvas = null;
    this.context = null;
  }

  hasNativeSwiftBridge() {
    return Boolean(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nuroScanner);
  }

  async start() {
    // Inside the native SwiftUI TestFlight shell, invoke Apple's hardware AVFoundation QR scanner directly
    if (this.hasNativeSwiftBridge()) {
      this.setStatus("Opening native iPhone camera scanner...");
      window.webkit.messageHandlers.nuroScanner.postMessage({ action: "start" });
      return true;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.setStatus(
        "Camera preview requires HTTPS (or localhost) in Safari. You can still scan any 4x6 card directly with your iPhone Camera app, or tap a Spike below."
      );
      return false;
    }

    try {
      this.setStatus("Requesting rear camera for Spike QR scan...");
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.video.classList.add("live");
      this.active = true;

      if ("BarcodeDetector" in window) {
        try {
          this.detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        } catch {
          this.detector = null;
        }
      }
      if (this.detector || typeof window.jsQR === "function") {
        this.setStatus("Camera live. Center one Spike QR inside the gold frame and hold still.");
        this.scanLoop();
      } else {
        this.setStatus(
          "Camera live. Point the built-in iPhone Camera app at any 4x6 wall card to jump straight in, or tap a Spike code below."
        );
      }
      return true;
    } catch (err) {
      this.setStatus(
        `Camera access unavailable (${err.name || "blocked"}). Point your iPhone Camera app at any gallery card, or use the Spike keypad below.`
      );
      return false;
    }
  }

  scanLoop() {
    if (!this.active) return;
    const step = async () => {
      if (!this.active) return;
      const now = performance.now();
      if (now - this.lastAttempt < 160) {
        this.raf = requestAnimationFrame(step);
        return;
      }
      this.lastAttempt = now;
      try {
        if (this.video.readyState >= 2) {
          const raw = await this.detectRaw();
          const stamp = Date.now();
          if (raw && (raw !== this.lastDecoded || stamp - this.lastDecodedAt > 2500)) {
            this.lastDecoded = raw;
            this.lastDecodedAt = stamp;
            this.stop();
            this.onDecoded(raw);
            return;
          }
        }
      } catch {
        // Ignore single-frame detection hiccup
      }
      if (this.active) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  async detectRaw() {
    if (this.detector) {
      try {
        const codes = await this.detector.detect(this.video);
        if (codes && codes.length > 0) return codes[0].rawValue || "";
        return "";
      } catch {
        // Some WebKit builds expose BarcodeDetector but fail at decode time. Fall through to jsQR.
        this.detector = null;
      }
    }
    if (typeof window.jsQR !== "function") return "";
    const vw = this.video.videoWidth || 0;
    const vh = this.video.videoHeight || 0;
    if (!vw || !vh) return "";
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.context = this.canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!this.context) return "";
    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(vw, vh));
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.context.drawImage(this.video, 0, 0, w, h);
    const frame = this.context.getImageData(0, 0, w, h);
    const hit = window.jsQR(frame.data, w, h, { inversionAttempts: "attemptBoth" });
    return hit && hit.data ? hit.data : "";
  }

  stop() {
    this.active = false;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.classList.remove("live");
    }
  }

  setStatus(msg) {
    if (this.status) this.status.textContent = msg;
  }
}
