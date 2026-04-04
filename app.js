const AdmZip = require("adm-zip");
const express = require("express");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const lunr = require("lunr");
const { globSync } = require("glob");
const crypto = require("crypto");
const os = require("os");

const app = express();

app.use(express.json());

// View engine
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));

// Desktop path
function getDesktopPath() {
  const home = os.homedir();
  return path.join(home, "Desktop");
}


// Glob ignore list
const GLOB_IGNORES = [
  "**/node_modules/**",
  "**/.git/**",
  "**/.Trash/**",
  "**/.cache/**",
  "**/Library/**",
  "/System/**",
  "/Library/**",
  "/private/var/**",
  "/proc/**",
  "/sys/**",
  "/dev/**",
  "**/Applications/**",
  "**/usr/**",
  "**/bin/**",
  "**/sbin/**",
  "**/opt/**",
];

// i18n
const LOCALES = {
  tr: require("./locales/tr.json"),
  en: require("./locales/en.json"),
  de: require("./locales/de.json"),
  zh: require("./locales/zh.json"),
};
const SUPPORTED_LANGS = Object.keys(LOCALES);
let CURRENT_LANG = "en";
function getT() { return LOCALES[CURRENT_LANG] || LOCALES["tr"]; }

// Config file (~/.udf-finder.json)
const CONFIG_PATH = path.join(os.homedir(), ".udf-finder.json");

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function saveConfig(data) {
  try {
    const current = loadConfig();
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...current, ...data }, null, 2));
  } catch (e) {
    console.error("Failed to save config:", e.message);
  }
}

// In-memory state
let DOCS = [];
let IDX = null;
let CURRENT_ROOT = null;

