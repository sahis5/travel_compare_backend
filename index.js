// index.js (travel_compare_backend)
const express = require("express");
const axios = require("axios");
const cors = require("cors");
const bodyParser = require("body-parser");

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// --- CONFIG ---
// Set real honeypot URL (render-hosted) as env var HONEYPOT_URL
const HONEYPOT_URL = process.env.HONEYPOT_URL || "https://your-honeypot-backend-render-url";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "supersecretlocaltoken"; // must match honeypot token if needed

// Global toggle (in-memory). For persistence use DB or file.
let honeypotEnabled = false;

// Simple helper to send to honeypot safely (non-blocking)
async function sendToHoneypot(payload) {
  try {
    await axios.post(`${HONEYPOT_URL}/simulate_traffic`, payload, { timeout: 3000 });
  } catch (err) {
    // Don't break production flow if honeypot fails; log and continue
    console.warn("Honeypot forward error:", err?.message || err);
  }
}

// Example heuristic for suspicious requests (you can improve)
function isSuspicious(req) {
  const p = (req.path || "").toLowerCase();
  const q = (JSON.stringify(req.body || "") + " " + JSON.stringify(req.query || "") + " " + (req.headers["user-agent"] || "")).toLowerCase();
  if (p.includes("admin") || p.includes("login") || p.includes("wp-") || q.includes("select ") || q.includes("union ") || q.includes("drop ") || q.includes("<script")) {
    return true;
  }
  return false;
}

// Middleware - forwards suspicious request snapshot to the honeypot when enabled
async function honeypotForwarder(req, res, next) {
  if (!honeypotEnabled) {
    return next();
  }

  // Build a safe payload
  const payload = {
    src_ip: req.ip || req.headers["x-forwarded-for"] || "unknown",
    payload: `${req.method} ${req.originalUrl}\nheaders: ${JSON.stringify(req.headers)}\nbody: ${JSON.stringify(req.body)}`,
    features: null,
  };

  // optionally only forward suspicious
  if (isSuspicious(req)) {
    // fire-and-forget but don't block response
    sendToHoneypot([payload]); // honeypot simulate_traffic expects an array from simulate script; adapt if needed
  }

  return next();
}

// use forwarder as general middleware (applies to all routes)
// if you prefer to selectively apply, attach to specific routes instead
app.use(honeypotForwarder);

// --- Toggle endpoints ---
app.get("/honeypot/status", (req, res) => {
  res.json({ enabled: honeypotEnabled, honeypot_url: HONEYPOT_URL });
});

app.post("/honeypot/toggle", (req, res) => {
  const { enabled } = req.body;
  // Basic auth: allow only internal admins (optional)
  // Example: require a secret header 'x-admin-key' to protect toggle
  const adminHeader = req.headers["x-admin-key"];
  if (process.env.TOGGLE_ADMIN_KEY && adminHeader !== process.env.TOGGLE_ADMIN_KEY) {
    return res.status(403).json({ error: "forbidden" });
  }

  honeypotEnabled = !!enabled;
  console.log("Honeypot forwarding set to:", honeypotEnabled);
  res.json({ enabled: honeypotEnabled });
});

// Example existing route(s):
app.get("/api/hello", (req, res) => {
  res.json({ message: "Hello from travel-compare backend" });
});

// Keep your existing routes below
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`travel_compare_backend listening on ${PORT}`);
});
