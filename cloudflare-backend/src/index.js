/**
 * Tradición Performer Inventory — Cloudflare Worker Backend
 * Uses Cloudflare D1 (SQLite), R2 (Image Storage), and Cron Triggers (Daily Digest Email).
 * 100% independent of Google Sheets and Google Apps Script.
 */

const DEFAULT_DIGEST_RECIPIENTS = "rodriguez2113@gmail.com,darienl140@gmail.com";

const DEFAULT_DROPDOWN_OPTIONS = {
  types: ["Bomba", "Danza", "Equipment", "General", "Instruments", "Plena", "Practice", "Props"],
  locations: [
    "Office",
    "Plastic Shed Backyard",
    "Shed Left Wall",
    "Shed Right Wall",
    "Shed Row 1 Floor",
    "Shed Row 2",
    "Shed Row 3",
    "Storage Cabinet",
    "Storage Cabinet Side",
    "With Performer",
    "Wood Shed Backyard"
  ],
  statuses: [
    "Yes. I got it",
    "I returned it",
    "I never received it.",
    "I lost it and need to replace it",
    "I loaned it to another performer (See Notes)",
    "I damaged it and need to replace it",
    "I cannot read the label ID.",
    "Yes, I have the item with a different number. (See Performer Notes)"
  ],
  sexes: ["All", "Boy", "Girl", "Man", "Woman"]
};

async function ensureAppSettingsTable(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS app_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();
}

