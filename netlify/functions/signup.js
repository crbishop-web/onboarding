// Netlify Function: receives the Onboarding form POST and pushes the contact
// to Airtable and ActiveCampaign. API keys live in Netlify environment
// variables (Site settings > Environment variables) — never in the browser.
//
// Required environment variables:
//   AIRTABLE_TOKEN      - Airtable Personal Access Token (scope: data.records:write on your base)
//   AIRTABLE_BASE_ID    - e.g. appXXXXXXXXXXXXXX
//   AIRTABLE_TABLE      - table name, e.g. "Onboarding"
//   AC_API_URL          - e.g. https://youraccount.api-us1.com
//   AC_API_KEY          - ActiveCampaign API key (Settings > Developer)
// Optional:
//   AC_LIST_ID                - numeric list ID to subscribe new contacts to
//   AC_TAG_ID                 - numeric tag ID to apply (often what triggers automations)
//   AC_FIELD_MARKETCENTER     - numeric AC custom-field ID for Market Center
//   AC_FIELD_DUALCAREER       - numeric AC custom-field ID for Dual Career Agent
//   AC_FIELD_PRONOUN          - numeric AC custom-field ID for Pronoun
//   (custom fields are only pushed if their ID env var is set)

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  let data;
  try {
    data = JSON.parse(event.body);
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  // Honeypot: real users never fill this hidden field. Silently "succeed" for bots.
  if (data.company_website) {
    return json(200, { ok: true });
  }

  const name = (data.name || "").trim();
  const email = (data.email || "").trim().toLowerCase();
  const phone = (data.phone || "").trim();
  const pronoun = (data.pronoun || "").trim();
  const marketCenter = (data.marketCenter || "").trim();
  const dualCareer = (data.dualCareer || "").trim();

  // Validation (mirrors the form's required fields)
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(400, { error: "A valid email is required." });
  }
  if (!name) return json(400, { error: "Name is required." });
  if (!phone) return json(400, { error: "Phone number is required." });
  if (!marketCenter) return json(400, { error: "Market Center is required." });
  if (!dualCareer) return json(400, { error: "Dual Career Agent is required." });

  // ActiveCampaign wants first/last separately; split the single Name field.
  const parts = name.split(/\s+/);
  const firstName = parts.shift();
  const lastName = parts.join(" ");

  const errors = [];

  // --- 1. Airtable ---
  try {
    const url = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${encodeURIComponent(process.env.AIRTABLE_TABLE)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        records: [
          {
            fields: {
              // Field names must match your Airtable column names EXACTLY.
              "Name": name,
              "Email": email,
              "Pronoun": pronoun,
              "Phone": phone,
              "Market Center": marketCenter,
              "Dual Career Agent": dualCareer,
              "Signup Date": new Date().toISOString().slice(0, 10),
            },
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Airtable ${res.status}: ${await res.text()}`);
  } catch (err) {
    console.error("Airtable error:", err.message);
    errors.push("airtable");
  }

  // --- 2. ActiveCampaign (contact/sync = create or update by email) ---
  try {
    const acBase = process.env.AC_API_URL.replace(/\/$/, "");
    const acHeaders = {
      "Api-Token": process.env.AC_API_KEY,
      "Content-Type": "application/json",
    };

    // Build optional custom fieldValues only for IDs that are configured
    const fieldValues = [];
    if (process.env.AC_FIELD_MARKETCENTER) fieldValues.push({ field: process.env.AC_FIELD_MARKETCENTER, value: marketCenter });
    if (process.env.AC_FIELD_DUALCAREER)   fieldValues.push({ field: process.env.AC_FIELD_DUALCAREER, value: dualCareer });
    if (process.env.AC_FIELD_PRONOUN && pronoun) fieldValues.push({ field: process.env.AC_FIELD_PRONOUN, value: pronoun });

    const contactPayload = { email, firstName, lastName, phone };
    if (fieldValues.length) contactPayload.fieldValues = fieldValues;

    const syncRes = await fetch(`${acBase}/api/3/contact/sync`, {
      method: "POST",
      headers: acHeaders,
      body: JSON.stringify({ contact: contactPayload }),
    });
    if (!syncRes.ok) throw new Error(`AC sync ${syncRes.status}: ${await syncRes.text()}`);
    const { contact } = await syncRes.json();

    // Subscribe to a list, if configured
    if (process.env.AC_LIST_ID) {
      const listRes = await fetch(`${acBase}/api/3/contactLists`, {
        method: "POST",
        headers: acHeaders,
        body: JSON.stringify({
          contactList: {
            list: Number(process.env.AC_LIST_ID),
            contact: Number(contact.id),
            status: 1, // 1 = subscribed
          },
        }),
      });
      if (!listRes.ok) console.error("AC list error:", await listRes.text());
    }

    // Apply a tag, if configured (tags commonly trigger AC automations -> Kajabi later)
    if (process.env.AC_TAG_ID) {
      const tagRes = await fetch(`${acBase}/api/3/contactTags`, {
        method: "POST",
        headers: acHeaders,
        body: JSON.stringify({
          contactTag: { contact: Number(contact.id), tag: Number(process.env.AC_TAG_ID) },
        }),
      });
      if (!tagRes.ok) console.error("AC tag error:", await tagRes.text());
    }
  } catch (err) {
    console.error("ActiveCampaign error:", err.message);
    errors.push("activecampaign");
  }

  if (errors.length === 2) {
    return json(502, { error: "Submission could not be saved. Please try again." });
  }

  // Partial failures are logged (Netlify > Functions > signup logs) but the
  // user still gets success, since at least one system captured them.
  return json(200, { ok: true, partialErrors: errors });
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
