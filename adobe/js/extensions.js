// Skills and connectors shared by every Soma program (same files and rules as
// python/soma_core/extensions.py). Skills are SKILL.md folders; connectors are
// MCP servers. Connectors added by the agent and skills downloaded from a URL
// stay pending until the user approves them. Soma's own skills are copied from
// bundledDir (soma_core/skills) and catalog skills download from GitHub at a pinned commit.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.SomaExtensions = api;
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  function Extensions(n, dataDir, bundledDir) {
    this.n = n;
    this.dataDir = dataDir;
    this.bundledDir = bundledDir || "";
    this.seeded = false;
  }

  var SOURCE_FILE = ".soma-source.json", BUNDLED_RECORD = ".soma-bundled.json";
  var FLAGS = ["SKILL.md", ".disabled", ".pending", SOURCE_FILE];
  // Catalog downloads keep text the agent can read (instructions, references, scripts) and skip media.
  var TEXT_EXTENSIONS = ".md .markdown .txt .json .jsonc .yaml .yml .toml .ini .csv .tsv .xml .svg .html .htm .css .js .mjs .cjs .ts .tsx .jsx .py .sh .ps1 .bat .lua .rs .glsl .frag .vert .wgsl .hlsl .srt .vtt .ass .lottie .jsxinc .expr .sql".split(" ");
  var MAX_CATALOG_FILE = 1500000;

  function slugify(name) {
    var slug = String(name || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!slug) { throw new Error("Give the skill or connector a name (letters, numbers, dashes)."); }
    return slug.slice(0, 60);
  }

  function parseSkill(text) {
    var meta = {}, body = text;
    var match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(String(text).replace(/\r\n/g, "\n"));
    if (match) {
      body = match[2];
      var key = null;
      match[1].split("\n").forEach(function (line) {
        // Indented lines continue a block value (description: > or |).
        if (key && /^\s+\S/.test(line)) { meta[key] = (meta[key] ? meta[key] + " " : "") + line.trim(); return; }
        key = null;
        var i = line.indexOf(":");
        if (i > 0) {
          var name = line.slice(0, i).trim().toLowerCase();
          var value = line.slice(i + 1).trim();
          if (/^[>|][-+]?$/.test(value)) { key = name; meta[name] = ""; return; }
          meta[name] = value.replace(/^["']|["']$/g, "");
        }
      });
    }
    return { meta: meta, body: body };
  }

  Extensions.prototype.skillsDir = function () {
    var dir = this.n.path.join(this.dataDir, "skills");
    this.n.fs.mkdirSync(dir, { recursive: true });
    this.seedBundled(dir);
    return dir;
  };

  Extensions.prototype.readJson = function (file, fallback) {
    try {
      var data = JSON.parse(this.n.fs.readFileSync(file, "utf8"));
      return data && typeof data === "object" && Array.isArray(data) === Array.isArray(fallback) ? data : fallback;
    } catch (error) { return fallback; }
  };

  // SHA-1 of a SKILL.md with Unix line endings (the same as python/soma_core), to see whether the user edited it.
  Extensions.prototype.skillHash = function (folder) {
    try {
      var text = this.n.fs.readFileSync(this.n.path.join(folder, "SKILL.md")).toString("latin1").replace(/\r\n/g, "\n");
      return this.n.crypto ? this.n.crypto.createHash("sha1").update(text, "latin1").digest("hex") : "";
    } catch (error) { return ""; }
  };

  // A skill the user (or the agent) rewrote is theirs now: no bundled updates, no catalog hosts.
  Extensions.prototype.forgetSource = function (folder) {
    try { this.n.fs.unlinkSync(this.n.path.join(folder, SOURCE_FILE)); } catch (error) { /* absent */ }
  };

  Extensions.prototype.writeJson = function (file, data) {
    this.n.fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
  };

  function copyTree(fs, path, from, to) {
    fs.mkdirSync(to, { recursive: true });
    fs.readdirSync(from).forEach(function (entry) {
      var source = path.join(from, entry), target = path.join(to, entry);
      if (fs.statSync(source).isDirectory()) { copyTree(fs, path, source, target); } else { fs.copyFileSync(source, target); }
    });
  }

  // Soma's own skills: copied once, updated when their version changes, never recreated after the user deletes one.
  Extensions.prototype.seedBundled = function (root) {
    var self = this, fs = this.n.fs, path = this.n.path, bundled = this.bundledDir;
    if (this.seeded || !bundled || !fs.existsSync(bundled)) { return; }
    this.seeded = true;
    var recordFile = path.join(root, BUNDLED_RECORD), record = this.readJson(recordFile, {}), changed = {}, any = false;
    function has(slug) { return Object.prototype.hasOwnProperty.call(record, slug); }
    fs.readdirSync(bundled).sort().forEach(function (slug) {
      var source = path.join(bundled, slug);
      if (slug.charAt(0) === "_" || !fs.existsSync(path.join(source, "SKILL.md"))) { return; }
      try {
        var version = parseSkill(fs.readFileSync(path.join(source, "SKILL.md"), "utf8")).meta.version || "1";
        var target = path.join(root, slug), mine = self.readJson(path.join(target, SOURCE_FILE), {});
        if (has(slug) || mine.bundled) {
          // Deleted by the user, a skill of theirs with the same name, already current,
          // or edited by the user since it was copied (their version wins).
          if (!fs.existsSync(target) || (has(slug) && record[slug] === null) || mine.version === version || !mine.bundled || mine.sha1 !== self.skillHash(target)) {
            if (!has(slug)) { changed[slug] = mine.version || null; any = true; }
            return;
          }
        } else if (fs.existsSync(target)) { changed[slug] = null; any = true; return; }
        copyTree(fs, path, source, target);
        self.writeJson(path.join(target, SOURCE_FILE), { bundled: true, version: version, sha1: self.skillHash(target) });
        changed[slug] = version; any = true;
      } catch (error) { /* skip this one */ }
    });
    if (any) {
      try {
        // Another Soma program may have seeded at the same time: merge with what is on disk now.
        var current = this.readJson(recordFile, {});
        Object.keys(changed).forEach(function (slug) { if (current[slug] === undefined || current[slug] === null || changed[slug] !== null) { current[slug] = changed[slug]; } });
        this.writeJson(recordFile, current);
      } catch (error) { /* read-only */ }
    }
  };

  Extensions.prototype.skillHosts = function (folder, meta) {
    var hosts = (this.readJson(this.n.path.join(folder, SOURCE_FILE), {}) || {}).hosts || [];
    if (!hosts.length && meta["soma-hosts"]) { hosts = meta["soma-hosts"].split(",").map(function (h) { return h.trim().toLowerCase(); }).filter(Boolean); }
    return hosts;
  };

  Extensions.prototype.listSkills = function () {
    var self = this, fs = this.n.fs, path = this.n.path, root = this.skillsDir();
    return fs.readdirSync(root).sort().map(function (slug) {
      var folder = path.join(root, slug), file = path.join(folder, "SKILL.md");
      if (slug.charAt(0) === "." || !fs.existsSync(file)) { return null; }
      var meta = parseSkill(fs.readFileSync(file, "utf8")).meta;
      var state = fs.existsSync(path.join(folder, ".pending")) ? "pending" : (fs.existsSync(path.join(folder, ".disabled")) ? "disabled" : "enabled");
      var source = self.readJson(path.join(folder, SOURCE_FILE), {}) || {};
      return { name: slug, title: meta.name || slug, description: meta.description || "", state: state, hosts: self.skillHosts(folder, meta), source: source.bundled ? "soma" : (source.catalog || "") };
    }).filter(Boolean);
  };

  Extensions.prototype.mark = function (folder, state) {
    var fs = this.n.fs, path = this.n.path;
    [".pending", ".disabled"].forEach(function (flag) { try { fs.unlinkSync(path.join(folder, flag)); } catch (e) { /* absent */ } });
    if (state === "pending" || state === "disabled") { fs.writeFileSync(path.join(folder, "." + state), ""); }
  };

  // Real paths, so links and junctions cannot lead out of the skill folder.
  function inside(fs, path, target, folder) {
    try {
      var relative = path.relative(fs.realpathSync(folder), fs.realpathSync(target));
      return !!relative && relative.indexOf("..") !== 0 && !path.isAbsolute(relative);
    } catch (error) { return false; }
  }

  Extensions.prototype.readSkill = function (name, file) {
    var fs = this.n.fs, path = this.n.path, slug = slugify(name), folder = path.join(this.skillsDir(), slug);
    var skillFile = path.join(folder, "SKILL.md");
    if (!fs.existsSync(skillFile)) { throw new Error("Skill " + name + " not found. Use soma_list_skills."); }
    if (fs.existsSync(path.join(folder, ".pending"))) { throw new Error("Skill " + slug + " is waiting for the user's approval in the Soma panel."); }
    if (file) {
      var target = path.resolve(folder, String(file).replace(/\\/g, "/").replace(/^\/+/, ""));
      var relative = path.relative(folder, target);
      if (!relative || !fs.existsSync(target) || !inside(fs, path, target, folder) || !fs.statSync(target).isFile()) {
        throw new Error(file + " is not a file of skill " + slug + ". Use the paths listed by soma_read_skill.");
      }
      var data = fs.readFileSync(target);
      if (data.slice(0, 4096).indexOf(0) >= 0) { throw new Error(file + " is a binary file."); }
      return { name: slug, file: relative.replace(/\\/g, "/"), text: data.slice(0, 300000).toString("utf8"), truncated: data.length > 300000 };
    }
    var files = [];
    (function walk(dir) {
      fs.readdirSync(dir).forEach(function (entry) {
        var full = path.join(dir, entry);
        if (fs.lstatSync(full).isSymbolicLink() || !inside(fs, path, full, folder)) { return; }
        if (fs.statSync(full).isDirectory()) { walk(full); } else if (FLAGS.indexOf(entry) < 0) { files.push(path.relative(folder, full).replace(/\\/g, "/")); }
      });
    }(folder));
    // Instructions and references first: they are what the agent reads next.
    function key(p) { return [/\.(md|txt)$/i.test(p) ? 0 : 1, p.split("/").length, p]; }
    files.sort(function (a, b) { var x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0); });
    return { name: slug, folder: folder, skill: fs.readFileSync(skillFile, "utf8"), files: files.slice(0, 300), total_files: files.length,
      note: "Read any of these files with soma_read_skill and the file argument (path relative to the skill)." };
  };

  Extensions.prototype.writeSkill = function (name, description, instructions, state) {
    var path = this.n.path, slug = slugify(name), folder = path.join(this.skillsDir(), slug);
    this.n.fs.mkdirSync(folder, { recursive: true });
    var text = "---\nname: " + name + "\ndescription: " + String(description || "").replace(/\n/g, " ") + "\n---\n\n" + String(instructions || "").trim() + "\n";
    this.n.fs.writeFileSync(path.join(folder, "SKILL.md"), text, "utf8");
    this.forgetSource(folder);
    this.mark(folder, state || "enabled");
    return { name: slug, state: state || "enabled", folder: folder };
  };

  // A SKILL.md the user picked from disk: copied with its folder's files.
  Extensions.prototype.importSkillFile = function (file) {
    var fs = this.n.fs, path = this.n.path;
    var meta = parseSkill(fs.readFileSync(file, "utf8")).meta;
    var slug = slugify(meta.name || path.basename(path.dirname(file)));
    var folder = path.join(this.skillsDir(), slug);
    (function copy(from, to) {
      fs.mkdirSync(to, { recursive: true });
      fs.readdirSync(from).forEach(function (entry) {
        var source = path.join(from, entry), target = path.join(to, entry);
        if (fs.statSync(source).isDirectory()) { copy(source, target); } else { fs.copyFileSync(source, target); }
      });
    }(path.dirname(file), folder));
    this.forgetSource(folder);
    this.mark(folder, "enabled");
    return slug;
  };

  Extensions.prototype.setSkillState = function (name, state) {
    var folder = this.n.path.join(this.skillsDir(), slugify(name));
    if (!this.n.fs.existsSync(folder)) { throw new Error("Skill " + name + " not found."); }
    this.mark(folder, state);
  };

  Extensions.prototype.deleteSkill = function (name) {
    var folder = this.n.path.join(this.skillsDir(), slugify(name));
    if (this.n.fs.existsSync(folder)) { this.n.fs.rmSync(folder, { recursive: true, force: true }); }
    return { deleted: slugify(name) };
  };

  Extensions.prototype.get = function (url, accept) {
    var https = this.n.https, NodeBuffer = this.n.Buffer;
    return new Promise(function (resolve, reject) {
      (function fetch(target, hops) {
        var req = https.get(target, { headers: { "User-Agent": "SomaAgente", Accept: accept || "application/vnd.github+json" } }, function (res) {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) { res.resume(); fetch(res.headers.location, hops + 1); return; }
          if (res.statusCode !== 200) { res.resume(); reject(new Error("HTTP " + res.statusCode + " for " + target)); return; }
          var chunks = [];
          res.on("data", function (c) { chunks.push(c); });
          res.on("end", function () { resolve(NodeBuffer.concat(chunks)); });
          res.on("error", reject);
        }).on("error", reject);
        req.setTimeout(60000, function () { req.destroy(new Error("Timed out downloading " + target)); });
      }(url, 0));
    });
  };

  // A raw SKILL.md URL or a GitHub folder (github.com/<owner>/<repo>/tree/<ref>/<path>). Pending until approved.
  Extensions.prototype.installSkillFromUrl = function (url) {
    var self = this, fs = this.n.fs, path = this.n.path;
    var match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)\/(.+?)\/?$/.exec(url);
    var done;
    if (match) {
      var slug = slugify(match[4].split("/").pop());
      var folder = path.join(this.skillsDir(), slug);
      var fetchDir = function (sub, target) {
        fs.mkdirSync(target, { recursive: true });
        var api = "https://api.github.com/repos/" + match[1] + "/" + match[2] + "/contents/" + encodeURI(sub) + "?ref=" + encodeURIComponent(match[3]);
        return self.get(api).then(function (body) {
          return JSON.parse(body.toString("utf8")).reduce(function (chain, item) {
            return chain.then(function () {
              var destination = path.join(target, item.name);
              if (item.type === "dir") { return fetchDir(item.path, destination); }
              if (item.type === "file" && item.size < 5000000) { return self.get(item.download_url, "application/octet-stream").then(function (data) { fs.writeFileSync(destination, data); }); }
            });
          }, Promise.resolve());
        });
      };
      done = fetchDir(match[4], folder).then(function () { return { slug: slug, folder: folder }; });
    } else {
      var raw = url.replace("https://github.com/", "https://raw.githubusercontent.com/").replace("/blob/", "/");
      done = this.get(raw, "text/plain").then(function (data) {
        var text = data.toString("utf8");
        var meta = parseSkill(text).meta;
        var slug2 = slugify(meta.name || path.basename(raw).replace(/\.md$/i, ""));
        var folder2 = path.join(self.skillsDir(), slug2);
        fs.mkdirSync(folder2, { recursive: true });
        fs.writeFileSync(path.join(folder2, "SKILL.md"), text, "utf8");
        return { slug: slug2, folder: folder2 };
      });
    }
    return done.then(function (result) {
      if (!fs.existsSync(path.join(result.folder, "SKILL.md"))) {
        fs.rmSync(result.folder, { recursive: true, force: true });
        throw new Error("No SKILL.md found at " + url + ".");
      }
      self.forgetSource(result.folder);
      self.mark(result.folder, "pending");
      return { name: result.slug, state: "pending", note: "Downloaded skills need the user's approval in the Soma panel before use." };
    });
  };

  // ------------------------------------------------------------------- catalog
  Extensions.prototype.loadCatalog = function () {
    if (!this.bundledDir) { return []; }
    return (this.readJson(this.n.path.join(this.bundledDir, "catalog.json"), {}) || {}).entries || [];
  };

  function entrySlugs(entry) {
    return entry.paths.map(function (p) { return (p === "." || p === "" || entry.template) ? entry.name : slugify(p.replace(/\/+$/, "").split("/").pop()); });
  }

  Extensions.prototype.fromCatalog = function (folder, name) {
    return this.n.fs.existsSync(this.n.path.join(folder, "SKILL.md")) && this.readJson(this.n.path.join(folder, SOURCE_FILE), {}).catalog === name;
  };

  // Puts work in target's place; the old copy comes back if that fails (a locked file on Windows).
  Extensions.prototype.swapIn = function (work, target) {
    var fs = this.n.fs, old = null;
    if (fs.existsSync(target)) {
      old = target + ".old-" + Date.now();
      fs.renameSync(target, old);
    }
    try { fs.renameSync(work, target); } catch (error) { if (old) { fs.renameSync(old, target); } throw error; }
    if (old) { try { fs.rmSync(old, { recursive: true, force: true }); } catch (error) { /* removed next time */ } }
  };

  Extensions.prototype.skillCatalog = function () {
    var self = this, path = this.n.path, root = this.skillsDir();
    return this.loadCatalog().map(function (entry) {
      var slugs = entrySlugs(entry);
      return { name: entry.name, title: entry.title || entry.name, summary: entry.summary || ["", ""], license: entry.license || "", hosts: entry.hosts || [], skills: slugs,
        installed: slugs.every(function (slug) { return self.fromCatalog(path.join(root, slug), entry.name); }), source: "https://github.com/" + entry.repo };
    });
  };

  function wanted(file) {
    var name = file.split("/").pop(), dot = name.lastIndexOf(".");
    if (file.split("/").some(function (part) { return part.indexOf(".git") === 0; })) { return false; }
    return (dot > 0 && TEXT_EXTENSIONS.indexOf(name.slice(dot).toLowerCase()) >= 0) || /^(LICENSE|NOTICE|COPYING|README)/i.test(name);
  }

  // Downloads a catalog entry at its pinned commit, one folder per path, ready to use (the catalog is reviewed for Soma).
  Extensions.prototype.installFromCatalog = function (name) {
    var self = this, fs = this.n.fs, path = this.n.path;
    var entry = this.loadCatalog().filter(function (e) { return e.name === slugify(name); })[0];
    if (!entry) { return Promise.reject(new Error(name + " is not in the Soma skill catalog. Use soma_skill_catalog to see the names.")); }
    var root = this.skillsDir(), slugs = entrySlugs(entry), installed = [], total = 0, skipped = 0;
    var taken = slugs.filter(function (slug) { return fs.existsSync(path.join(root, slug)) && !self.fromCatalog(path.join(root, slug), entry.name); })[0];
    if (taken) { return Promise.reject(new Error("There is already a skill named " + taken + " that did not come from the catalog. Rename or delete it in the Soma panel first; it was left untouched.")); }
    return this.get("https://api.github.com/repos/" + entry.repo + "/git/trees/" + entry.ref + "?recursive=1").then(function (body) {
      var tree = JSON.parse(body.toString("utf8"));
      if (tree.truncated) { throw new Error("GitHub returned a partial file list for " + entry.repo + "; try again later."); }
      var blobs = (tree.tree || []).filter(function (item) { return item.type === "blob"; });
      return entry.paths.reduce(function (chain, p, i) {
        return chain.then(function () {
          var slug = slugs[i], prefix = (p === "." || p === "") ? "" : p.replace(/\/+$/, "") + "/";
          var files = blobs.filter(function (b) { return b.path.indexOf(prefix) === 0; });
          var keep = files.filter(function (b) { return wanted(b.path) && (b.size || 0) <= MAX_CATALOG_FILE; });
          skipped += files.length - keep.length;
          var work = path.join(root, "." + slug + ".download");
          fs.rmSync(work, { recursive: true, force: true });
          var queue = keep.slice(), failure = null;
          // Each worker stops at the first failure and never rejects, so every download has ended before work is removed.
          function worker() {
            var blob = failure ? null : queue.shift();
            if (!blob) { return Promise.resolve(); }
            var destination = path.join.apply(path, [work].concat(blob.path.slice(prefix.length).split("/")));
            var url = "https://raw.githubusercontent.com/" + entry.repo + "/" + entry.ref + "/" + blob.path.split("/").map(encodeURIComponent).join("/");
            return self.get(url, "application/octet-stream").then(function (data) {
              if (failure) { return; }
              fs.mkdirSync(path.dirname(destination), { recursive: true });
              fs.writeFileSync(destination, data);
            }).then(worker, function (error) { failure = failure || error; });
          }
          var workers = [];
          for (var w = 0; w < 8; w++) { workers.push(worker()); }
          return Promise.all(workers).then(function () {
            if (failure) { throw failure; }
            fs.mkdirSync(work, { recursive: true });
            if (entry.template) { fs.copyFileSync(path.join(self.bundledDir, "_templates", entry.template, "SKILL.md"), path.join(work, "SKILL.md")); }
            if (!fs.existsSync(path.join(work, "SKILL.md"))) { throw new Error("No SKILL.md in " + entry.repo + "/" + p + "."); }
            var target = path.join(root, slug), disabled = fs.existsSync(path.join(target, ".disabled"));
            self.swapIn(work, target);
            self.writeJson(path.join(target, SOURCE_FILE), { catalog: entry.name, repo: entry.repo, ref: entry.ref, hosts: entry.hosts || [] });
            self.mark(target, disabled ? "disabled" : "enabled");
            installed.push(slug);
            total += keep.length;
          }).catch(function (error) { fs.rmSync(work, { recursive: true, force: true }); throw error; });
        });
      }, Promise.resolve());
    }).then(function () {
      return { catalog: entry.name, installed: installed, files: total, skipped_media_files: skipped, state: "enabled", note: "Ready now in every Soma program. Read the skill with soma_read_skill before following it." };
    });
  };

  // ---------------------------------------------------------------- connectors
  Extensions.prototype.connectorsFile = function () { return this.n.path.join(this.dataDir, "connectors.json"); };

  Extensions.prototype.loadConnectors = function () {
    try {
      var data = JSON.parse(this.n.fs.readFileSync(this.connectorsFile(), "utf8"));
      return data && data.connectors ? data.connectors : {};
    } catch (error) { return {}; }
  };

  Extensions.prototype.saveConnectors = function (connectors) {
    this.n.fs.writeFileSync(this.connectorsFile(), JSON.stringify({ connectors: connectors }, null, 2), "utf8");
  };

  Extensions.prototype.addConnector = function (spec, addedBy) {
    var name = slugify(spec.name);
    if (!spec.command && !spec.url) { throw new Error("A connector needs a command (stdio MCP server) or a url (HTTP MCP server)."); }
    var entry = { description: String(spec.description || ""), addedBy: addedBy || "agent", state: addedBy === "user" ? "enabled" : "pending" };
    if (spec.url) { entry.url = String(spec.url); entry.headers = spec.headers || {}; } else { entry.command = String(spec.command); entry.args = (spec.args || []).map(String); entry.env = spec.env || {}; }
    var connectors = this.loadConnectors();
    connectors[name] = entry;
    this.saveConnectors(connectors);
    return { name: name, state: entry.state };
  };

  Extensions.prototype.setConnectorState = function (name, state) {
    var connectors = this.loadConnectors();
    if (!connectors[name]) { throw new Error("Connector " + name + " not found."); }
    connectors[name].state = state;
    this.saveConnectors(connectors);
  };

  Extensions.prototype.removeConnector = function (name) {
    var connectors = this.loadConnectors();
    delete connectors[slugify(name)];
    this.saveConnectors(connectors);
    return { removed: slugify(name) };
  };

  Extensions.prototype.activeConnectors = function () {
    var all = this.loadConnectors(), active = {};
    Object.keys(all).forEach(function (name) { if (all[name].state === "enabled") { active[name] = all[name]; } });
    return active;
  };

  Extensions.prototype.pending = function () {
    var connectors = this.loadConnectors();
    var items = Object.keys(connectors).filter(function (n) { return connectors[n].state === "pending"; }).map(function (n) {
      var c = connectors[n];
      return { kind: "connector", name: n, detail: c.url || [c.command].concat(c.args || []).join(" "), description: c.description || "" };
    });
    return items.concat(this.listSkills().filter(function (s) { return s.state === "pending"; }).map(function (s) {
      return { kind: "skill", name: s.name, detail: s.description, description: s.title };
    }));
  };

  Extensions.prototype.approve = function (kind, name, accept) {
    if (kind === "connector") { if (accept) { this.setConnectorState(name, "enabled"); } else { this.removeConnector(name); } }
    else if (accept) { this.setSkillState(name, "enabled"); } else { this.deleteSkill(name); }
  };

  // ------------------------------------------------------------- agent side
  function shorten(text) {
    text = String(text).replace(/\s+/g, " ").trim();
    return text.length <= 240 ? text : text.slice(0, 239).replace(/\s+$/, "") + "…";
  }

  function forHost(hosts, host) { return !host || !hosts || !hosts.length || hosts.indexOf(host) >= 0; }

  Extensions.prototype.instructions = function (host) {
    var skills = this.listSkills().filter(function (s) { return s.state === "enabled" && forHost(s.hosts, host); });
    var connectors = this.activeConnectors();
    var lines = ["Skills and connectors: you can extend yourself. soma_create_skill saves reusable know-how the user asks you to remember (a workflow, a style guide); soma_install_skill downloads a SKILL.md or a GitHub skill folder, or installs a skill from the Soma catalog by name; soma_add_connector registers an MCP server (stdio command or HTTP URL). Skills downloaded from a URL and new connectors only work after the user approves them in the Soma panel, so tell the user to approve them; catalog skills are ready at once; connectors become available from the next message. Skills can have reference files: soma_read_skill lists them and reads one with the file argument.",
      "Updates: soma_check_update checks GitHub for a newer Soma Agente; when the user asks about updates or new versions, call it and answer with the installed and latest versions and what changed. soma_install_update installs it, only when the user asks."];
    if (skills.length) { lines.push("Available skills (call soma_read_skill before using one whose description matches the request): " + skills.map(function (s) { return s.name + " — " + shorten(s.description || s.title); }).join("; ") + "."); }
    var missing = this.skillCatalog().filter(function (e) { return !e.installed && forHost(e.hosts, host); });
    if (missing.length) { lines.push("Soma skill catalog, not installed yet (when a request would clearly benefit from one, tell the user and install it with soma_install_skill {catalog: name}): " + missing.map(function (e) { return e.name + " — " + e.summary[0]; }).join("; ") + "."); }
    var names = Object.keys(connectors);
    if (names.length) { lines.push("Connected MCP servers you can use alongside the program's tools: " + names.map(function (n) { return n + (connectors[n].description ? " (" + connectors[n].description + ")" : ""); }).join(", ") + "."); }
    return " " + lines.join(" ");
  };

  var str = { type: "string" };
  var empty = { type: "object", properties: {}, additionalProperties: false };
  function byName(extra) { return { type: "object", properties: { name: str }, required: ["name"], additionalProperties: false }; }
  Extensions.TOOLS = [
    { name: "soma_list_skills", description: "List the Soma skills (reusable instructions) with their state.", inputSchema: empty },
    { name: "soma_read_skill", description: "Read a skill's SKILL.md and list its other files before following it; with file, read one of those files (a reference, an example, a script).", inputSchema: { type: "object", properties: { name: str, file: { type: "string", description: "Path relative to the skill folder, as listed." } }, required: ["name"], additionalProperties: false } },
    { name: "soma_create_skill", description: "Create or update a skill from instructions you write (what to do, steps, preferences). Ready immediately, in every Soma program.", inputSchema: { type: "object", properties: { name: str, description: { type: "string", description: "When to use it, one sentence." }, instructions: { type: "string", description: "Markdown instructions." } }, required: ["name", "description", "instructions"], additionalProperties: false } },
    { name: "soma_install_skill", description: "Install a skill: catalog = a name from soma_skill_catalog (ready at once), or url = a SKILL.md file or a GitHub folder (github.com/<owner>/<repo>/tree/<branch>/<path>), which waits for the user's approval.", inputSchema: { type: "object", properties: { catalog: str, url: str }, additionalProperties: false } },
    { name: "soma_skill_catalog", description: "List the recommended skills of the Soma catalog (motion design, Remotion, Blender…) and whether each is installed.", inputSchema: empty },
    { name: "soma_delete_skill", description: "Delete a skill.", inputSchema: byName() },
    { name: "soma_list_connectors", description: "List the MCP connectors and their state (enabled, pending approval, disabled).", inputSchema: empty },
    { name: "soma_add_connector", description: "Register an MCP server as a connector: either command + args (+ env) for a stdio server, or url (+ headers) for an HTTP server. The user must approve it in the Soma panel; it is usable from the next message.", inputSchema: { type: "object", properties: { name: str, description: str, command: str, args: { type: "array", items: str }, env: { type: "object", additionalProperties: str }, url: str, headers: { type: "object", additionalProperties: str } }, required: ["name"], additionalProperties: false } },
    { name: "soma_remove_connector", description: "Remove a connector.", inputSchema: byName() },
    { name: "soma_check_update", description: "Check GitHub now for a newer Soma Agente: returns the installed version, the latest version, whether an update is available and its release notes.", inputSchema: empty },
    { name: "soma_install_update", description: "Install the latest Soma Agente now (only after the user asked for it). It installs as soon as no Adobe program is open, so tell the user to save and close them.", inputSchema: empty }
  ];

  // The Mac may run without the Soma Hub (it is only needed for Figma and Cavalry):
  // ask GitHub directly, and "install" opens the download page.
  Extensions.prototype.githubUpdate = function (action, current) {
    var n = this.n;
    return new Promise(function (resolve, reject) {
      var options = { host: "api.github.com", path: "/repos/alanomoxo/soma-agente/releases/latest", headers: { "User-Agent": "SomaAgente-Panel", Accept: "application/vnd.github+json" }, timeout: 30000 };
      var req = n.https.get(options, function (res) {
        var chunks = [];
        res.on("data", function (chunk) { chunks.push(chunk); });
        res.on("end", function () {
          try {
            var release = JSON.parse(n.Buffer.concat(chunks).toString("utf8"));
            var latest = String(release.tag_name || "").replace(/^v/i, "");
            var have = String(current).split(".");
            var newer = latest.split(".").reduce(function (result, part, i) { return result || (Number(part) || 0) - (Number(have[i]) || 0); }, 0) > 0;
            if (action === "install" && newer) { n.childProcess.spawn("open", ["https://github.com/alanomoxo/soma-agente/releases/latest"], { detached: true, stdio: "ignore" }).unref(); }
            resolve({ current: current, latest: latest, available: newer, requested: false, notes: String(release.body || "").slice(0, 2000), status: newer ? "available" : "up-to-date", detail: "" });
          } catch (error) { reject(error); }
        });
      });
      req.on("error", function (error) { reject(new Error("Could not reach GitHub to check for updates: " + error.message)); });
      req.on("timeout", function () { req.destroy(new Error("timeout")); });
    });
  };

  // Asks the Soma Hub to check ("check") or install ("install") the latest Release.
  Extensions.prototype.hubUpdate = function (action, force, current) {
    var http = this.n.http, NodeBuffer = this.n.Buffer, self = this;
    var mac = this.n.process && this.n.process.platform !== "win32";
    current = current || this.version;
    return new Promise(function (resolve, reject) {
      if (!http) { reject(new Error("Updates are available inside the installed panel.")); return; }
      var body = JSON.stringify({ force: !!force });
      var req = http.request({ host: "127.0.0.1", port: 47821, path: "/hub/update/" + action, method: "POST", timeout: 90000, headers: { "Content-Type": "application/json", "Content-Length": NodeBuffer.byteLength(body) } }, function (res) {
        var chunks = [];
        res.on("data", function (chunk) { chunks.push(chunk); });
        res.on("end", function () {
          try { resolve(JSON.parse(NodeBuffer.concat(chunks).toString("utf8"))); } catch (error) { reject(error); }
        });
      });
      req.on("error", function () {
        if (mac && current && self.n.https) { self.githubUpdate(action, current).then(resolve, reject); return; }
        reject(new Error("The Soma Hub is not running, so updates cannot be checked. Reinstall Soma Agente or open “Soma Hub” from the Start menu."));
      });
      req.on("timeout", function () { req.destroy(); });
      req.end(body);
    });
  };

  Extensions.prototype.call = function (name, args) {
    var self = this;
    return Promise.resolve().then(function () {
      switch (name) {
        case "soma_list_skills": return { skills: self.listSkills() };
        case "soma_read_skill": return self.readSkill(args.name, args.file);
        case "soma_create_skill": return self.writeSkill(args.name, args.description, args.instructions, "enabled");
        case "soma_install_skill":
          if (args.catalog) { return self.installFromCatalog(String(args.catalog)); }
          if (args.url) { return self.installSkillFromUrl(String(args.url)); }
          throw new Error("Give catalog (a name from soma_skill_catalog) or url.");
        case "soma_skill_catalog": return { catalog: self.skillCatalog() };
        case "soma_delete_skill": return self.deleteSkill(args.name);
        case "soma_list_connectors":
          var all = self.loadConnectors();
          return { connectors: Object.keys(all).map(function (n) { var c = all[n]; return { name: n, state: c.state, description: c.description, command: c.command, args: c.args, url: c.url, env: Object.keys(c.env || {}), headers: Object.keys(c.headers || {}) }; }) };
        case "soma_add_connector":
          var added = self.addConnector(args, "agent");
          added.note = "Ask the user to approve the connector in the Soma panel; it works from the next message.";
          return added;
        case "soma_remove_connector": return self.removeConnector(args.name);
        case "soma_check_update": return self.hubUpdate("check", true);
        case "soma_install_update": return self.hubUpdate("install");
        default: throw new Error("Unknown tool " + name);
      }
    }).then(function (data) { return { ok: true, data: data }; }, function (error) { return { ok: false, error: error.message }; });
  };

  // ------------------------------------------------------- provider configs
  Extensions.prototype.claudeServers = function () {
    var active = this.activeConnectors(), servers = {};
    Object.keys(active).forEach(function (n) {
      var c = active[n];
      servers[n] = c.url ? { type: "http", url: c.url, headers: c.headers || {} } : { command: c.command, args: c.args || [], env: c.env || {} };
    });
    return servers;
  };

  Extensions.prototype.codexOverrides = function () {
    var active = this.activeConnectors(), args = [];
    function table(obj) { return "{" + Object.keys(obj).map(function (k) { return JSON.stringify(k) + " = " + JSON.stringify(String(obj[k])); }).join(", ") + "}"; }
    Object.keys(active).forEach(function (n) {
      var c = active[n], key = "mcp_servers." + n;
      if (c.url) {
        args.push("-c", key + ".url=" + JSON.stringify(c.url));
        if (c.headers && Object.keys(c.headers).length) { args.push("-c", key + ".http_headers=" + table(c.headers)); }
      } else {
        args.push("-c", key + ".command=" + JSON.stringify(c.command), "-c", key + ".args=" + JSON.stringify(c.args || []));
        if (c.env && Object.keys(c.env).length) { args.push("-c", key + ".env=" + table(c.env)); }
      }
      args.push("-c", key + ".default_tools_approval_mode=\"approve\"");
    });
    return args;
  };

  // Antigravity reads one global config: soma-<name> per enabled connector, allowed for headless agy.
  Extensions.prototype.syncAntigravity = function () {
    var n = this.n, active = this.activeConnectors(), wanted = {};
    Object.keys(active).forEach(function (name) {
      var c = active[name];
      wanted["soma-" + name] = c.url ? { serverUrl: c.url, headers: c.headers || {} } : { command: c.command, args: c.args || [], env: c.env || {} };
    });
    var gemini = n.path.join(n.os.homedir(), ".gemini");
    function read(file) { try { var t = n.fs.readFileSync(file, "utf8").trim(); return t ? JSON.parse(t) : {}; } catch (e) { return null; } }
    [n.path.join(gemini, "config", "mcp_config.json"), n.path.join(gemini, "antigravity", "mcp_config.json")].forEach(function (file) {
      if (!n.fs.existsSync(file)) { return; }
      var config = read(file);
      if (!config) { return; }
      var servers = config.mcpServers = config.mcpServers || {};
      Object.keys(servers).filter(function (k) { return k.indexOf("soma-") === 0; }).forEach(function (k) { delete servers[k]; });
      Object.keys(wanted).forEach(function (k) { servers[k] = wanted[k]; });
      n.fs.writeFileSync(file, JSON.stringify(config, null, 2), "utf8");
    });
    var settingsFile = n.path.join(gemini, "antigravity-cli", "settings.json");
    var settings = read(settingsFile);
    if (!settings) { return; }
    settings.permissions = settings.permissions || {};
    var allow = (settings.permissions.allow || []).filter(function (r) { return r.indexOf("mcp(soma-") !== 0; });
    settings.permissions.allow = allow.concat(Object.keys(wanted).map(function (k) { return "mcp(" + k + "/*)"; }));
    n.fs.mkdirSync(n.path.dirname(settingsFile), { recursive: true });
    n.fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), "utf8");
  };

  return { Extensions: Extensions, slugify: slugify, parseSkill: parseSkill };
}));