async function getDropdownOptions(db) {
  await ensureAppSettingsTable(db);
  const savedRow = await db
    .prepare("SELECT setting_value FROM app_settings WHERE setting_key = 'dropdown_options'")
    .first();

  let saved = null;
  if (savedRow && savedRow.setting_value) {
    try {
      saved = JSON.parse(savedRow.setting_value);
    } catch {
      saved = null;
    }
  }

  // Build baseline merged with distinct existing item values for any category not yet customized
  const result = {
    types: Array.isArray(saved && saved.types) ? saved.types : null,
    locations: Array.isArray(saved && saved.locations) ? saved.locations : null,
    statuses: Array.isArray(saved && saved.statuses) ? saved.statuses : null,
    sexes: Array.isArray(saved && saved.sexes) ? saved.sexes : null
  };

  if (!result.types) {
    const { results } = await db.prepare("SELECT DISTINCT TRIM(type) AS v FROM inventory_items WHERE type IS NOT NULL AND TRIM(type) != '' AND TRIM(type) != '-'").all();
    const set = new Set([...DEFAULT_DROPDOWN_OPTIONS.types, ...(results || []).map(r => r.v).filter(Boolean)]);
    result.types = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }
  if (!result.locations) {
    const { results } = await db.prepare("SELECT DISTINCT TRIM(location) AS v FROM inventory_items WHERE location IS NOT NULL AND TRIM(location) != '' AND TRIM(location) != 'N/A'").all();
    const set = new Set([...DEFAULT_DROPDOWN_OPTIONS.locations, ...(results || []).map(r => r.v).filter(Boolean)]);
    result.locations = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }
  if (!result.statuses) {
    result.statuses = [...DEFAULT_DROPDOWN_OPTIONS.statuses];
  }
  if (!result.sexes) {
    const { results } = await db.prepare("SELECT DISTINCT TRIM(sex) AS v FROM inventory_items WHERE sex IS NOT NULL AND TRIM(sex) != ''").all();
    const set = new Set([...DEFAULT_DROPDOWN_OPTIONS.sexes, ...(results || []).map(r => r.v).filter(Boolean)]);
    result.sexes = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }

  return result;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatEmailToName(email) {
  if (!email) return "Performer";
  const parts = String(email).split("@")[0].split(".");
  return parts.map(p => (p ? p.charAt(0).toUpperCase() + p.slice(1) : "")).join(" ").trim() || "Performer";
}

function formatEasternTimestamp(date = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function formatEasternDateLabel(date = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "long",
      day: "numeric",
      year: "numeric"
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function mapItemRow(row) {
  return {
    rowIndex: row.row_index,
    id: row.item_id || "N/A",
    description: row.description || "Unlabeled Costume/Prop",
    picUrl: row.pic_url || "",
    cost: row.cost || "N/A",
    status: row.status || "-",
    notes: row.notes || "",
    assigned: (row.assigned || "").trim().toLowerCase(),
    type: row.type || "General",
    location: row.location || "N/A",
    sex: row.sex || ""
  };
}

function mapPerformerRow(row) {
  return {
    email: (row.email || "").trim().toLowerCase(),
    name: row.name || formatEmailToName(row.email),
    role: row.role || "Dancer",
    gender: row.gender || "",
    excluded: Boolean(row.excluded)
  };
}

async function isAdmin(db, email, pin) {
  if (pin !== undefined && pin !== null && String(pin).trim() !== "") {
    const p = String(pin).trim();
    if (p.charAt(0) === "3") return true;
    if (p.charAt(0) === "2") return false;
  }
  if (!email) return false;
  const cleanEmail = String(email).trim().toLowerCase();

  const row = await db
    .prepare("SELECT pin, role FROM performers WHERE email = ?")
    .bind(cleanEmail)
    .first();

  if (row) {
    const rowPin = String(row.pin || "").trim();
    if (rowPin.charAt(0) === "3") return true;
    const role = String(row.role || "").trim().toLowerCase();
    if (role.includes("admin") || role.includes("director")) return true;
  }

  return false;
}

async function getPerformerName(db, email) {
  if (!email) return "";
  const clean = String(email).trim().toLowerCase();
  const row = await db
    .prepare("SELECT name FROM performers WHERE email = ?")
    .bind(clean)
    .first();
  return row && row.name ? row.name : "";
}

async function formatAssigneeForDigest(db, email) {
  if (!email) return "Unassigned";
  const clean = String(email).trim().toLowerCase();
  if (!clean || clean === "-" || clean === "unassigned" || clean === "available") {
    return "Unassigned";
  }
  const name = await getPerformerName(db, clean);
  return name ? `${name} (${clean})` : clean;
}

async function getAllInventory(db) {
  const { results } = await db
    .prepare("SELECT * FROM inventory_items ORDER BY row_index ASC")
    .all();
  return (results || []).map(mapItemRow);
}

async function getPerformerInventory(db, email) {
  if (!email) return [];
  const clean = String(email).trim().toLowerCase();
  const { results } = await db
    .prepare("SELECT * FROM inventory_items WHERE LOWER(TRIM(assigned)) = ? ORDER BY row_index ASC")
    .bind(clean)
    .all();
  return (results || []).map(mapItemRow);
}

async function getPerformersList(db) {
  const { results: perfRows } = await db
    .prepare("SELECT * FROM performers ORDER BY name COLLATE NOCASE ASC")
    .all();

  const byEmail = new Map();
  for (const r of perfRows || []) {
    const mapped = mapPerformerRow(r);
    if (mapped.email) byEmail.set(mapped.email, mapped);
  }

  // Also include any email found in inventory_items.assigned that isn't yet in performers
  const { results: assignedRows } = await db
    .prepare("SELECT DISTINCT LOWER(TRIM(assigned)) AS email FROM inventory_items WHERE assigned LIKE '%@%'")
    .all();

  for (const r of assignedRows || []) {
    const em = (r.email || "").trim().toLowerCase();
    if (em && !byEmail.has(em)) {
      byEmail.set(em, {
        email: em,
        name: formatEmailToName(em),
        role: "Dancer",
        gender: "",
        excluded: false
      });
    }
  }

  return Array.from(byEmail.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function getInitialLoadData(db, email, requestOrigin) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  let isAdminUser = false;
  let items = [];
  let performersList = [];
  let performerName = "";
  let errorMsg = "";

  if (cleanEmail) {
    try {
      isAdminUser = await isAdmin(db, cleanEmail);
      performerName = (await getPerformerName(db, cleanEmail)) || (isAdminUser ? "Director" : formatEmailToName(cleanEmail));
      if (isAdminUser) {
        items = await getAllInventory(db);
        performersList = await getPerformersList(db);
      } else {
        items = await getPerformerInventory(db, cleanEmail);
      }
    } catch (err) {
      errorMsg = err.message || String(err);
    }
  }

  let dropdownOptions = null;
  try {
    dropdownOptions = await getDropdownOptions(db);
  } catch (err) {
    console.warn("Failed loading dropdownOptions:", err);
  }

  return {
    email: cleanEmail,
    isAdminUser,
    items,
    performersList,
    performerName,
    dropdownOptions,
    errorMsg,
    webAppUrl: requestOrigin || ""
  };
}

async function logFieldChange(db, { itemId, description, field, oldValue, newValue, actorEmail, actorName }) {
  const timestamp = formatEasternTimestamp(new Date());
  await db
    .prepare(
      `INSERT INTO daily_change_log (timestamp, item_id, description, field_changed, old_value, new_value, actor_name, actor_email, digest_sent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    )
    .bind(
      timestamp,
      String(itemId || "N/A"),
      String(description || "Unlabeled Costume/Prop"),
      String(field || "Field"),
      String(oldValue !== undefined && oldValue !== null && oldValue !== "" ? oldValue : "-"),
      String(newValue !== undefined && newValue !== null && newValue !== "" ? newValue : "-"),
      String(actorName || "Performer"),
      String(actorEmail || "unknown")
    )
    .run();
}

async function savePictureToR2(env, base64Data, fileName, workerOrigin) {
  const parts = String(base64Data).split(",");
  if (parts.length < 2) {
    throw new Error("Invalid base64 image payload.");
  }
  const metaMatch = parts[0].match(/^data:([^;]+);base64$/i);
  const contentType = metaMatch ? metaMatch[1] : "image/jpeg";

  const safeName = String(fileName || "item.jpg").replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `items/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

  if (env.IMAGES_BUCKET) {
    const binaryStr = atob(parts[1]);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    await env.IMAGES_BUCKET.put(key, bytes.buffer, {
      httpMetadata: { contentType }
    });
    return `${workerOrigin.replace(/\/$/, "")}/images/${key}`;
  }

  // Fallback when R2 is not yet enabled on the Cloudflare account: persist in D1 uploaded_images table
  await env.DB
    .prepare(
      `CREATE TABLE IF NOT EXISTS uploaded_images (
        image_key TEXT PRIMARY KEY,
        content_type TEXT NOT NULL DEFAULT 'image/jpeg',
        data_base64 TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();
  await env.DB
    .prepare(
      `INSERT OR REPLACE INTO uploaded_images (image_key, content_type, data_base64, created_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)`
    )
    .bind(key, contentType, parts[1])
    .run();

  return `${workerOrigin.replace(/\/$/, "")}/images/${key}`;
}

async function sendEmailViaResend(env, { to, subject, html }) {
  if (!env.RESEND_API_KEY) {
    return {
      sent: false,
      skipped: true,
      reason: "RESEND_API_KEY secret is not configured in Cloudflare Worker."
    };
  }

  const recipients = Array.isArray(to)
    ? to
    : String(to)
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);

  const from = env.EMAIL_FROM || "Tradicion Inventory <onboarding@resend.dev>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: recipients,
      subject,
      html
    })
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`Resend API error (${res.status}): ${bodyText}`);
  }

  let parsed = {};
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    parsed = { raw: bodyText };
  }
  return { sent: true, id: parsed.id || null, recipients };
}

async function sendDailyChangesDigest(env) {
  const { results: pending } = await env.DB
    .prepare("SELECT * FROM daily_change_log WHERE digest_sent = 0 ORDER BY id ASC")
    .all();

  if (!pending || pending.length === 0) {
    return { sent: false, reason: "No changes recorded today." };
  }

  // Group changes by item (item_id + description)
  const itemsMap = new Map();
  for (const ch of pending) {
    const key = `${ch.item_id || "N/A"}||${ch.description || "Item"}`;
    if (!itemsMap.has(key)) {
      itemsMap.set(key, {
        itemId: ch.item_id || "N/A",
        description: ch.description || "Unlabeled Costume/Prop",
        events: []
      });
    }
    itemsMap.get(key).events.push(ch);
  }

  const dateLabel = formatEasternDateLabel(new Date());
  const subject = `📋 Tradición Inventory Daily Changes Report — ${dateLabel} (${pending.length} update${pending.length === 1 ? "" : "s"})`;

  let itemsHtml = "";
  for (const group of itemsMap.values()) {
    let rowsHtml = "";
    for (const ev of group.events) {
      let badgeColor = "#3b82f6";
      if (ev.field_changed === "ASSIGN TO") badgeColor = "#d97706";
      else if (ev.field_changed === "Item Status") badgeColor = "#16a34a";
      else if (ev.field_changed === "Performer Notes") badgeColor = "#7c3aed";

      const actorDisplay =
        ev.actor_email && ev.actor_email !== "unknown"
          ? `<strong>${escapeHtml(ev.actor_name)}</strong> <span style="color:#64748b;">(${escapeHtml(ev.actor_email)})</span>`
          : `<strong>${escapeHtml(ev.actor_name)}</strong>`;

      rowsHtml += `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 10px; font-size: 13px; white-space: nowrap;">
            <span style="background-color: ${badgeColor}; color: #ffffff; padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 11px; text-transform: uppercase;">${escapeHtml(ev.field_changed)}</span>
          </td>
          <td style="padding: 10px; font-size: 13px; color: #64748b;">${escapeHtml(ev.old_value)}</td>
          <td style="padding: 10px; font-size: 13px; font-weight: 700; color: #0f172a;">&rarr; ${escapeHtml(ev.new_value)}</td>
          <td style="padding: 10px; font-size: 13px; color: #334155;">${actorDisplay}</td>
          <td style="padding: 10px; font-size: 12px; color: #64748b; white-space: nowrap;">${escapeHtml(ev.timestamp)}</td>
        </tr>
      `;
    }

    itemsHtml += `
      <div style="margin-bottom: 22px; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background-color: #ffffff;">
        <div style="background-color: #0f172a; color: #ffffff; padding: 10px 15px;">
          <span style="font-weight: 700; font-size: 15px;"><span style="color: #f5c542;">ID #${escapeHtml(group.itemId)}</span> &mdash; ${escapeHtml(group.description)}</span>
        </div>
        <table style="width: 100%; border-collapse: collapse; text-align: left;">
          <thead>
            <tr style="background-color: #f8fafc; border-bottom: 1px solid #cbd5e1; font-size: 11px; color: #475569; text-transform: uppercase;">
              <th style="padding: 8px 10px;">Field</th>
              <th style="padding: 8px 10px;">Previous</th>
              <th style="padding: 8px 10px;">New Value</th>
              <th style="padding: 8px 10px;">Changed By</th>
              <th style="padding: 8px 10px;">Time</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }

  const html = `
    <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 780px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #f8fafc;">
      <div style="text-align: center; border-bottom: 2px solid #ef4444; padding-bottom: 15px; margin-bottom: 20px;">
        <h2 style="color: #0f172a; margin: 0; font-size: 22px; font-weight: 800;">Tradición Inventory &mdash; Daily Changes Digest</h2>
        <p style="color: #475569; margin: 5px 0 0 0; font-size: 14px;">Summary of updates to <strong>ASSIGN TO</strong>, <strong>Item Status</strong>, and <strong>Performer Notes</strong> for ${escapeHtml(dateLabel)}</p>
      </div>
      ${itemsHtml}
      <div style="margin-top: 25px; text-align: center; border-top: 1px solid #cbd5e1; padding-top: 15px; font-size: 12px; color: #64748b;">
        <p style="margin: 0;">Salsa Guy Richmond, LLC / Tradición Dance Company</p>
        <p style="color: #ef4444; font-weight: bold; margin: 4px 0 0 0;">Smile, Jesus loves you 🙂</p>
      </div>
    </div>
  `;

  const recipients = env.DIGEST_RECIPIENTS || DEFAULT_DIGEST_RECIPIENTS;
  const emailResult = await sendEmailViaResend(env, { to: recipients, subject, html });

  if (emailResult.sent) {
    const maxId = pending[pending.length - 1].id;
    await env.DB.prepare("UPDATE daily_change_log SET digest_sent = 1 WHERE id <= ? AND digest_sent = 0")
      .bind(maxId)
      .run();
  }

  return {
    ...emailResult,
    count: pending.length,
    recipients
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const workerOrigin = url.origin;

    try {
      // 1. Health Check
      if (request.method === "GET" && url.pathname === "/health") {
        const itemCountRow = await env.DB.prepare("SELECT COUNT(*) AS count FROM inventory_items").first();
        const perfCountRow = await env.DB.prepare("SELECT COUNT(*) AS count FROM performers").first();
        const pendingLogRow = await env.DB.prepare("SELECT COUNT(*) AS count FROM daily_change_log WHERE digest_sent = 0").first();
        return jsonResponse({
          status: "ok",
          backend: "Cloudflare Workers + D1 + R2",
          itemsCount: itemCountRow ? itemCountRow.count : 0,
          performersCount: perfCountRow ? perfCountRow.count : 0,
          pendingDailyChanges: pendingLogRow ? pendingLogRow.count : 0
        });
      }

      // 2. Serve Uploaded Images (R2 first, D1 uploaded_images fallback)
      if (request.method === "GET" && url.pathname.startsWith("/images/")) {
        const key = decodeURIComponent(url.pathname.slice("/images/".length));
        if (env.IMAGES_BUCKET) {
          const obj = await env.IMAGES_BUCKET.get(key);
          if (obj) {
            const headers = new Headers(CORS_HEADERS);
            obj.writeHttpMetadata(headers);
            headers.set("Cache-Control", "public, max-age=31536000, immutable");
            return new Response(obj.body, { headers });
          }
        }
        const imgRow = await env.DB
          .prepare("SELECT content_type, data_base64 FROM uploaded_images WHERE image_key = ?")
          .bind(key)
          .first();
        if (!imgRow || !imgRow.data_base64) {
          return new Response("Image not found", { status: 404, headers: CORS_HEADERS });
        }
        const binaryStr = atob(imgRow.data_base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        return new Response(bytes, {
          headers: {
            ...CORS_HEADERS,
            "Content-Type": imgRow.content_type || "image/jpeg",
            "Cache-Control": "public, max-age=31536000, immutable"
          }
        });
      }

      // 3. GET REST API Actions
      if (request.method === "GET") {
        const action = (url.searchParams.get("action") || "").trim();
        let email = (url.searchParams.get("email") || "").trim().toLowerCase();
        const rawId = (url.searchParams.get("id") || "").trim();

        if (!email && rawId) {
          try {
            let b64 = rawId.replace(/-/g, "+").replace(/_/g, "/");
            while (b64.length % 4 !== 0) b64 += "=";
            email = atob(b64).trim().toLowerCase();
          } catch {
            // ignore invalid base64
          }
        }

        if (action === "getInitialData") {
          const data = await getInitialLoadData(env.DB, email, workerOrigin);
          return jsonResponse(data);
        }

        if (action === "getPerformerInventoryForAdmin") {
          const pin = (url.searchParams.get("pin") || "").trim();
          const allowed = await isAdmin(env.DB, email, pin);
          if (!allowed) {
            return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
          }
          const selectedEmail = (url.searchParams.get("selectedEmail") || "all").trim().toLowerCase();
          if (!selectedEmail || selectedEmail === "all") {
            return jsonResponse(await getAllInventory(env.DB));
          }
          if (selectedEmail === "unassigned") {
            const all = await getAllInventory(env.DB);
            return jsonResponse(all.filter(item => !item.assigned || !item.assigned.includes("@")));
          }
          return jsonResponse(await getPerformerInventory(env.DB, selectedEmail));
        }

        if (action === "getDropdownOptions") {
          const options = await getDropdownOptions(env.DB);
          return jsonResponse({ success: true, dropdownOptions: options });
        }

        return jsonResponse({
          service: "Tradición Performer Inventory API (Cloudflare Workers + D1 + R2)",
          endpoints: ["GET /health", "GET /?action=getInitialData&email=...", "GET /?action=getDropdownOptions", "POST /"]
        });
      }

      // 4. POST REST API Actions
      if (request.method !== "POST") {
        return jsonResponse({ success: false, error: "Method not allowed" }, 405);
      }

      const postData = await request.json();
      const action = postData.action;

      // LOGIN
      if (action === "login") {
        const cleanEmail = String(postData.email || "").trim().toLowerCase();
        const pinStr = String(postData.pin || "").trim();

        if (!cleanEmail || !pinStr) {
          return jsonResponse({ success: false, error: "Credentials missing. Email and PIN required." });
        }

        const userRow = await env.DB
          .prepare("SELECT * FROM performers WHERE email = ?")
          .bind(cleanEmail)
          .first();

        if (!userRow) {
          return jsonResponse({
            success: false,
            error: `I see you are writing from ${postData.email}, but I don't see that email in our performer records. Reenter your email.`
          });
        }

        if (String(userRow.pin || "").trim() !== pinStr) {
          return jsonResponse({
            success: false,
            error: `I see you are writing from ${postData.email}, but I don't see that code associated to that email in our performer records. Carajo, did you forget your code?`
          });
        }

        const roleStr = String(userRow.role || "Dancer").trim();
        const isAdminUser =
          pinStr.charAt(0) === "3" ||
          roleStr.toLowerCase().includes("director") ||
          roleStr.toLowerCase().includes("admin");

        const initialData = await getInitialLoadData(env.DB, cleanEmail, workerOrigin);

        return jsonResponse({
          success: true,
          user: {
            success: true,
            email: cleanEmail,
            name: userRow.name || formatEmailToName(cleanEmail),
            performerId: "TD-" + cleanEmail.slice(0, 4).toUpperCase(),
            clearance: isAdminUser ? "director" : "performer",
            gender: userRow.gender || "",
            title: roleStr
          },
          initialData
        });
      }

      // UPDATE ITEM STATUS & PERFORMER NOTES
      if (action === "updateStatus") {
        const rowIndex = parseInt(postData.rowIndex, 10);
        const expectedId = String(postData.expectedId || "").trim();
        const newStatus = String(postData.newStatus !== undefined && postData.newStatus !== null ? postData.newStatus : "-").trim() || "-";
        const newNotes = String(postData.performerNotes !== undefined && postData.performerNotes !== null ? postData.performerNotes : "").trim();

        let itemRow = null;
        if (!Number.isNaN(rowIndex) && rowIndex > 0) {
          itemRow = await env.DB.prepare("SELECT * FROM inventory_items WHERE row_index = ?").bind(rowIndex).first();
        }
        if ((!itemRow || (expectedId && itemRow.item_id !== expectedId)) && expectedId) {
          itemRow = await env.DB.prepare("SELECT * FROM inventory_items WHERE item_id = ? LIMIT 1").bind(expectedId).first();
        }

        if (!itemRow) {
          return jsonResponse({ success: false, error: `Data Integrity Error: Item ID '${expectedId}' could not be located.` });
        }

        const oldStatus = String(itemRow.status || "-").trim() || "-";
        const oldNotes = String(itemRow.notes || "").trim();

        await env.DB
          .prepare("UPDATE inventory_items SET status = ?, notes = ?, updated_at = CURRENT_TIMESTAMP WHERE row_index = ?")
          .bind(newStatus, newNotes, itemRow.row_index)
          .run();

        const whoEmail = String(postData.actorEmail || itemRow.assigned || "unknown").trim().toLowerCase();
        const whoName =
          String(postData.actorName || "").trim() ||
          (await getPerformerName(env.DB, whoEmail)) ||
          (whoEmail !== "unknown" ? formatEmailToName(whoEmail) : "Performer");

        if (oldStatus !== newStatus) {
          await logFieldChange(env.DB, {
            itemId: itemRow.item_id || expectedId || "N/A",
            description: itemRow.description,
            field: "Item Status",
            oldValue: oldStatus,
            newValue: newStatus,
            actorEmail: whoEmail,
            actorName: whoName
          });
        }

        if (oldNotes !== newNotes) {
          await logFieldChange(env.DB, {
            itemId: itemRow.item_id || expectedId || "N/A",
            description: itemRow.description,
            field: "Performer Notes",
            oldValue: oldNotes || "(empty)",
            newValue: newNotes || "(empty)",
            actorEmail: whoEmail,
            actorName: whoName
          });
        }

        return jsonResponse({ success: true, resolvedRowIndex: itemRow.row_index });
      }

      // ASSIGN ITEMS (Single or Batch)
      if (action === "assignItems" || action === "assignItem") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }

        const items = Array.isArray(postData.items)
          ? postData.items
          : [{ rowIndex: postData.rowIndex, id: postData.expectedId || postData.id, assigned: postData.performerEmail }];

        const actorEmail = String(postData.adminEmail || "").trim().toLowerCase();
        const actorName = (await getPerformerName(env.DB, actorEmail)) || (actorEmail ? formatEmailToName(actorEmail) : "Administrator");

        let updatedCount = 0;
        for (const it of items) {
          const targetPerformer = String(it.assigned !== undefined ? it.assigned : postData.performerEmail || "")
            .trim()
            .toLowerCase();
          const rowIndex = parseInt(it.rowIndex, 10);
          const expectedId = String(it.id || "").trim();

          let itemRow = null;
          if (!Number.isNaN(rowIndex) && rowIndex > 0) {
            itemRow = await env.DB.prepare("SELECT * FROM inventory_items WHERE row_index = ?").bind(rowIndex).first();
          }
          if ((!itemRow || (expectedId && itemRow.item_id !== expectedId)) && expectedId) {
            itemRow = await env.DB.prepare("SELECT * FROM inventory_items WHERE item_id = ? LIMIT 1").bind(expectedId).first();
          }

          if (itemRow) {
            const oldAssigned = String(itemRow.assigned || "").trim().toLowerCase();
            await env.DB
              .prepare("UPDATE inventory_items SET assigned = ?, updated_at = CURRENT_TIMESTAMP WHERE row_index = ?")
              .bind(targetPerformer, itemRow.row_index)
              .run();
            updatedCount++;

            if (oldAssigned !== targetPerformer) {
              await logFieldChange(env.DB, {
                itemId: itemRow.item_id || expectedId || "N/A",
                description: itemRow.description,
                field: "ASSIGN TO",
                oldValue: await formatAssigneeForDigest(env.DB, oldAssigned),
                newValue: await formatAssigneeForDigest(env.DB, targetPerformer),
                actorEmail,
                actorName
              });
            }
          }
        }

        return jsonResponse({ success: true, updated: updatedCount });
      }

      // UPLOAD / ADD / UPDATE INVENTORY ITEMS (with R2 Image Upload)
      if (action === "uploadInventory") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }

        const items = Array.isArray(postData.items) ? postData.items : [];
        const actorEmail = String(postData.adminEmail || "").trim().toLowerCase();
        const actorName = (await getPerformerName(env.DB, actorEmail)) || (actorEmail ? formatEmailToName(actorEmail) : "Administrator");

        let addedCount = 0;
        let updatedCount = 0;

        for (const item of items) {
          let picUrl = item.picUrl;
          if (item.pictureData && item.pictureName) {
            picUrl = await savePictureToR2(env, item.pictureData, item.pictureName, workerOrigin);
          }

          let itemId = String(item.id || "").trim();
          let existing = null;

          if (!item.alwaysAppend && itemId) {
            existing = await env.DB
              .prepare("SELECT * FROM inventory_items WHERE item_id = ? LIMIT 1")
              .bind(itemId)
              .first();
          }

          if (existing) {
            const nextDesc = item.description !== undefined ? String(item.description).trim() : existing.description;
            const nextPic = picUrl !== undefined ? String(picUrl).trim() : existing.pic_url;
            const nextCost = item.cost !== undefined ? String(item.cost).trim() : existing.cost;
            const nextStatus = item.status !== undefined ? String(item.status).trim() || "-" : existing.status;
            const nextNotes = item.notes !== undefined ? String(item.notes).trim() : existing.notes;
            const nextAssigned = item.assigned !== undefined ? String(item.assigned).trim().toLowerCase() : existing.assigned;
            const nextType = item.type !== undefined ? String(item.type).trim() : existing.type;
            const nextLocation = item.location !== undefined ? String(item.location).trim() : existing.location;
            const nextSex = item.sex !== undefined ? String(item.sex).trim() : existing.sex;

            await env.DB
              .prepare(
                `UPDATE inventory_items
                 SET description = ?, pic_url = ?, cost = ?, status = ?, notes = ?, assigned = ?, type = ?, location = ?, sex = ?, updated_at = CURRENT_TIMESTAMP
                 WHERE row_index = ?`
              )
              .bind(nextDesc, nextPic, nextCost, nextStatus, nextNotes, nextAssigned, nextType, nextLocation, nextSex, existing.row_index)
              .run();

            if (String(existing.assigned || "").trim().toLowerCase() !== nextAssigned) {
              await logFieldChange(env.DB, {
                itemId: existing.item_id || itemId || "N/A",
                description: nextDesc,
                field: "ASSIGN TO",
                oldValue: await formatAssigneeForDigest(env.DB, existing.assigned),
                newValue: await formatAssigneeForDigest(env.DB, nextAssigned),
                actorEmail,
                actorName
              });
            }
            if (String(existing.status || "-").trim() !== nextStatus) {
              await logFieldChange(env.DB, {
                itemId: existing.item_id || itemId || "N/A",
                description: nextDesc,
                field: "Item Status",
                oldValue: existing.status || "-",
                newValue: nextStatus,
                actorEmail,
                actorName
              });
            }
            if (String(existing.notes || "").trim() !== nextNotes) {
              await logFieldChange(env.DB, {
                itemId: existing.item_id || itemId || "N/A",
                description: nextDesc,
                field: "Performer Notes",
                oldValue: existing.notes || "(empty)",
                newValue: nextNotes || "(empty)",
                actorEmail,
                actorName
              });
            }

            updatedCount++;
          } else {
            if (!itemId) {
              const maxRow = await env.DB.prepare("SELECT MAX(row_index) AS m FROM inventory_items").first();
              itemId = String((maxRow && maxRow.m ? maxRow.m : 0) + 1);
            }
            const desc = String(item.description || "Unlabeled Costume/Prop").trim();
            const assigned = String(item.assigned || "").trim().toLowerCase();
            const status = String(item.status || "-").trim() || "-";
            const notes = String(item.notes || "").trim();

            await env.DB
              .prepare(
                `INSERT INTO inventory_items (item_id, description, pic_url, cost, status, notes, assigned, type, location, sex)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(
                itemId,
                desc,
                String(picUrl || "").trim(),
                String(item.cost || "").trim(),
                status,
                notes,
                assigned,
                String(item.type || "General").trim(),
                String(item.location || "").trim(),
                String(item.sex || "").trim()
              )
              .run();

            if (assigned) {
              await logFieldChange(env.DB, {
                itemId,
                description: desc,
                field: "ASSIGN TO",
                oldValue: "Unassigned",
                newValue: await formatAssigneeForDigest(env.DB, assigned),
                actorEmail,
                actorName
              });
            }
            addedCount++;
          }
        }

        return jsonResponse({ success: true, added: addedCount, updated: updatedCount });
      }

      // ADD / UPDATE PERFORMER
      if (action === "addPerformer") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }
        const perf = postData.performer || {};
        const cleanEmail = String(perf.email || "").trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes("@")) {
          return jsonResponse({ success: false, error: "Please enter a valid email address." });
        }
        const cleanName = String(perf.name || formatEmailToName(cleanEmail)).trim();
        const cleanPin = perf.pin ? String(perf.pin).trim() : "20" + Math.floor(10 + Math.random() * 90);
        const cleanRole = String(perf.role || perf.title || "Dancer").trim();
        const cleanGender = String(perf.gender || "").trim();

        const existing = await env.DB.prepare("SELECT email FROM performers WHERE email = ?").bind(cleanEmail).first();
        if (existing) {
          await env.DB
            .prepare("UPDATE performers SET name = ?, pin = ?, role = ?, gender = ?, excluded = 0, updated_at = CURRENT_TIMESTAMP WHERE email = ?")
            .bind(cleanName, cleanPin, cleanRole, cleanGender, cleanEmail)
            .run();
        } else {
          await env.DB
            .prepare("INSERT INTO performers (email, name, pin, role, gender, excluded) VALUES (?, ?, ?, ?, ?, 0)")
            .bind(cleanEmail, cleanName, cleanPin, cleanRole, cleanGender)
            .run();
        }

        return jsonResponse({
          success: true,
          added: !existing,
          updated: Boolean(existing),
          performer: { email: cleanEmail, name: cleanName, pin: cleanPin, role: cleanRole, gender: cleanGender, excluded: false }
        });
      }

      // EXCLUDE / RE-INCLUDE PERFORMER
      if (action === "excludePerformer" || action === "toggleExcludePerformer") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }
        const cleanEmail = String(postData.performerEmail || "").trim().toLowerCase();
        if (!cleanEmail) {
          return jsonResponse({ success: false, error: "Target performer email is required." });
        }
        const shouldExclude = postData.excluded === true || postData.excluded === "true" ? 1 : 0;

        const existing = await env.DB.prepare("SELECT email FROM performers WHERE email = ?").bind(cleanEmail).first();
        if (existing) {
          await env.DB
            .prepare("UPDATE performers SET excluded = ?, updated_at = CURRENT_TIMESTAMP WHERE email = ?")
            .bind(shouldExclude, cleanEmail)
            .run();
        } else {
          await env.DB
            .prepare("INSERT INTO performers (email, name, pin, role, excluded) VALUES (?, ?, '2026', 'Dancer', ?)")
            .bind(cleanEmail, formatEmailToName(cleanEmail), shouldExclude)
            .run();
        }

        return jsonResponse({ success: true, email: cleanEmail, excluded: Boolean(shouldExclude) });
      }

      // REQUEST ACCESS LINK
      if (action === "requestAccessLink") {
        const cleanEmail = String(postData.email || "").trim().toLowerCase();
        if (!cleanEmail) {
          return jsonResponse({ success: false, error: "Please enter a valid email address." });
        }

        const adminCheck = await isAdmin(env.DB, cleanEmail);
        if (!adminCheck) {
          const items = await getPerformerInventory(env.DB, cleanEmail);
          const perf = await env.DB.prepare("SELECT email FROM performers WHERE email = ?").bind(cleanEmail).first();
          if (items.length === 0 && !perf) {
            return jsonResponse({
              success: false,
              error: "This email is not registered in our inventory database or has no items currently checked out."
            });
          }
        }

        const portalBase = env.PORTAL_URL || "https://salsarichmond.github.io/05-InventorySGR/ai_studio_standalone_index.html";
        const base64Id = btoa(cleanEmail).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const accessLink = `${portalBase}?id=${base64Id}`;
        const performerName = (await getPerformerName(env.DB, cleanEmail)) || formatEmailToName(cleanEmail);

        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
            <h2 style="color: #0f172a; text-align: center; margin-top: 0;">Tradición Dance Company</h2>
            <p style="font-size: 15px; color: #334155;">Hola <strong>${escapeHtml(performerName)}</strong>,</p>
            <p style="font-size: 15px; color: #475569;">Use the secure button below to access your private inventory list:</p>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${escapeHtml(accessLink)}" style="background-color: #ef4444; color: #ffffff; text-decoration: none; padding: 12px 28px; font-weight: bold; border-radius: 8px; display: inline-block;">
                Access My Private Inventory Portal
              </a>
            </div>
            <p style="font-size: 12px; color: #94a3b8; text-align: center;">Salsa Guy Richmond, LLC / Tradición Dance Company — Smile, Jesus loves you 🙂</p>
          </div>
        `;

        const mailRes = await sendEmailViaResend(env, {
          to: cleanEmail,
          subject: "🔑 Your Secure Access Link: Tradición Costume & Prop Inventory",
          html
        });

        if (mailRes.sent) {
          return jsonResponse({ success: true, message: "We have emailed your secure access link to: " + cleanEmail });
        }
        return jsonResponse({
          success: true,
          message: "Direct access link ready (configure RESEND_API_KEY to email automatically): " + accessLink
        });
      }

      // EMAIL FILTERED INVENTORY LIST
      if (action === "emailFilteredList") {
        const recipientEmail = String(postData.recipientEmail || "").trim().toLowerCase();
        if (!recipientEmail) {
          return jsonResponse({ success: false, error: "Recipient email is required." });
        }

        const items = Array.isArray(postData.items) ? postData.items : [];
        const performerName = (await getPerformerName(env.DB, recipientEmail)) || formatEmailToName(recipientEmail);
        let rowsHtml = "";
        for (const item of items) {
          rowsHtml += `
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 10px; font-weight: bold;">${escapeHtml(item.id || "N/A")}</td>
              <td style="padding: 10px;">${escapeHtml(item.description || "")}</td>
              <td style="padding: 10px;">${escapeHtml(item.status || "-")}</td>
              <td style="padding: 10px;">${escapeHtml(item.notes || "")}</td>
              <td style="padding: 10px;">${escapeHtml(item.location || "N/A")}</td>
            </tr>
          `;
        }

        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
            <h2 style="margin-top: 0; color: #0f172a;">Tradición Costume &amp; Prop Checklist</h2>
            <p>Hola <strong>${escapeHtml(performerName)}</strong>! Filtered by Type: <strong>${escapeHtml(postData.filterType || "all")}</strong> | Status: <strong>${escapeHtml(postData.statusFilter || "all")}</strong></p>
            <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
              <thead><tr style="background: #f1f5f9;"><th style="padding: 8px;">ID</th><th style="padding: 8px;">Description</th><th style="padding: 8px;">Status</th><th style="padding: 8px;">Notes</th><th style="padding: 8px;">Location</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;

        const mailRes = await sendEmailViaResend(env, {
          to: recipientEmail,
          subject: `Tradición Inventory Checklist — ${performerName}`,
          html
        });

        if (!mailRes.sent) {
          return jsonResponse({ success: false, error: mailRes.reason || "Email provider not configured." });
        }
        return jsonResponse({ success: true, message: "Email sent successfully to: " + recipientEmail });
      }

      // EDIT EXISTING ITEM (All fields, Admin only)
      if (action === "editItem") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }

        const item = postData.item || {};
        const rowIndex = parseInt(item.rowIndex !== undefined ? item.rowIndex : postData.rowIndex, 10);
        if (Number.isNaN(rowIndex) || rowIndex <= 0) {
          return jsonResponse({ success: false, error: "Invalid item rowIndex for edit." }, 400);
        }

        const existing = await env.DB.prepare("SELECT * FROM inventory_items WHERE row_index = ?").bind(rowIndex).first();
        if (!existing) {
          return jsonResponse({ success: false, error: "Item not found in database." }, 404);
        }

        let nextPic = item.picUrl !== undefined ? String(item.picUrl).trim() : existing.pic_url;
        if (item.pictureData && item.pictureName) {
          nextPic = await savePictureToR2(env, item.pictureData, item.pictureName, workerOrigin);
        }

        const nextId = item.id !== undefined ? String(item.id).trim() : existing.item_id;
        const nextDesc = item.description !== undefined ? String(item.description).trim() : existing.description;
        if (!nextDesc) {
          return jsonResponse({ success: false, error: "Item description is required." }, 400);
        }
        const nextCost = item.cost !== undefined ? String(item.cost).trim() : existing.cost;
        const nextStatus = item.status !== undefined ? String(item.status).trim() || "-" : existing.status;
        const nextNotes = item.notes !== undefined ? String(item.notes).trim() : existing.notes;
        const nextAssigned = item.assigned !== undefined ? String(item.assigned).trim().toLowerCase() : existing.assigned;
        const nextType = item.type !== undefined ? String(item.type).trim() : existing.type;
        const nextLocation = item.location !== undefined ? String(item.location).trim() : existing.location;
        const nextSex = item.sex !== undefined ? String(item.sex).trim() : existing.sex;

        await env.DB
          .prepare(
            `UPDATE inventory_items
             SET item_id = ?, description = ?, pic_url = ?, cost = ?, status = ?, notes = ?, assigned = ?, type = ?, location = ?, sex = ?, updated_at = CURRENT_TIMESTAMP
             WHERE row_index = ?`
          )
          .bind(nextId, nextDesc, nextPic, nextCost, nextStatus, nextNotes, nextAssigned, nextType, nextLocation, nextSex, rowIndex)
          .run();

        const actorEmail = String(postData.adminEmail || "").trim().toLowerCase();
        const actorName = (await getPerformerName(env.DB, actorEmail)) || (actorEmail ? formatEmailToName(actorEmail) : "Administrator");

        if (String(existing.assigned || "").trim().toLowerCase() !== nextAssigned) {
          await logFieldChange(env.DB, {
            itemId: nextId || "N/A",
            description: nextDesc,
            field: "ASSIGN TO",
            oldValue: await formatAssigneeForDigest(env.DB, existing.assigned),
            newValue: await formatAssigneeForDigest(env.DB, nextAssigned),
            actorEmail,
            actorName
          });
        }
        if (String(existing.status || "-").trim() !== nextStatus) {
          await logFieldChange(env.DB, {
            itemId: nextId || "N/A",
            description: nextDesc,
            field: "Item Status",
            oldValue: existing.status || "-",
            newValue: nextStatus,
            actorEmail,
            actorName
          });
        }
        if (String(existing.notes || "").trim() !== nextNotes) {
          await logFieldChange(env.DB, {
            itemId: nextId || "N/A",
            description: nextDesc,
            field: "Performer Notes",
            oldValue: existing.notes || "(empty)",
            newValue: nextNotes || "(empty)",
            actorEmail,
            actorName
          });
        }

        const updatedRow = await env.DB.prepare("SELECT * FROM inventory_items WHERE row_index = ?").bind(rowIndex).first();
        return jsonResponse({ success: true, item: mapItemRow(updatedRow) });
      }

      // DELETE ITEM (Admin only)
      if (action === "deleteItem") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }
        const rowIndex = parseInt(postData.rowIndex, 10);
        if (Number.isNaN(rowIndex) || rowIndex <= 0) {
          return jsonResponse({ success: false, error: "Invalid rowIndex for deletion." }, 400);
        }
        await env.DB.prepare("DELETE FROM inventory_items WHERE row_index = ?").bind(rowIndex).run();
        return jsonResponse({ success: true, deletedRowIndex: rowIndex });
      }

      // SAVE / EDIT DROPDOWN OPTIONS (Admin only)
      if (action === "saveDropdownOptions") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }
        const category = String(postData.category || "").trim();
        const validCategories = ["types", "locations", "statuses", "sexes"];
        if (!validCategories.includes(category)) {
          return jsonResponse({ success: false, error: "Invalid dropdown category: " + category }, 400);
        }
        const rawOptions = Array.isArray(postData.options) ? postData.options : [];
        const cleanOptions = [];
        const seen = new Set();
        for (const opt of rawOptions) {
          const val = String(opt || "").trim();
          if (val && !seen.has(val)) {
            seen.add(val);
            cleanOptions.push(val);
          }
        }

        const current = await getDropdownOptions(env.DB);
        current[category] = cleanOptions;

        await ensureAppSettingsTable(env.DB);
        await env.DB
          .prepare(
            `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at)
             VALUES ('dropdown_options', ?, CURRENT_TIMESTAMP)`
          )
          .bind(JSON.stringify(current))
          .run();

        // Optional: propagate rename across existing inventory_items rows
        let renamedCount = 0;
        const renameFrom = String(postData.renameFrom || "").trim();
        const renameTo = String(postData.renameTo || "").trim();
        if (postData.updateExistingItems && renameFrom && renameTo && renameFrom !== renameTo) {
          const colMap = { types: "type", locations: "location", statuses: "status", sexes: "sex" };
          const col = colMap[category];
          const res = await env.DB
            .prepare(`UPDATE inventory_items SET ${col} = ?, updated_at = CURRENT_TIMESTAMP WHERE TRIM(${col}) = ?`)
            .bind(renameTo, renameFrom)
            .run();
          renamedCount = (res && res.meta && res.meta.changes) ? res.meta.changes : 0;
        }

        return jsonResponse({
          success: true,
          dropdownOptions: current,
          renamedItemsCount: renamedCount
        });
      }

      // MANUAL DAILY DIGEST TRIGGER OR INSPECT LOG (Admin)
      if (action === "sendDailyDigest") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }
        const result = await sendDailyChangesDigest(env);
        return jsonResponse({ success: true, result });
      }

      if (action === "getDailyChangeLog") {
        if (!(await isAdmin(env.DB, postData.adminEmail, postData.pin))) {
          return jsonResponse({ success: false, error: "Unauthorized access. Admin privileges required." }, 403);
        }
        const { results } = await env.DB
          .prepare("SELECT * FROM daily_change_log WHERE digest_sent = 0 ORDER BY id ASC")
          .all();
        return jsonResponse({ success: true, changes: results || [] });
      }

      return jsonResponse({ success: false, error: "Invalid action: " + String(action) }, 400);
    } catch (err) {
      return jsonResponse({ success: false, error: err.message || String(err) }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      sendDailyChangesDigest(env).then(res => {
        console.log("Scheduled daily inventory digest result:", JSON.stringify(res));
      })
    );
  }
};
