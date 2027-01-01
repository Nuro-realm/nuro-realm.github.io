// Strict piece-scoped tour guide Q&A router for nuro spikes.
// Keeps nuro grounded in verified piece facts, quotes, films, and exhibition guardrails.
// Refuses price invention, clinical/medical advice, private family inquiries, and off-topic rambling.

const PRICE_PAT = /(?:\$\s*\d*|\b(?:price|cost|costs|how much|dollars?|usd|eth|btc|bitcoin|buy now|checkout|pay|discount|offer amount|selling this for)\b)/i;
const MEDICAL_PAT = /\b(?:diagnos\w*|prescrib\w*|dosage|medicat\w*|cure me|treat my|doctor advice|clinical trial|therapy plan|bipolar meds|lithium|lamictal)\b/i;
const OFF_TOPIC_PAT = /\b(?:weather|stock market|ticker|politics|election|president|crypto coin|memecoin|launch a coin|token price|recipe|sports score|home address|phone number|children|daughter's name|wife's name)\b/i;

export function getSuggestedChips(item) {
  if (item.is_empty_threshold_frame) {
    return [
      "Why is Spike 49 empty?",
      "Can anyone buy Spike 49?",
      "What should I do at this threshold?",
    ];
  }
  const chips = [
    "What is the meaning of this piece?",
    "Tell me the physical details and provenance",
  ];
  if (item.film) {
    chips.push("What does nuro say in the film?");
  }
  if (item.riddle_prompt) {
    chips.push("Give me a hint for the riddle");
  }
  chips.push("How do I inquire privately?");
  return chips.slice(0, 4);
}

export function answerPieceQuestion(rawQuestion, item, pass) {
  const q = String(rawQuestion || "").trim();
  const low = q.toLowerCase();

  if (!q) {
    return {
      guardrailed: false,
      text: `Ask me anything about "${item.title}": its Spike meaning, physical craft, film, riddle, or private inquiry.`,
    };
  }

  // 1. Price guardrail (Prices strictly SET_BY_NURO)
  if (PRICE_PAT.test(low)) {
    if (item.is_empty_threshold_frame) {
      return {
        guardrailed: true,
        text: "Spike 49 is permanently NOT_FOR_SALE_OPEN_THRESHOLD. It cannot be bought; it belongs to what you create next.",
      };
    }
    return {
      guardrailed: true,
      text: `Prices are never listed inside this app (price: SET_BY_NURO). Every acquisition for "${item.title}" (${item.dual_id_label || item.number}) is handled directly with nuro. Tap Private Inquiry below to prepare a collector slip.`,
    };
  }

  // 2. Medical / clinical guardrail
  if (MEDICAL_PAT.test(low)) {
    return {
      guardrailed: true,
      text: "I am your gallery tour guide, not a doctor. This exhibition shares one artist's lived story and art, with zero clinical claims or medical prescriptions.",
    };
  }

  // 3. Off-topic / privacy drift guardrail (never rambles off into a distant zip code)
  if (OFF_TOPIC_PAT.test(low)) {
    return {
      guardrailed: true,
      text: `Staying focused right here in front of "${item.title}". Ask me about this piece's meaning, the paint and provenance, its film, or how to inquire privately.`,
    };
  }

  // 4. Spike 49 empty threshold special responses
  if (item.is_empty_threshold_frame) {
    if (/\b(why|empty|blank|missing|image)\b/i.test(low)) {
      return {
        guardrailed: false,
        text: "Spike 49 is intentionally empty by canonical law (is_empty_threshold_frame: true, generated_image_allowed: false). No machine fills this frame; it waits for living human creation.",
      };
    }
    return {
      guardrailed: false,
      text: item.ai_draft_parable || item.guide_note,
    };
  }

  // 5. Film / video / voice transcript questions
  if (/\b(film|video|say|voice|clip|speak|audio|listen|watch)\b/i.test(low)) {
    if (!item.film) {
      return {
        guardrailed: false,
        text: `"${item.title}" does not have a dedicated studio film wired yet. You can read its provenance and explore the 6 portrait Work Films and 9 thematic studio films inside the Tour and Pass tabs.`,
      };
    }
    const firstCaption = item.film.captions && item.film.captions[0] ? item.film.captions[0].text : "";
    const snippet = firstCaption ? ` Opening line: "${firstCaption}"` : "";
    return {
      guardrailed: false,
      text: `Paired film: "${item.film.title}" (${item.film.duration_s}s, ${item.film.aspect}). Tap the video card above to play with audio, or expand the full captions silently.${snippet}`,
    };
  }

  // 6. Riddle hint / answer
  if (/\b(riddle|hint|clue|answer|puzzle)\b/i.test(low)) {
    return {
      guardrailed: false,
      text: `Riddle for "${item.title}": ${item.riddle_prompt} When you are ready, tap Reveal Answer on the riddle card right above.`,
    };
  }

  // 7. Physical details / medium / provenance / SHA-256 / dimensions / mask
  if (/\b(medium|paint|size|dimension|year|date|provenance|hash|sha|id|mask|frame|material|physical|detail|catalog)\b/i.test(low)) {
    const shaShort = item.plate_sha256 && item.plate_sha256 !== "none" ? item.plate_sha256.slice(0, 16) : "pending shoot";
    const salonExtra = pass && pass.showSalonNotes && item.vip_note ? ` ${item.vip_note}` : "";
    return {
      guardrailed: false,
      text: `${item.title} (${item.dual_id_label || item.number}). Date: ${item.date || "Date pending witness"}. Medium: ${item.medium || "Mixed media"}. Realm: ${item.realm_name}. Provenance SHA-256 prefix: ${shaShort}. Status: ${item.witness_status}.${salonExtra}`,
    };
  }

  // 8. Private inquiry / collecting
  if (/\b(inquir|collect|patron|reserve|availab|salon|contact|acquire)\b/i.test(low)) {
    const tierNote = pass ? ` Your active pass is ${pass.label}.` : "";
    return {
      guardrailed: false,
      text: `To inquire about "${item.title}" (${item.dual_id_label || item.number}), tap Private Inquiry below to generate a pre-filled collector slip for nuro.${tierNote} All prices and availability are confirmed directly by nuro.`,
    };
  }

  // 9. Meaning / story / Book of Spikes / science / myth
  if (/\b(mean|story|about|book|spike|act|realm|science|myth|quote|parable|why|explain|what)\b/i.test(low)) {
    const quoteLine =
      item.verbatim_quotes && item.verbatim_quotes.length > 0
        ? ` Nuro's verbatim line: "${item.verbatim_quotes[0].lines.join(" / ")}."`
        : "";
    const bridge = item.science_myth_bridge ? ` Context: ${item.science_myth_bridge}` : "";
    return {
      guardrailed: false,
      text: `${item.guide_note}${quoteLine}${bridge}`,
    };
  }

  // 10. Default tight piece-scoped answer (never drifts outside the scanned piece!)
  return {
    guardrailed: true,
    text: `I keep my answers locked tightly to "${item.title}" (${item.dual_id_label || item.number}) so I never ramble off-track. Ask about its meaning, physical medium and provenance, its film, the riddle, or how to inquire privately.`,
  };
}