// Snippet
function makeSnippet(text, q, maxLen = 200) {
  const lower = lowerTr(text);
  const ql = lowerTr(q);
  const idx = lower.indexOf(ql);
  if (idx === -1) return escapeHtml(text.slice(0, maxLen));
  const start = Math.max(0, idx - Math.floor(maxLen / 2));
  const end = Math.min(text.length, start + maxLen);
  const fragment = text.slice(start, end);
  return highlightLocale(fragment, q);
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Turkish-aware lowercase + safe regex
function lowerTr(s) {
  return (s || "").toLocaleLowerCase("tr-TR");
}
// Locale-aware matching utilities (handles Turkish I/İ, etc.)
function countMatchesLocale(text, q) {
  const hay = lowerTr(text);
  const needle = lowerTr(q);
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = hay.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

function highlightLocale(htmlSource, q) {
  // Build a highlighted HTML string from raw text, locale-aware, preserving original casing.
  const src = String(htmlSource);
  const hay = lowerTr(src);
  const needle = lowerTr(q);
  if (!needle) return escapeHtml(src);
  let out = "";
  let pos = 0;
  while (true) {
    const idx = hay.indexOf(needle, pos);
    if (idx === -1) {
      out += escapeHtml(src.slice(pos));
      break;
    }
    out += escapeHtml(src.slice(pos, idx));
    out += "<mark>" + escapeHtml(src.slice(idx, idx + needle.length)) + "</mark>";
    pos = idx + needle.length;
  }
  return out;
}

// Path scorer
function pathScore(p) {
  const lower = p.toLowerCase();
  let score = 0;
  if (lower.includes("/library/containers/")) score -= 200;
  if (lower.includes("/library/")) score -= 100;
  if (lower.includes("/system/")) score -= 300;
  if (/\\appdata\\local\\packages\\/i.test(p)) score -= 200;
  if (/program files/i.test(p)) score -= 150;
  if (lower.includes("/desktop/")) score += 30;
  if (lower.includes("/documents/")) score += 25;
  if (lower.includes("/downloads/")) score += 20;
  if (lower.startsWith("/users/")) score += 10;
  if (lower.startsWith("/volumes/")) score += 5;
  return score;
}

// UDF file finder
function listUdfFiles(roots) {
  const seen = new Set();
  const files = [];
  roots.forEach((root) => {
    try {
      const pattern = path.join(root, "**/*.udf");
      const found = globSync(pattern, { nodir: true, ignore: GLOB_IGNORES });
      for (const f of found) {
        if (!seen.has(f)) {
          seen.add(f);
          files.push(f);
        }
      }
    } catch (err) {
      console.error("Glob error:", root, err.message);
    }
  });
  return files;
}

// Indexer
function buildIndex(roots) {
  if (!Array.isArray(roots) || roots.length === 0) {
    roots = [getDesktopPath()];
  }
  if (Array.isArray(roots) && roots.length > 0) {
    CURRENT_ROOT = roots[0];
  }
  DOCS = [];
  let idCounter = 0;
  let duplicateCount = 0;
  const byHash = new Map();
  const files = listUdfFiles(roots);

  files.forEach((file) => {
    const stat = (() => {
      try { return fs.statSync(file); } catch { return null; }
    })();
    const mtimeMs = stat ? stat.mtimeMs : 0;

    try {
      const zip = new AdmZip(file);
      const entry = zip.getEntry("content.xml");
      if (!entry) return;

      const buf = entry.getData();
      const hash = crypto.createHash("md5").update(buf).digest("hex");
      let raw = buf.toString("utf8");
      let text = raw;
      const cdataMatch = raw.match(/<!\[CDATA\[(.*)\]\]>/s);
      if (cdataMatch) text = cdataMatch[1];

      const candidate = {
        id: undefined,
        filename: path.basename(file),
        fullpath: file,
        text,
        mtimeMs,
        copies: [{ fullpath: file, filename: path.basename(file), mtimeMs }]
      };

      if (!byHash.has(hash)) {
        candidate.id = String(++idCounter);
        byHash.set(hash, candidate);
      } else {
        const existing = byHash.get(hash);
        // Track all copies
        existing.copies.push({ fullpath: file, filename: path.basename(file), mtimeMs });
        // Prefer the most recently modified file; tie-breaker: better pathScore
        const oldTime = existing.mtimeMs || 0;
        if (mtimeMs > oldTime) {
          existing.fullpath = file;
          existing.filename = path.basename(file);
          existing.mtimeMs = mtimeMs;
        } else if (mtimeMs === oldTime) {
          const oldScore = pathScore(existing.fullpath);
          const newScore = pathScore(file);
          if (newScore > oldScore) {
            existing.fullpath = file;
            existing.filename = path.basename(file);
            existing.mtimeMs = mtimeMs;
          }
        }
        duplicateCount++;
      }
    } catch (err) {
      console.error("Could not read:", file, err.message);
    }
  });

  DOCS = Array.from(byHash.values());

  IDX = lunr(function () {
    this.ref("id");
    this.field("text");
    DOCS.forEach((d) => this.add(d));
  });

  console.log(
    `📂 ${DOCS.length} unique files indexed. (Total scanned: ${files.length}, duplicates skipped: ${duplicateCount})`
  );
}

// Routes
app.get("/", (_req, res) => {
  const cfg = loadConfig();
  res.render("index", {
    desktop: getDesktopPath(),
    currentRoot: CURRENT_ROOT,
    docCount: DOCS.length,
    t: getT(),
    currentLang: CURRENT_LANG,
    currentTheme: cfg.theme || "system",
  });
});

app.get("/search", (req, res) => {
  const q = (req.query.q || "").trim();
  const cfg0 = loadConfig();
  const errCtx = { t: getT(), currentLang: CURRENT_LANG, currentTheme: cfg0.theme || "system" };
  if (!q) return res.render("error", { ...errCtx, message: getT().queryEmpty });
  if (!IDX) return res.render("error", { ...errCtx, message: getT().notScanned });

  let results = [];
  const seenRefs = new Set();
  const pushUnique = (arr) => {
    arr.forEach(r => {
      if (!seenRefs.has(r.ref)) {
        seenRefs.add(r.ref);
        results.push(r);
      }
    });
  };
  // 1) Normal Lunr query
  try {
    const r1 = IDX.search(q);
    pushUnique(r1);
  } catch (e) {}
  // 2) Trailing wildcard (prefix search): "büro*" -> matches
  try {
    const r2 = IDX.search(q + "*");
    pushUnique(r2);
  } catch (e) {}
  // 3) Fallback: Unicode, locale-aware substring scan (captures "büro" in "BÜROSU")
  const ql = lowerTr(q);
  DOCS.forEach((doc) => {
    if (!seenRefs.has(doc.id) && lowerTr(doc.text).includes(ql)) {
      results.push({ ref: doc.id, score: 0.4 });
      seenRefs.add(doc.id);
    }
  });

  const enriched = results.map((r) => {
    const doc = DOCS.find((d) => d.id === r.ref);
    const snippet = makeSnippet(doc.text, q, 200);
    const count = countMatchesLocale(doc.text, q);
    const copies = Array.isArray(doc.copies) && doc.copies.length
      ? doc.copies
      : [{ fullpath: doc.fullpath, filename: doc.filename, mtimeMs: doc.mtimeMs || 0 }];
    const copiesCount = copies.length;
    const copiesTooltip = copies.map(c => c.fullpath).join('\n');
    return {
      filename: doc.filename,
      fullpath: doc.fullpath,
      snippet,
      count,
      copiesCount,
      copies,
      copiesTooltip
    };
  });

  enriched.sort((a, b) => b.count - a.count);

  const cfg = loadConfig();
  res.render("search", {
    results: enriched,
    query: q,
    t: getT(),
    currentLang: CURRENT_LANG,
    currentTheme: cfg.theme || "system",
    currentRoot: CURRENT_ROOT,
    desktop: getDesktopPath(),
  });
});

app.get("/scan", (req, res) => {
  let dir = (req.query.dir || "").trim();
  if (dir && !fs.existsSync(dir)) {
    const cfgE = loadConfig();
    return res.status(400).render("error", {
      t: getT(), currentLang: CURRENT_LANG, currentTheme: cfgE.theme || "system",
      message: getT().dirNotFound + ": " + dir,
    });
  }
  let roots = dir ? [dir] : [getDesktopPath()];
  try {
    buildIndex(roots);
    saveConfig({ lastRoot: roots[0] });
    return res.redirect("/");
  } catch (e) {
    console.error("Scan error:", e);
    const cfgE2 = loadConfig();
    return res.status(500).render("error", {
      t: getT(), currentLang: CURRENT_LANG, currentTheme: cfgE2.theme || "system",
      message: getT().scanError + ": " + e.message,
    });
  }
});

function openWithOS(filePath) {
  const exists = fs.existsSync(filePath);
  if (!exists) return false;
  if (process.platform === "darwin") execFile("open", [filePath]);
  else if (process.platform === "win32") execFile("explorer", [filePath]);
  else execFile("xdg-open", [filePath]);
  return true;
}

app.post("/open", (req, res) => {
  const filePath = (req.body && req.body.path) ? String(req.body.path) : "";
  if (!filePath || !openWithOS(filePath)) return res.status(400).json({ error: "invalid path" });
  res.json({ ok: true });
});

app.post("/reveal", (req, res) => {
  const filePath = (req.body && req.body.path) ? String(req.body.path) : "";
  if (!filePath || !fs.existsSync(filePath)) return res.status(400).json({ error: "invalid path" });
  if (process.platform === "darwin") execFile("open", ["-R", filePath]);
  else if (process.platform === "win32") execFile("explorer", ["/select,", filePath]);
  else execFile("xdg-open", [path.dirname(filePath)]);
  res.json({ ok: true });
});

app.get("/preview-window", (req, res) => {
  const filePath = (req.query.path || "").trim();
  const cfg = loadConfig();
  const ctx = { t: getT(), currentLang: CURRENT_LANG, currentTheme: cfg.theme || "system" };
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).render("error", { ...ctx, message: getT().dirNotFound + ": " + filePath });
  }
  let content = "";
  try {
    const zip = new AdmZip(filePath);
    const entry = zip.getEntry("content.xml");
    if (entry) {
      let raw = entry.getData().toString("utf8");
      const cdataMatch = raw.match(/<!\[CDATA\[(.*)\]\]>/s);
      if (cdataMatch) raw = cdataMatch[1];
      content = raw;
    }
  } catch (err) {
    console.warn("Preview read error:", err.message);
  }
  res.render("preview", { filename: path.basename(filePath), content, filePath, ...ctx });
});

app.get("/api/locale", (req, res) => {
  const lang = req.query.lang;
  res.json((lang && LOCALES[lang]) ? LOCALES[lang] : getT());
});

app.post("/settings", (req, res) => {
  const { lang, theme } = req.body || {};
  const update = {};
  if (lang && SUPPORTED_LANGS.includes(lang)) {
    CURRENT_LANG = lang;
    update.lang = lang;
  }
  if (theme && ["light", "dark", "system"].includes(theme)) {
    update.theme = theme;
  }
  if (Object.keys(update).length) saveConfig(update);
  res.json({ ok: true });
});

const cfg = loadConfig();
if (cfg.lang && SUPPORTED_LANGS.includes(cfg.lang)) CURRENT_LANG = cfg.lang;
const _defaultRoot = cfg.lastRoot || getDesktopPath();
buildIndex([_defaultRoot]);

function start() {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      console.log(`🚀 Running at http://localhost:${port}`);
      resolve(port);
    });
    server.on("error", reject);
  });
}

module.exports = { start };

if (require.main === module) {
  start();
}