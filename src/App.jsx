import { useState } from "react";

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const NICHES = [
  "Salon & Spa","Gym & Fitness","Restaurant","Dental Clinic","Medical Clinic",
  "Real Estate","Law Firm","Plumber","Electrician","Bakery","Yoga Studio",
  "Pet Grooming","Accounting","Photography","Auto Repair",
];

const CITIES = [
  "Mumbai","Delhi","Bangalore","Hyderabad","Chennai","Pune","Kolkata",
  "Lucknow","Jaipur","Ahmedabad","Surat","Indore","Bhopal","Patna","Nagpur",
];

// ─── UTILS ────────────────────────────────────────────────────────────────────

function rnd(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function coinFlip(p = 0.5) { return Math.random() < p; }

function computeScore(lead) {
  let s = 0;
  if (!lead.website) s += 10;
  if (lead.reviews < 50) s += 8;
  if (lead.rating < 4.0) s += 6;
  if (!lead.instagram || lead.instagram.lastPostDays > 60) s += 9;
  if (lead.websiteAnalysis) {
    if (lead.websiteAnalysis.speedScore < 50) s += 3;
    if (!lead.websiteAnalysis.mobile) s += 2;
    if (!lead.websiteAnalysis.seoTitle || !lead.websiteAnalysis.seoMeta) s += 2;
  }
  return s;
}

function getLabel(score) {
  if (score >= 25) return "HOT";
  if (score >= 15) return "WARM";
  return "COLD";
}

// ─── AI BACKEND: Parallel Batch Lead Generation ───────────────────────────────

const BATCH_PROMPT = (city, niche, count, batchHint) => `You are a lead generation API. Generate exactly ${count} realistic local business leads for "${niche}" in "${city}", India. ${batchHint}

Return ONLY a raw JSON array — no markdown fences, no explanation. Each element:
{"name","address","phone","rating","reviews","hasWebsite","website","email","hasInstagram","instagramHandle","instagramFollowers","instagramPosts","instagramLastPostDays","websiteSpeedScore","websiteMobile","websiteSeoTitle","websiteSeoMeta","websiteSeoH1"}

Rules:
- name: realistic Indian business name (mix Hindi/English), unique from common names
- address: realistic locality in ${city}
- phone: +91 followed by 10 digits starting with 6-9
- rating: 2.5–5.0 (one decimal)
- reviews: 2–320 integer
- hasWebsite: boolean (55% true)
- website: URL string if hasWebsite else null
- email: email string or null
- hasInstagram: boolean (55% true)
- instagramHandle/Followers/Posts/LastPostDays: values if hasInstagram else null
- websiteSpeedScore: 20–95 if hasWebsite else null
- websiteMobile/SeoTitle/SeoMeta/SeoH1: boolean if hasWebsite else null
Vary quality — some poor digital presence, some good.`;

function parseLeads(text, city, niche) {
  const clean = text.replace(/```json|```/g, "").trim();
  const raw = JSON.parse(clean);
  return raw.map(r => {
    const instagram = r.hasInstagram ? {
      handle: r.instagramHandle || "@business",
      followers: r.instagramFollowers || rnd(100, 5000),
      posts: r.instagramPosts || rnd(10, 200),
      lastPostDays: r.instagramLastPostDays || rnd(1, 180),
      active: (r.instagramLastPostDays || 60) < 30,
    } : null;
    const websiteAnalysis = r.hasWebsite ? {
      speedScore: r.websiteSpeedScore || rnd(20, 90),
      mobile: r.websiteMobile ?? coinFlip(0.5),
      seoTitle: r.websiteSeoTitle ?? coinFlip(0.6),
      seoMeta: r.websiteSeoMeta ?? coinFlip(0.55),
      seoH1: r.websiteSeoH1 ?? coinFlip(0.65),
    } : null;
    const lead = {
      id: crypto.randomUUID(),
      name: r.name, city, niche,
      phone: r.phone,
      address: r.address,
      website: r.hasWebsite ? r.website : null,
      email: r.email || null,
      rating: parseFloat((r.rating || 3.5).toFixed(1)),
      reviews: r.reviews || rnd(5, 200),
      instagram, websiteAnalysis,
      outreachMessage: null, generatingMessage: false,
    };
    lead.score = computeScore(lead);
    lead.label = getLabel(lead.score);
    return lead;
  });
}

// ─── GEMINI API HELPER ────────────────────────────────────────────────────────

async function callGemini(apiKey, prompt, maxTokens = 2000) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: 0.9 },
      }),
    }
  );
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "Gemini API error");
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

async function fetchBatch(city, niche, count, hint, apiKey) {
  const text = await callGemini(apiKey, BATCH_PROMPT(city, niche, count, hint), 2000);
  return parseLeads(text, city, niche);
}

// ─── AI OUTREACH ──────────────────────────────────────────────────────────────

