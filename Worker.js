// ── Config edit these for your own deployment ────────────────────────
const MAX_URL_LENGTH = 500; // max length (chars) allowed for a badge imageUrl
const MAX_DESC_LENGTH = 100; //max length (chars) allowed for a badge description
const MAX_BADGES = 12; // max badges per user — keep AS IS, client only ever shows 12 regardless
const TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days, how long a badge record lives in KV before expiring
const ALLOWED_IMAGE_EXT = /\.(png|jpe?g|gif|webp)(\?.*)?$/i;
const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const STYLE_ENUMS = {
  iconShape: ["circle", "rounded", "square"],
  hoverEffect: ["none", "scale", "glow"],
  popupAnimation: ["fade", "scale", "slide"],
  popupBackgroundMode: ["base", "sample", "edit"],
};

const STYLE_HEX_KEYS = ["glowColor", "popupGradientMain", "popupGradientSecondary", "nameColor"];

// ── KV storage ──────────────────────────────────────────────────────────
async function kvGet(env, key) {
  return env.BADGES_KS.get(key);
}

async function kvPut(env, key, value, opts) {
  return env.BADGES_KS.put(key, value, opts);
}

async function kvDelete(env, key) {
  return env.BADGES_KS.delete(key);
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

function isValidImageUrl(url) {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    if (url.length > MAX_URL_LENGTH) return false;
    return ALLOWED_IMAGE_EXT.test(parsed.pathname) || ALLOWED_IMAGE_EXT.test(url);
  } catch {
    return false;
  }
}

function sanitizeStyle(style) {
  if (!style || typeof style !== "object") return undefined;

  const clean = {};

  for (const key of Object.keys(STYLE_ENUMS)) {
    if (STYLE_ENUMS[key].includes(style[key])) clean[key] = style[key];
  }

  if (typeof style.iconSize === "number" && Number.isFinite(style.iconSize)) {
    clean.iconSize = Math.min(128, Math.max(8, Math.round(style.iconSize)));
  }

  for (const key of STYLE_HEX_KEYS) {
    if (typeof style[key] === "string" && HEX_COLOR.test(style[key])) clean[key] = style[key];
  }

  if (typeof style.appendVencordTag === "boolean") clean.appendVencordTag = style.appendVencordTag;

  if (
    typeof style.firstUsedDate === "string" &&
    style.firstUsedDate.length <= 40 &&
    !isNaN(Date.parse(style.firstUsedDate))
  ) {
    clean.firstUsedDate = style.firstUsedDate;
  }

  return Object.keys(clean).length ? clean : undefined;
}

function isValidBadgeId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 64;
}

async function loadRecord(env, userId) {
  const raw = await kvGet(env, userId);
  if (!raw) return { badges: [], activeId: null, expiresAt: null };
  try {
    const parsed = JSON.parse(raw);
    return {
      badges: Array.isArray(parsed.badges) ? parsed.badges : [],
      activeId: parsed.activeId ?? null,
      expiresAt: parsed.expiresAt ?? null,
    };
  } catch {
    return { badges: [], activeId: null, expiresAt: null };
  }
}

async function saveRecord(env, userId, record) {
  const now = Date.now();
  const expiresAt = new Date(now + TTL_SECONDS * 1000).toISOString();
  const toStore = { badges: record.badges, activeId: record.activeId, expiresAt, writtenAt: new Date(now).toISOString() };
  await kvPut(env, userId, JSON.stringify(toStore), { expirationTtl: TTL_SECONDS });
  return toStore;
}

// ── Router ──────────────────────────────────────────────────────────────

async function routeRequest(request, env, url) {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders() });
  }

  if (request.method === "GET") {
    // Show — public, unauthenticated.
    const userId = url.searchParams.get("userId");
    if (!userId) return json({ error: "Missing userId" }, 400);

    const record = await loadRecord(env, userId);
    if (!record.badges.length) return json({ badges: [], activeId: null });

    const active = record.badges.find(b => b.id === record.activeId) || record.badges[0];

    return json({
      badges: record.badges,
      activeId: active.id,
      expiresAt: record.expiresAt,
      imageUrl: active.imageUrl,
      description: active.description,
      ...(active.style ? { style: active.style } : {}),
    });
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    const { userId } = body;
    if (!userId || typeof userId !== "string") {
      return json({ error: "Missing userId" }, 400);
    }

    const action = body.action || "setBadge";

    if (action === "setBadge") {
      const { imageUrl, description, style } = body;
      let { badgeId } = body;

      if (!imageUrl || !isValidImageUrl(imageUrl)) {
        return json({ error: "Missing or invalid imageUrl (must be http(s) image link)" }, 400);
      }
      if (badgeId !== undefined && !isValidBadgeId(badgeId)) {
        return json({ error: "Invalid badgeId" }, 400);
      }

      const desc = (description || "Custom Badge").toString().slice(0, MAX_DESC_LENGTH);
      const cleanStyle = sanitizeStyle(style);

      const record = await loadRecord(env, userId);

      if (!badgeId) badgeId = record.activeId || `srv_${crypto.randomUUID()}`;

      const idx = record.badges.findIndex(b => b.id === badgeId);
      const entry = { id: badgeId, imageUrl, description: desc, ...(cleanStyle ? { style: cleanStyle } : {}) };

      if (idx === -1) {
        if (record.badges.length >= MAX_BADGES) {
          return json({ error: `Badge limit reached (${MAX_BADGES})` }, 400);
        }
        record.badges.push(entry);
      } else {
        record.badges[idx] = entry;
      }

      if (!record.activeId) record.activeId = badgeId;

      const saved = await saveRecord(env, userId, record);
      return json({ ok: true, badgeId, ...saved });
    }

    if (action === "setActiveBadge") {
      const { badgeId } = body;
      if (!isValidBadgeId(badgeId)) return json({ error: "Missing or invalid badgeId" }, 400);

      const record = await loadRecord(env, userId);
      if (!record.badges.some(b => b.id === badgeId)) {
        return json({ error: "No such badge for this user" }, 404);
      }

      record.activeId = badgeId;
      const saved = await saveRecord(env, userId, record);
      return json({ ok: true, ...saved });
    }

    if (action === "deleteBadge") {
      const { badgeId } = body;
      if (!isValidBadgeId(badgeId)) return json({ error: "Missing or invalid badgeId" }, 400);

      const record = await loadRecord(env, userId);
      const remaining = record.badges.filter(b => b.id !== badgeId);

      if (!remaining.length) {
        await kvDelete(env, userId);
        return json({ ok: true, badges: [], activeId: null, expiresAt: null });
      }

      const nextActive = record.activeId === badgeId ? remaining[0].id : record.activeId;
      const saved = await saveRecord(env, userId, { badges: remaining, activeId: nextActive });
      return json({ ok: true, ...saved });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  }

  return json({ error: "Method not allowed" }, 405);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      return await routeRequest(request, env, url);
    } catch (err) {
      console.error("Unhandled worker error:", err && err.stack ? err.stack : err);
      const isQuotaError = err && typeof err.message === "string" && err.message.includes("limit exceeded");
      const message = isQuotaError
        ? "The service is temporarily over its storage quota. Please try again in a bit."
        : "Something went wrong on our end. Please try again.";
      return new Response(JSON.stringify({ error: message }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...corsHeaders() },
      });
    }
  },
};
