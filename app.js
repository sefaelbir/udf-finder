const AdmZip = require("adm-zip");
const express = require("express");
const fs = require("fs");
const path = require("path");
const lunr = require("lunr");
const glob = require("glob");
const crypto = require("crypto");
const os = require("os");

const app = express();
const PORT = 4444;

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

// Bellek içi veriler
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
function escapeRegExp(s) {
  return (s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function regexForQuery(q) {
  return new RegExp(escapeRegExp(q), "iu"); // i: case-insensitive, u: unicode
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

// Dosya yolu skorlayıcı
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

// UDF dosyaları bulucu
function listUdfFiles(roots) {
  const seen = new Set();
  const files = [];
  roots.forEach((root) => {
    try {
      const pattern = path.join(root, "**/*.udf");
      const found = glob.sync(pattern, { nodir: true, ignore: GLOB_IGNORES });
      for (const f of found) {
        if (!seen.has(f)) {
          seen.add(f);
          files.push(f);
        }
      }
    } catch (err) {
      console.error("Globbing hatası:", root, err.message);
    }
  });
  return files;
}

// İndeksleyici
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
      const text_tr = lowerTr(text);

      const candidate = {
        id: undefined,
        filename: path.basename(file),
        fullpath: file,
        text,
        text_tr,
        lines: text.split(/\r?\n/),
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
      console.error("Okunamadı:", file, err.message);
    }
  });

  DOCS = Array.from(byHash.values());

  IDX = lunr(function () {
    this.ref("id");
    this.field("text");
    this.field("text_tr");
    DOCS.forEach((d) => this.add(d));
  });

  console.log(
    `📂 ${DOCS.length} benzersiz dosya indekslendi. (Toplam taranan: ${files.length}, yinelenen atlandı: ${duplicateCount})`
  );
}

// Routes
app.get("/", (req, res) => {
  res.render("index", { docs: DOCS, desktop: getDesktopPath(), currentRoot: CURRENT_ROOT });
});

app.get("/search", (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.send("Sorgu boş olamaz");
  if (!IDX) return res.send("Henüz tarama yapılmadı.");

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
  // 2) Trailing wildcard (prefix search): "büro*" -> matches "bürosu"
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

  res.render("search", { results: enriched, query: q });
});

app.get("/scan", (req, res) => {
  let dir = (req.query.dir || "").trim();
  let roots = dir ? [dir] : [getDesktopPath()];
  try {
    buildIndex(roots);
    return res.redirect("/");
  } catch (e) {
    console.error("Tarama hatası:", e);
    return res.status(500).send("Tarama hatası: " + e.message);
  }
});

const _defaultRoot = getDesktopPath();
buildIndex([_defaultRoot]);

app.listen(PORT, () =>
  console.log(`🚀 http://localhost:${PORT} üzerinde çalışıyor`)
);