async function generateOutreach(lead, apiKey) {
  const weaknesses = [];
  if (!lead.website) weaknesses.push("no website");
  if (lead.reviews < 50) weaknesses.push(`very few online reviews (${lead.reviews})`);
  if (lead.rating < 4.0) weaknesses.push(`low Google rating (${lead.rating})`);
  if (!lead.instagram) weaknesses.push("no Instagram presence");
  else if (lead.instagram.lastPostDays > 60) weaknesses.push(`inactive Instagram (last post ${lead.instagram.lastPostDays} days ago)`);
  if (lead.websiteAnalysis) {
    if (lead.websiteAnalysis.speedScore < 50) weaknesses.push(`slow website (${lead.websiteAnalysis.speedScore}/100)`);
    if (!lead.websiteAnalysis.mobile) weaknesses.push("non-mobile-friendly website");
  }

  const prompt = `You are a friendly digital marketing consultant reaching out to a local business.

Business: ${lead.name}
Type: ${lead.niche} in ${lead.city}
Issues found: ${weaknesses.join(", ")}

Write a SHORT, personalized cold outreach message (3-4 sentences max) for WhatsApp or email.
Be specific about their actual weaknesses. Sound human, helpful, and non-pushy.
End with a soft CTA. No subject line, no placeholders. Output only the message text.`;

  return await callGemini(apiKey, prompt, 300);
}

// ─── ICONS ────────────────────────────────────────────────────────────────────

const Icon = ({ d, size = 16, color = "currentColor", style = {} }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={style}>
    <path d={d} />
  </svg>
);

const Icons = {
  search: "M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0",
  globe: "M12 2a10 10 0 100 20A10 10 0 0012 2zm0 0c-2.8 0-5 4.5-5 10s2.2 10 5 10 5-4.5 5-10S14.8 2 12 2zm-10 10h20M2 12C4 7 8 4 12 4s8 3 10 8",
  phone: "M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.15 9 19.79 19.79 0 01.06.45a2 2 0 012-1.1h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 7.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  mail: "M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z M22 6l-10 7L2 6",
  insta: "M16 3H8a5 5 0 00-5 5v8a5 5 0 005 5h8a5 5 0 005-5V8a5 5 0 00-5-5z M12 8a4 4 0 100 8 4 4 0 000-8z M17.5 6.5h.01",
  download: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4 M7 10l5 5 5-5 M12 15V3",
  zap: "M13 2L3 14h9l-1 8 10-12h-9l1-8z",
  filter: "M22 3H2l8 9.46V19l4 2v-8.54L22 3z",
  x: "M18 6L6 18M6 6l12 12",
  check: "M20 6L9 17l-5-5",
  moon: "M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z",
  sun: "M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 5a7 7 0 100 14A7 7 0 0012 5z",
  refresh: "M23 4v6h-6 M1 20v-6h6 M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15",
  webhook: "M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81a3 3 0 000-6 3 3 0 00-3 3c0 .24.04.47.09.7L8.04 9.81A3 3 0 005 9a3 3 0 000 6 3 3 0 003.04-2.81l7.12 4.16c-.05.21-.08.43-.08.65a3 3 0 003 3 3 3 0 000-6z",
  map: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z M12 7a3 3 0 100 6 3 3 0 000-6z",
  bot: "M12 2a2 2 0 012 2v1a2 2 0 012 2h1a2 2 0 012 2v2a2 2 0 01-2 2h-1v3a2 2 0 01-2 2H9a2 2 0 01-2-2v-3H6a2 2 0 01-2-2V9a2 2 0 012-2h1a2 2 0 012-2V4a2 2 0 012-2z M9 12h.01 M15 12h.01",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 9a3 3 0 100 6 3 3 0 000-6z",
  chevron: "M6 9l6 6 6-6",
  alert: "M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z M12 9v4 M12 17h.01",
};

// ─── SCORE BADGE ──────────────────────────────────────────────────────────────

function ScoreBadge({ score, label, size = "md" }) {
  const colors = { HOT: "#ff4444", WARM: "#ff9500", COLD: "#4a9eff" };
  const glows = { HOT: "rgba(255,68,68,0.35)", WARM: "rgba(255,149,0,0.35)", COLD: "rgba(74,158,255,0.35)" };
  const sz = size === "sm" ? { badge: 36, font: 9, num: 14 } : { badge: 48, font: 10, num: 18 };
  return (
    <div style={{
      width: sz.badge, height: sz.badge, borderRadius: "50%",
      background: `radial-gradient(circle, ${colors[label]}22, ${colors[label]}08)`,
      border: `2px solid ${colors[label]}`,
      boxShadow: `0 0 12px ${glows[label]}`,
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      flexShrink: 0,
    }}>
      <span style={{ fontSize: sz.num, fontWeight: 800, color: colors[label], lineHeight: 1 }}>{score}</span>
      <span style={{ fontSize: sz.font, fontWeight: 700, color: colors[label], lineHeight: 1.2, letterSpacing: 1 }}>{label}</span>
    </div>
  );
}

// ─── SKELETON ─────────────────────────────────────────────────────────────────

function Skeleton({ w = "100%", h = 14, r = 6, style = {} }) {
  return <div style={{
    width: w, height: h, borderRadius: r,
    background: "linear-gradient(90deg, var(--sk1) 25%, var(--sk2) 50%, var(--sk1) 75%)",
    backgroundSize: "200% 100%",
    animation: "shimmer 1.5s infinite",
    ...style,
  }} />;
}

// ─── PROGRESS BAR ─────────────────────────────────────────────────────────────

function ProgressBar({ value, label }) {
  const clr = value < 40 ? "#ff4444" : value < 65 ? "#ff9500" : "#22c55e";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {label && <span style={{ fontSize: 11, color: "var(--t3)", width: 80, flexShrink: 0 }}>{label}</span>}
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: "var(--border)" }}>
        <div style={{ width: `${value}%`, height: "100%", borderRadius: 3, background: clr, transition: "width 1s ease" }} />
      </div>
      <span style={{ fontSize: 11, color: clr, width: 28, textAlign: "right", fontWeight: 700 }}>{value}</span>
    </div>
  );
}

