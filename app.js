const AdmZip = require("adm-zip");
const express = require("express");
const fs = require("fs");
const path = require("path");
const iconv = require("iconv-lite");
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

// Varsayılan kökler
function getDefaultRoots() {
  if (process.platform === "darwin") return ["/Users", "/Volumes"];
  if (process.platform === "win32") {
    const drives = ["C:", "D:", "E:"]
      .filter((d) => {
        try {
          fs.accessSync(d + "\\");
          return true;
        } catch {
          return false;
        }
      })
      .map((d) => d + "\\");
    return drives.length ? drives : ["C:\\\\"];
  }
  return ["/home", "/mnt", "/media"];
}

let TARGET_DIRS = getDefaultRoots();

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
  const lower = text.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx === -1) return escapeHtml(text.slice(0, maxLen));
  const start = Math.max(0, idx - Math.floor(maxLen / 2));
  const snippet = text.slice(start, start + maxLen);
  return escapeHtml(snippet).replace(
    new RegExp(q, "gi"),
    (m) => `<mark>${m}</mark>`
  );
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
function buildIndex(roots = TARGET_DIRS) {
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
  try {
    results = IDX.search(q);
  } catch (e) {
    results = [];
  }

  if (results.length === 0) {
    DOCS.forEach((doc) => {
      if (doc.text.toLowerCase().includes(q.toLowerCase())) {
        results.push({ ref: doc.id, score: 0.5 });
      }
    });
  }

  const enriched = results.map((r) => {
    const doc = DOCS.find((d) => d.id === r.ref);
    const snippet = makeSnippet(doc.text, q, 200);
    const count = (doc.text.match(new RegExp(q, "gi")) || []).length;
    return { filename: doc.filename, fullpath: doc.fullpath, snippet, count };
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