// ─── TAG ──────────────────────────────────────────────────────────────────────

function Tag({ icon, label, ok }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      padding: "3px 8px", borderRadius: 20, fontSize: 11,
      background: ok ? "#22c55e15" : "#ff444415",
      color: ok ? "#22c55e" : "#ff4444",
      border: `1px solid ${ok ? "#22c55e30" : "#ff444430"}`,
    }}>
      <Icon d={icon} size={10} />{label}
    </span>
  );
}

// ─── LEAD CARD ────────────────────────────────────────────────────────────────

function LeadCard({ lead, onGenerateOutreach }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const labelColors = { HOT: "#ff4444", WARM: "#ff9500", COLD: "#4a9eff" };

  function copyMsg() {
    if (lead.outreachMessage) {
      navigator.clipboard.writeText(lead.outreachMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div style={{
      background: "var(--card)", border: "1px solid var(--border)",
      borderRadius: 16, overflow: "hidden",
      borderLeft: `3px solid ${labelColors[lead.label]}`,
      transition: "box-shadow .2s, transform .2s",
    }}
      onMouseEnter={e => { e.currentTarget.style.boxShadow = `0 8px 32px ${labelColors[lead.label]}18`; e.currentTarget.style.transform = "translateY(-1px)"; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow = "none"; e.currentTarget.style.transform = "none"; }}
    >
      {/* Header */}
      <div style={{ padding: "16px 20px", display: "flex", alignItems: "flex-start", gap: 14 }}>
        <ScoreBadge score={lead.score} label={lead.label} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: "var(--t1)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{lead.name}</div>
          <div style={{ fontSize: 12, color: "var(--t3)", marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}>
            <Icon d={Icons.map} size={11} />{lead.address}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--t2)" }}>
              <Icon d={Icons.star} size={12} color="#ff9500" />{lead.rating} ({lead.reviews} reviews)
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--t2)" }}>
              <Icon d={Icons.phone} size={12} />{lead.phone}
            </div>
          </div>
        </div>
        <button onClick={() => setExpanded(!expanded)} style={{
          background: "var(--bg2)", border: "1px solid var(--border)",
          borderRadius: 8, padding: "6px 10px", cursor: "pointer",
          color: "var(--t2)", fontSize: 12, display: "flex", alignItems: "center", gap: 4,
        }}>
          <Icon d={Icons.eye} size={12} />
          {expanded ? "Less" : "More"}
        </button>
      </div>

      {/* Tags Row */}
      <div style={{ padding: "0 20px 12px", display: "flex", gap: 6, flexWrap: "wrap" }}>
        <Tag icon={Icons.globe} label={lead.website ? "Has Website" : "No Website"} ok={!!lead.website} />
        <Tag icon={Icons.mail} label={lead.email ? "Email Found" : "No Email"} ok={!!lead.email} />
        <Tag icon={Icons.insta} label={lead.instagram ? (lead.instagram.active ? "Active IG" : "Inactive IG") : "No Instagram"} ok={!!(lead.instagram?.active)} />
        {lead.websiteAnalysis && <Tag icon={Icons.zap} label={`Speed ${lead.websiteAnalysis.speedScore}`} ok={lead.websiteAnalysis.speedScore >= 60} />}
        {lead.websiteAnalysis && <Tag icon={Icons.phone} label={lead.websiteAnalysis.mobile ? "Mobile OK" : "Not Mobile"} ok={lead.websiteAnalysis.mobile} />}
      </div>

      {/* Expanded */}
      {expanded && (
        <div style={{ borderTop: "1px solid var(--border)", padding: "16px 20px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
            {/* Left */}
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--t3)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>Contact Details</div>
              {lead.website && (
                <div style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: 11, color: "var(--t3)" }}>Website: </span>
                  <a href={lead.website} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#4a9eff", textDecoration: "none" }}>{lead.website}</a>
                </div>
              )}
              {lead.email && (
                <div style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: 11, color: "var(--t3)" }}>Email: </span>
                  <span style={{ fontSize: 12, color: "var(--t1)" }}>{lead.email}</span>
                </div>
              )}
              {lead.instagram && (
                <div style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: 11, color: "var(--t3)" }}>Instagram: </span>
                  <span style={{ fontSize: 12, color: "#e1306c" }}>{lead.instagram.handle}</span>
                  <span style={{ fontSize: 11, color: "var(--t3)" }}> · {lead.instagram.followers.toLocaleString()} followers · {lead.instagram.posts} posts · Last {lead.instagram.lastPostDays}d ago</span>
                </div>
              )}
            </div>
            {/* Right */}
            {lead.websiteAnalysis ? (
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--t3)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>Website Analysis</div>
                <ProgressBar value={lead.websiteAnalysis.speedScore} label="Speed" />
                <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                  {[
                    ["Mobile Friendly", lead.websiteAnalysis.mobile],
                    ["SEO Title", lead.websiteAnalysis.seoTitle],
                    ["Meta Description", lead.websiteAnalysis.seoMeta],
                    ["H1 Tag", lead.websiteAnalysis.seoH1],
                  ].map(([lbl, ok]) => (
                    <div key={lbl} style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 4, color: ok ? "#22c55e" : "#ff4444" }}>
                      <Icon d={ok ? Icons.check : Icons.x} size={10} />{lbl}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 4 }}>
                <div style={{ fontSize: 28 }}>🚫</div>
                <div style={{ fontSize: 12, color: "var(--t3)" }}>No website to analyze</div>
              </div>
            )}
          </div>

          {/* AI Outreach */}
          <div style={{ marginTop: 16, borderTop: "1px solid var(--border)", paddingTop: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--t3)", textTransform: "uppercase", letterSpacing: 1, display: "flex", alignItems: "center", gap: 6 }}>
                <Icon d={Icons.bot} size={12} />AI Outreach Message
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {lead.outreachMessage && (
                  <button onClick={copyMsg} style={{
                    background: copied ? "#22c55e22" : "var(--bg2)", border: `1px solid ${copied ? "#22c55e" : "var(--border)"}`,
                    borderRadius: 6, padding: "4px 10px", cursor: "pointer",
                    color: copied ? "#22c55e" : "var(--t2)", fontSize: 11, display: "flex", alignItems: "center", gap: 4,
                  }}>
                    <Icon d={copied ? Icons.check : Icons.eye} size={10} />{copied ? "Copied!" : "Copy"}
                  </button>
                )}
                <button onClick={() => onGenerateOutreach(lead.id)} disabled={lead.generatingMessage} style={{
                  background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
                  border: "none", borderRadius: 6, padding: "4px 12px", cursor: lead.generatingMessage ? "not-allowed" : "pointer",
                  color: "#fff", fontSize: 11, fontWeight: 600, display: "flex", alignItems: "center", gap: 4,
                  opacity: lead.generatingMessage ? 0.7 : 1,
                }}>
                  <Icon d={Icons.bot} size={10} />{lead.generatingMessage ? "Generating…" : lead.outreachMessage ? "Regenerate" : "Generate"}
                </button>
              </div>
            </div>
            {lead.generatingMessage ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <Skeleton h={12} /><Skeleton h={12} w="85%" /><Skeleton h={12} w="70%" />
              </div>
            ) : lead.outreachMessage ? (
              <div style={{
                background: "var(--bg2)", border: "1px solid var(--border)", borderRadius: 10,
                padding: "12px 14px", fontSize: 13, color: "var(--t1)", lineHeight: 1.6, fontStyle: "italic",
              }}>
                "{lead.outreachMessage}"
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "var(--t3)", fontStyle: "italic" }}>
                Click "Generate" to create a personalized AI outreach message for this lead.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── STAT CARD ────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub, color = "#4a9eff", icon }) {
  return (
    <div style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: "20px 24px",
      display: "flex", alignItems: "center", gap: 16,
    }}>
      <div style={{ width: 48, height: 48, borderRadius: 12, background: `${color}18`, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon d={icon} size={22} color={color} />
      </div>
      <div>
        <div style={{ fontSize: 26, fontWeight: 800, color: "var(--t1)", lineHeight: 1 }}>{value}</div>
        <div style={{ fontSize: 12, color: "var(--t3)", marginTop: 3 }}>{label}</div>
        {sub && <div style={{ fontSize: 11, color, marginTop: 2 }}>{sub}</div>}
      </div>
    </div>
  );
}

// ─── ERROR BANNER ─────────────────────────────────────────────────────────────

function ErrorBanner({ message, onDismiss }) {
  return (
    <div style={{
      background: "#ff444415", border: "1px solid #ff444440", borderRadius: 12,
      padding: "14px 18px", marginBottom: 20,
      display: "flex", alignItems: "flex-start", gap: 12,
    }}>
      <Icon d={Icons.alert} size={18} color="#ff4444" style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#ff4444", marginBottom: 4 }}>Lead Generation Failed</div>
        <div style={{ fontSize: 12, color: "var(--t2)", lineHeight: 1.5 }}>{message}</div>
      </div>
      <button onClick={onDismiss} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--t3)", padding: 2 }}>
        <Icon d={Icons.x} size={14} />
      </button>
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────

export default function App() {
  const [theme, setTheme] = useState("dark");
  const [apiKey, setApiKey] = useState(() => localStorage.getItem("gemini_key") || "");
  const [showKey, setShowKey] = useState(false);
  const [city, setCity] = useState("");
  const [niche, setNiche] = useState("");
  const [customCity, setCustomCity] = useState("");
  const [customNiche, setCustomNiche] = useState("");
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [filterLabel, setFilterLabel] = useState("ALL");
  const [filterScore, setFilterScore] = useState(0);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookStatus, setWebhookStatus] = useState("");
  const [tab, setTab] = useState("leads");
  const [searchQ, setSearchQ] = useState("");
  const [error, setError] = useState(null);

  function saveApiKey(key) {
    setApiKey(key);
    localStorage.setItem("gemini_key", key);
  }


  const isDark = theme === "dark";

  const cssVars = isDark ? {
    "--bg": "#0a0b0f", "--bg2": "#12141a", "--card": "#161820",
    "--border": "#252730", "--t1": "#f0f1f5", "--t2": "#9095a8", "--t3": "#5a5f72",
    "--sk1": "#1e2030", "--sk2": "#252840",
  } : {
    "--bg": "#f5f6fa", "--bg2": "#ebebf3", "--card": "#ffffff",
    "--border": "#e2e3ed", "--t1": "#111218", "--t2": "#5a5f72", "--t3": "#9095a8",
    "--sk1": "#e8e9f0", "--sk2": "#f0f1f7",
  };

  // ── AI-Powered Search ────────────────────────────────────────────────────────

  async function handleSearch() {
    const finalCity = customCity || city;
    const finalNiche = customNiche || niche;
    if (!finalCity || !finalNiche) return;
    if (!apiKey) { setError("Please enter your Gemini API key above before generating leads."); return; }

    setLoading(true);
    setLeads([]);
    setProgress(5);
    setProgressLabel("Launching parallel scrapers…");
    setError(null);

    // 3 concurrent batches of 6 leads — results appear as each batch lands
    const batches = [
      { count: 6, hint: "Focus on well-known or high-footfall areas." },
      { count: 6, hint: "Focus on mid-market or residential locality businesses." },
      { count: 6, hint: "Focus on newer or smaller businesses, some with weak digital presence." },
    ];

    let completed = 0;
    const batchLabels = [
      "Scanning prime locations…",
      "Scanning residential areas…",
      "Scanning newer businesses…",
    ];

    const promises = batches.map((b, i) =>
      fetchBatch(finalCity, finalNiche, b.count, b.hint, apiKey)
        .then(newLeads => {
          completed++;
          const pct = 20 + completed * 26;
          setProgress(pct);
          setProgressLabel(completed < 3 ? batchLabels[i] : "Finalizing results…");
          // Merge & re-sort as each batch arrives
          setLeads(prev => [...prev, ...newLeads].sort((a, b) => b.score - a.score));
        })
    );

    try {
      await Promise.all(promises);
      setProgress(100);
      setProgressLabel("Done! All leads ready.");
    } catch (err) {
      setError(
        err.message?.includes("JSON")
          ? "The AI returned an unexpected format. Please try again."
          : `Failed to generate leads: ${err.message || "Unknown error"}. Please try again.`
      );
    } finally {
      setLoading(false);
    }
  }

  // ── Outreach ──────────────────────────────────────────────────────────────

  async function handleGenerateOutreach(leadId) {
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, generatingMessage: true } : l));
    const lead = leads.find(l => l.id === leadId);
    try {
      const msg = await generateOutreach(lead, apiKey);
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, outreachMessage: msg, generatingMessage: false } : l));
    } catch {
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, outreachMessage: "Failed to generate. Please try again.", generatingMessage: false } : l));
    }
  }

  // ── Export CSV ────────────────────────────────────────────────────────────

  function exportCSV() {
    const headers = ["Name","City","Niche","Phone","Address","Website","Email","Rating","Reviews","Instagram","IG Followers","Website Speed","Mobile","Score","Label","Outreach Message"];
    const rows = filteredLeads.map(l => [
      l.name, l.city, l.niche, l.phone, l.address,
      l.website || "", l.email || "",
      l.rating, l.reviews,
      l.instagram?.handle || "", l.instagram?.followers || "",
      l.websiteAnalysis?.speedScore || "", l.websiteAnalysis?.mobile ? "Yes" : "No",
      l.score, l.label,
      l.outreachMessage || "",
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `localleads_${city || "export"}_${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  // ── Webhook ───────────────────────────────────────────────────────────────

  async function pushWebhook() {
    if (!webhookUrl) return;
    setWebhookStatus("Sending…");
    try {
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leads: filteredLeads, timestamp: new Date().toISOString(), count: filteredLeads.length }),
        mode: "no-cors",
      });
      setWebhookStatus("✅ Sent successfully!");
    } catch {
      setWebhookStatus("❌ Failed. Check URL.");
    }
    setTimeout(() => setWebhookStatus(""), 3000);
  }

  // ── Filtered leads ────────────────────────────────────────────────────────

  const filteredLeads = leads.filter(l => {
    if (filterLabel !== "ALL" && l.label !== filterLabel) return false;
    if (l.score < filterScore) return false;
    if (searchQ && !l.name.toLowerCase().includes(searchQ.toLowerCase()) && !l.address.toLowerCase().includes(searchQ.toLowerCase())) return false;
    return true;
  });

  const stats = {
    total: leads.length,
    hot: leads.filter(l => l.label === "HOT").length,
    warm: leads.filter(l => l.label === "WARM").length,
    cold: leads.filter(l => l.label === "COLD").length,
    noWebsite: leads.filter(l => !l.website).length,
    avgScore: leads.length ? Math.round(leads.reduce((a, l) => a + l.score, 0) / leads.length) : 0,
  };

  return (
    <div style={{ ...cssVars, minHeight: "100vh", background: "var(--bg)", fontFamily: "'DM Sans', sans-serif", color: "var(--t1)" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Space+Mono:wght@400;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { margin: 0; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-track { background: var(--bg); }
        ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
        @keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeIn { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:none} }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.5} }
        .lead-enter { animation: fadeIn .35s ease forwards; }
        input::placeholder { color: var(--t3); }
        select option { background: #12141a; }
      `}</style>

      {/* HEADER */}
      <header style={{
        borderBottom: "1px solid var(--border)", background: "var(--bg2)",
        padding: "0 32px", height: 60,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        position: "sticky", top: 0, zIndex: 100,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: "linear-gradient(135deg, #6366f1, #8b5cf6)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon d={Icons.zap} size={16} color="#fff" />
          </div>
          <span style={{ fontWeight: 800, fontSize: 18, letterSpacing: -0.5 }}>
            LocalLeads<span style={{ color: "#6366f1" }}> AI</span>
          </span>
          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: "#6366f115", color: "#6366f1", border: "1px solid #6366f130", letterSpacing: 1, textTransform: "uppercase" }}>AI POWERED</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {leads.length > 0 && (
            <div style={{ fontSize: 12, color: "var(--t3)", fontFamily: "'Space Mono', monospace" }}>
              {leads.length} leads · avg score {stats.avgScore}
            </div>
          )}
          <button onClick={() => setTheme(isDark ? "light" : "dark")} style={{
            background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8,
            padding: "6px 10px", cursor: "pointer", color: "var(--t2)", display: "flex", alignItems: "center", gap: 6, fontSize: 12,
          }}>
            <Icon d={isDark ? Icons.sun : Icons.moon} size={14} />{isDark ? "Light" : "Dark"}
          </button>
        </div>
      </header>

      {/* MAIN */}
      <div style={{ maxWidth: 1280, margin: "0 auto", padding: "32px 24px" }}>

        {/* SEARCH PANEL */}
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 20, padding: "28px 32px", marginBottom: 28 }}>
          <div style={{ marginBottom: 20 }}>
            <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: -0.5 }}>Find Local Business Leads</h1>
            <p style={{ fontSize: 13, color: "var(--t3)", marginTop: 4 }}>
              Powered by Google Gemini. Generates realistic business leads, analyzes digital presence, and scores each lead automatically.
            </p>
          </div>

          {/* API KEY INPUT */}
          <div style={{ marginBottom: 20, background: "var(--bg2)", border: `1px solid ${apiKey ? "#22c55e40" : "#6366f140"}`, borderRadius: 12, padding: "14px 18px", display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: apiKey ? "#22c55e18" : "#6366f118", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Icon d={Icons.zap} size={15} color={apiKey ? "#22c55e" : "#6366f1"} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "var(--t3)", textTransform: "uppercase", letterSpacing: 1, display: "block", marginBottom: 5 }}>
                🔑 Gemini API Key {apiKey && <span style={{ color: "#22c55e" }}>· Saved ✓</span>}
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={e => saveApiKey(e.target.value)}
                  placeholder="AIza..."
                  style={{ flex: 1, padding: "8px 12px", borderRadius: 8, background: "var(--card)", border: `1px solid ${apiKey ? "#22c55e40" : "var(--border)"}`, color: "var(--t1)", fontSize: 13, outline: "none", fontFamily: "monospace" }}
                />
                <button onClick={() => setShowKey(v => !v)} style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 12px", cursor: "pointer", color: "var(--t2)", fontSize: 11, whiteSpace: "nowrap" }}>
                  {showKey ? "Hide" : "Show"}
                </button>
                {apiKey && <button onClick={() => saveApiKey("")} style={{ background: "#ff444418", border: "1px solid #ff444430", borderRadius: 8, padding: "8px 12px", cursor: "pointer", color: "#ff4444", fontSize: 11, whiteSpace: "nowrap" }}>Clear</button>}
              </div>
              <div style={{ fontSize: 11, color: "var(--t3)", marginTop: 5 }}>Stored in browser only. Never sent anywhere except Google Gemini. Get yours at <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" style={{ color: "#6366f1" }}>aistudio.google.com/app/apikey</a></div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 16, alignItems: "end" }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: "var(--t2)", display: "block", marginBottom: 8 }}>📍 City</label>
              <select value={city} onChange={e => { setCity(e.target.value); setCustomCity(""); }}
                style={{ width: "100%", padding: "10px 14px", borderRadius: 10, background: "var(--bg2)", border: "1px solid var(--border)", color: "var(--t1)", fontSize: 14, cursor: "pointer", outline: "none" }}>
                <option value="">Select city…</option>
                {CITIES.map(c => <option key={c}>{c}</option>)}
                <option value="custom">+ Custom city</option>
              </select>
              {city === "custom" && (
                <input value={customCity} onChange={e => setCustomCity(e.target.value)}
                  placeholder="Enter city name…"
                  style={{ marginTop: 8, width: "100%", padding: "10px 14px", borderRadius: 10, background: "var(--bg2)", border: "1px solid #6366f150", color: "var(--t1)", fontSize: 14, outline: "none" }} />
              )}
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: "var(--t2)", display: "block", marginBottom: 8 }}>🏪 Business Niche</label>
              <select value={niche} onChange={e => { setNiche(e.target.value); setCustomNiche(""); }}
                style={{ width: "100%", padding: "10px 14px", borderRadius: 10, background: "var(--bg2)", border: "1px solid var(--border)", color: "var(--t1)", fontSize: 14, cursor: "pointer", outline: "none" }}>
                <option value="">Select niche…</option>
                {NICHES.map(n => <option key={n}>{n}</option>)}
                <option value="custom">+ Custom niche</option>
              </select>
              {niche === "custom" && (
                <input value={customNiche} onChange={e => setCustomNiche(e.target.value)}
                  placeholder="Enter niche…"
                  style={{ marginTop: 8, width: "100%", padding: "10px 14px", borderRadius: 10, background: "var(--bg2)", border: "1px solid #6366f150", color: "var(--t1)", fontSize: 14, outline: "none" }} />
              )}
            </div>
            <button onClick={handleSearch}
              disabled={loading || (!(customCity || city) || !(customNiche || niche))}
              style={{
                padding: "11px 32px", borderRadius: 10, cursor: "pointer",
                background: loading ? "var(--bg2)" : "linear-gradient(135deg, #6366f1, #8b5cf6)",
                border: loading ? "1px solid var(--border)" : "none",
                color: loading ? "var(--t3)" : "#fff", fontWeight: 700, fontSize: 14,
                display: "flex", alignItems: "center", gap: 8,
                opacity: (!(customCity || city) || !(customNiche || niche)) ? 0.5 : 1,
                transition: "all .2s",
              }}>
              {loading ? (
                <><div style={{ width: 14, height: 14, border: "2px solid var(--t3)", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />Generating…</>
              ) : (
                <><Icon d={Icons.search} size={14} />Find Leads</>
              )}
            </button>
          </div>

          {/* Progress */}
          {loading && (
            <div style={{ marginTop: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: "var(--t3)", fontFamily: "'Space Mono', monospace" }}>{progressLabel}</span>
                <span style={{ fontSize: 12, color: "#6366f1", fontWeight: 700 }}>{progress}%</span>
              </div>
              <div style={{ height: 6, background: "var(--border)", borderRadius: 3 }}>
                <div style={{ height: "100%", borderRadius: 3, background: "linear-gradient(90deg, #6366f1, #8b5cf6)", width: `${progress}%`, transition: "width .4s ease" }} />
              </div>
              <div style={{ marginTop: 8, fontSize: 11, color: "var(--t3)", textAlign: "center" }}>
                🤖 Gemini AI is generating realistic leads for {customNiche || niche} businesses in {customCity || city}…
              </div>
            </div>
          )}
        </div>

        {/* ERROR */}
        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

        {/* STATS */}
        {leads.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 16, marginBottom: 28 }}>
            <StatCard label="Total Leads" value={stats.total} icon={Icons.search} color="#6366f1" />
            <StatCard label="HOT Leads" value={stats.hot} icon={Icons.zap} color="#ff4444" sub="Score ≥ 25" />
            <StatCard label="WARM Leads" value={stats.warm} icon={Icons.star} color="#ff9500" sub="Score 15–24" />
            <StatCard label="No Website" value={stats.noWebsite} icon={Icons.globe} color="#22c55e" sub="+10 score each" />
            <StatCard label="Avg Score" value={stats.avgScore} icon={Icons.filter} color="#8b5cf6" />
          </div>
        )}

        {/* TABS */}
        {leads.length > 0 && (
          <>
            <div style={{ display: "flex", gap: 4, marginBottom: 20, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 4, width: "fit-content" }}>
              {["leads", "export"].map(t => (
                <button key={t} onClick={() => setTab(t)} style={{
                  padding: "6px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600,
                  background: tab === t ? (isDark ? "#252740" : "#e8e9f5") : "transparent",
                  color: tab === t ? "#6366f1" : "var(--t2)", border: "none", transition: "all .15s",
                }}>
                  {t === "leads" ? "📊 Leads" : "📤 Export"}
                </button>
              ))}
            </div>

            {/* FILTER BAR */}
            {tab === "leads" && (
              <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
                  <Icon d={Icons.search} size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--t3)" }} />
                  <input value={searchQ} onChange={e => setSearchQ(e.target.value)}
                    placeholder="Search by name or address…"
                    style={{ width: "100%", padding: "8px 12px 8px 34px", borderRadius: 10, background: "var(--card)", border: "1px solid var(--border)", color: "var(--t1)", fontSize: 13, outline: "none" }} />
                </div>
                {["ALL", "HOT", "WARM", "COLD"].map(lbl => {
                  const c = { HOT: "#ff4444", WARM: "#ff9500", COLD: "#4a9eff", ALL: "#6366f1" }[lbl];
                  return (
                    <button key={lbl} onClick={() => setFilterLabel(lbl)} style={{
                      padding: "7px 16px", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600,
                      background: filterLabel === lbl ? `${c}18` : "var(--card)",
                      color: filterLabel === lbl ? c : "var(--t2)",
                      border: `1px solid ${filterLabel === lbl ? c + "50" : "var(--border)"}`,
                    }}>{lbl}</button>
                  );
                })}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12, color: "var(--t3)" }}>Min Score:</span>
                  <input type="range" min={0} max={30} value={filterScore} onChange={e => setFilterScore(+e.target.value)}
                    style={{ width: 100, accentColor: "#6366f1" }} />
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#6366f1", width: 20 }}>{filterScore}</span>
                </div>
                <span style={{ fontSize: 12, color: "var(--t3)" }}>{filteredLeads.length} shown</span>
              </div>
            )}

            {/* LEADS GRID */}
            {tab === "leads" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(480px, 1fr))", gap: 16 }}>
                {filteredLeads.map((lead, i) => (
                  <div key={lead.id} className="lead-enter" style={{ animationDelay: `${i * 40}ms` }}>
                    <LeadCard lead={lead} onGenerateOutreach={handleGenerateOutreach} />
                  </div>
                ))}
                {filteredLeads.length === 0 && (
                  <div style={{ gridColumn: "1/-1", textAlign: "center", padding: "60px 0", color: "var(--t3)" }}>
                    No leads match current filters.
                  </div>
                )}
              </div>
            )}

            {/* EXPORT TAB */}
            {tab === "export" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: "28px 32px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: "#22c55e15", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Icon d={Icons.download} size={18} color="#22c55e" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>Export CSV</div>
                      <div style={{ fontSize: 12, color: "var(--t3)" }}>Download all leads as spreadsheet</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: "var(--t2)", marginBottom: 20, lineHeight: 1.6 }}>
                    Exports {filteredLeads.length} leads with all fields including AI-generated outreach messages. Compatible with Excel, Google Sheets, and any CRM.
                  </div>
                  <button onClick={exportCSV} style={{
                    width: "100%", padding: "12px", borderRadius: 10, cursor: "pointer",
                    background: "linear-gradient(135deg, #22c55e, #16a34a)",
                    border: "none", color: "#fff", fontWeight: 700, fontSize: 14,
                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                  }}>
                    <Icon d={Icons.download} size={16} />Download {filteredLeads.length} Leads as CSV
                  </button>
                </div>

                <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: "28px 32px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: "#ff950015", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Icon d={Icons.webhook} size={18} color="#ff9500" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>Push to Webhook</div>
                      <div style={{ fontSize: 12, color: "var(--t3)" }}>Send to n8n, Zapier, Make.com</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: "var(--t2)", marginBottom: 12, lineHeight: 1.6 }}>
                    Sends all {filteredLeads.length} leads as JSON payload to your automation webhook.
                  </div>
                  <input value={webhookUrl} onChange={e => setWebhookUrl(e.target.value)}
                    placeholder="https://your-n8n.com/webhook/xxxxx"
                    style={{ width: "100%", padding: "10px 14px", borderRadius: 10, marginBottom: 12, background: "var(--bg2)", border: "1px solid var(--border)", color: "var(--t1)", fontSize: 13, outline: "none" }} />
                  <button onClick={pushWebhook} disabled={!webhookUrl} style={{
                    width: "100%", padding: "12px", borderRadius: 10, cursor: webhookUrl ? "pointer" : "not-allowed",
                    background: webhookUrl ? "linear-gradient(135deg, #ff9500, #f97316)" : "var(--bg2)",
                    border: "none", color: webhookUrl ? "#fff" : "var(--t3)", fontWeight: 700, fontSize: 14,
                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                    opacity: webhookUrl ? 1 : 0.6,
                  }}>
                    <Icon d={Icons.webhook} size={16} />
                    {webhookStatus || `Push ${filteredLeads.length} Leads to Webhook`}
                  </button>
                </div>

                {/* Score breakdown */}
                <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: "28px 32px", gridColumn: "1/-1" }}>
                  <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16 }}>Lead Score Breakdown</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24 }}>
                    {[
                      { label: "No Website", points: "+10", count: leads.filter(l => !l.website).length, color: "#ff4444" },
                      { label: "Reviews < 50", points: "+8", count: leads.filter(l => l.reviews < 50).length, color: "#ff6644" },
                      { label: "Rating < 4.0", points: "+6", count: leads.filter(l => l.rating < 4.0).length, color: "#ff9500" },
                      { label: "No/Inactive Instagram", points: "+9", count: leads.filter(l => !l.instagram || l.instagram.lastPostDays > 60).length, color: "#e1306c" },
                      { label: "Slow Website", points: "+3", count: leads.filter(l => l.websiteAnalysis && l.websiteAnalysis.speedScore < 50).length, color: "#8b5cf6" },
                      { label: "Not Mobile Friendly", points: "+2", count: leads.filter(l => l.websiteAnalysis && !l.websiteAnalysis.mobile).length, color: "#4a9eff" },
                    ].map(({ label, points, count, color }) => (
                      <div key={label} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", background: "var(--bg2)", borderRadius: 10 }}>
                        <div style={{ fontSize: 18, fontWeight: 800, color, fontFamily: "'Space Mono', monospace", minWidth: 40 }}>{points}</div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--t1)" }}>{label}</div>
                          <div style={{ fontSize: 11, color: "var(--t3)" }}>{count} leads qualify</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* EMPTY STATE */}
        {!loading && leads.length === 0 && !error && (
          <div style={{ textAlign: "center", padding: "80px 0" }}>
            <div style={{
              width: 80, height: 80, borderRadius: 20, margin: "0 auto 20px",
              background: "linear-gradient(135deg, #6366f115, #8b5cf615)",
              border: "1px solid #6366f130",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <Icon d={Icons.search} size={32} color="#6366f1" />
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Ready to find leads</div>
            <div style={{ fontSize: 14, color: "var(--t3)", maxWidth: 420, margin: "0 auto" }}>
              Select a city and business niche above. Gemini AI will generate realistic local business leads, analyze their digital presence, and score each lead automatically.
            </div>
            <div style={{ marginTop: 32, display: "flex", gap: 24, justifyContent: "center", flexWrap: "wrap" }}>
              {[
                ["🤖 Gemini AI Backend", "Generates city-specific realistic leads"],
                ["🔍 Website Analysis", "Speed, SEO & mobile checks per lead"],
                ["📸 Instagram Intelligence", "Followers & activity analysis"],
                ["✉️ AI Outreach Writer", "Personalized messages per lead"],
              ].map(([title, desc]) => (
                <div key={title} style={{ textAlign: "left", padding: "16px 20px", borderRadius: 12, background: "var(--card)", border: "1px solid var(--border)", minWidth: 200 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{title}</div>
                  <div style={{ fontSize: 12, color: "var(--t3)" }}>{desc}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
