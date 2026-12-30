"""Skills and connectors shared by every Soma program.

Skills follow the open SKILL.md format (a folder with SKILL.md: front matter
`name` and `description`, then instructions). The agent sees the list and
reads a skill with soma_read_skill when a request matches it.

Connectors are MCP servers (stdio command or HTTP URL) given to the AI next to
the program's own tools. A connector runs a program on this computer, so one
added by the agent (or installed from the internet) stays pending until the
user approves it in a Soma panel. The same goes for skills downloaded from a
URL, because their text becomes instructions for the agent.

Soma ships some skills of its own (soma_core/skills/<slug>/SKILL.md): they are
copied into the data folder once, updated when their `version` changes, and
never recreated after the user deletes one. soma_core/skills/catalog.json lists
recommended skills by other authors, downloaded from GitHub at a pinned commit
when the user (or the agent, for the user) installs them.

Everything lives in the shared data folder:
    skills/<slug>/SKILL.md          (a file named .disabled or .pending marks state)
    skills/<slug>/.soma-source.json where it came from: {"bundled": true} or {"catalog", "repo", "ref", "hosts"}
    skills/.soma-bundled.json       {slug: version} of the bundled skills already copied
    connectors.json                 {"connectors": {name: {...}}}
"""
import hashlib
import json
import os
import re
import shutil
import ssl
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import system

SLUG = re.compile(r"[^a-z0-9-]+")
BUNDLED_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "skills")
SOURCE_FILE = ".soma-source.json"
BUNDLED_RECORD = ".soma-bundled.json"
FLAGS = ("SKILL.md", ".disabled", ".pending", SOURCE_FILE)
# Catalog downloads keep text the agent can read (instructions, references, scripts) and skip media.
TEXT_EXTENSIONS = {".md", ".markdown", ".txt", ".json", ".jsonc", ".yaml", ".yml", ".toml", ".ini", ".csv", ".tsv", ".xml", ".svg",
                   ".html", ".htm", ".css", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".sh", ".ps1", ".bat", ".lua", ".rs",
                   ".glsl", ".frag", ".vert", ".wgsl", ".hlsl", ".srt", ".vtt", ".ass", ".lottie", ".jsx", ".jsxinc", ".expr", ".sql"}
MAX_CATALOG_FILE = 1_500_000
_seeded = False


def _skills_dir():
    path = os.path.join(system.data_directory(), "skills")
    os.makedirs(path, exist_ok=True)
    _seed_bundled(path)
    return path


def _read_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, type(default)) else default
    except (OSError, ValueError):
        return default


def _skill_hash(folder):
    """SHA-1 of a SKILL.md with Unix line endings (the same in the Adobe panel), to see whether the user edited it."""
    try:
        with open(os.path.join(folder, "SKILL.md"), "rb") as handle:
            return hashlib.sha1(handle.read().replace(b"\r\n", b"\n")).hexdigest()
    except OSError:
        return ""


def _write_json(path, data):
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, ensure_ascii=False)


def _copy_files(source, target):
    """Copies a skill folder's files over target, keeping target's state flags."""
    for path, _dirs, files in os.walk(source):
        destination = os.path.join(target, os.path.relpath(path, source))
        os.makedirs(destination, exist_ok=True)
        for name in files:
            shutil.copyfile(os.path.join(path, name), os.path.join(destination, name))


def _seed_bundled(root):
    """Copies the skills Soma ships into the data folder (once per process)."""
    global _seeded
    if _seeded or not os.path.isdir(BUNDLED_DIR):
        return
    _seeded = True
    record_file = os.path.join(root, BUNDLED_RECORD)
    record = _read_json(record_file, {})
    changed = {}
    for slug in sorted(os.listdir(BUNDLED_DIR)):
        source = os.path.join(BUNDLED_DIR, slug)
        if slug.startswith("_") or not os.path.isfile(os.path.join(source, "SKILL.md")):
            continue
        try:
            with open(os.path.join(source, "SKILL.md"), "r", encoding="utf-8") as handle:
                version = parse_skill(handle.read())[0].get("version") or "1"
            target = os.path.join(root, slug)
            mine = _read_json(os.path.join(target, SOURCE_FILE), {})
            if slug in record or mine.get("bundled"):
                # Deleted by the user, a skill of theirs with the same name, already current,
                # or edited by the user since it was copied (their version wins).
                if (not os.path.isdir(target) or record.get(slug, version) is None or mine.get("version") == version
                        or not mine.get("bundled") or mine.get("sha1") != _skill_hash(target)):
                    if slug not in record:
                        changed[slug] = mine.get("version")
                    continue
            elif os.path.isdir(target):
                changed[slug] = None
                continue
            _copy_files(source, target)
            _write_json(os.path.join(target, SOURCE_FILE), {"bundled": True, "version": version, "sha1": _skill_hash(target)})
            changed[slug] = version
        except OSError:
            continue
    if changed:
        try:
            # Another Soma program may have seeded at the same time: merge with what is on disk now.
            record = _read_json(record_file, {})
            for slug, version in changed.items():
                if record.get(slug) is None or version is not None:
                    record[slug] = version
            _write_json(record_file, record)
        except OSError:
            pass


def _skill_hosts(folder, meta):
    """Programs a skill is meant for (empty: every program)."""
    hosts = _read_json(os.path.join(folder, SOURCE_FILE), {}).get("hosts") or []
    if not hosts and meta.get("soma-hosts"):
        hosts = [h.strip().lower() for h in meta["soma-hosts"].split(",") if h.strip()]
    return hosts


def _connectors_file():
    return os.path.join(system.data_directory(), "connectors.json")


def slugify(name):
    slug = SLUG.sub("-", str(name or "").strip().lower()).strip("-")
    if not slug:
        raise ValueError("Give the skill or connector a name (letters, numbers, dashes).")
    return slug[:60]


def parse_skill(text):
    """Front matter (name, description) and body of a SKILL.md."""
    meta, body = {}, text
    match = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", text, re.S)
    if match:
        body = match.group(2)
        block = None
        for line in match.group(1).splitlines():
            # Indented lines continue a block value (description: > or |).
            if block and re.match(r"^\s+\S", line):
                meta[block] = (meta[block] + " " if meta[block] else "") + line.strip()
                continue
            block = None
            if ":" in line:
                key, value = line.split(":", 1)
                key, value = key.strip().lower(), value.strip()
                if re.match(r"^[>|][-+]?$", value):
                    block, meta[key] = key, ""
                    continue
                meta[key] = value.strip('"').strip("'")
    return meta, body


# ------------------------------------------------------------------ skills
def list_skills():
    skills = []
    root = _skills_dir()
    for slug in sorted(os.listdir(root)):
        file = os.path.join(root, slug, "SKILL.md")
        if slug.startswith(".") or not os.path.isfile(file):
            continue
        with open(file, "r", encoding="utf-8", errors="replace") as handle:
            meta, _ = parse_skill(handle.read())
        folder = os.path.join(root, slug)
        state = "pending" if os.path.exists(os.path.join(folder, ".pending")) else ("disabled" if os.path.exists(os.path.join(folder, ".disabled")) else "enabled")
        source = _read_json(os.path.join(folder, SOURCE_FILE), {})
        skills.append({"name": slug, "title": meta.get("name") or slug, "description": meta.get("description", ""), "state": state,
                       "hosts": _skill_hosts(folder, meta), "source": "soma" if source.get("bundled") else (source.get("catalog") or "")})
    return skills


def _inside(target, folder):
    try:
        root = os.path.realpath(folder)
        return os.path.commonpath([target, root]) == root
    except ValueError:  # another drive
        return False


def _forget_source(folder):
    """A skill the user (or the agent) rewrote is theirs now: no bundled updates, no catalog hosts."""
    try:
        os.remove(os.path.join(folder, SOURCE_FILE))
    except OSError:
        pass


def read_skill(name, file=None):
    slug = slugify(name)
    folder = os.path.join(_skills_dir(), slug)
    skill_file = os.path.join(folder, "SKILL.md")
    if not os.path.isfile(skill_file):
        raise ValueError("Skill %s not found. Use soma_list_skills." % name)
    if os.path.exists(os.path.join(folder, ".pending")):
        raise ValueError("Skill %s is waiting for the user's approval in the Soma panel." % slug)
    if file:
        target = os.path.realpath(os.path.join(folder, str(file).replace("\\", "/").lstrip("/")))
        if not _inside(target, folder) or not os.path.isfile(target):
            raise ValueError("%s is not a file of skill %s. Use the paths listed by soma_read_skill." % (file, slug))
        with open(target, "rb") as handle:
            data = handle.read(300_001)
        if b"\0" in data[:4096]:
            raise ValueError("%s is a binary file." % file)
        text = data[:300_000].decode("utf-8", "replace")
        return {"name": slug, "file": os.path.relpath(target, folder).replace("\\", "/"), "text": text, "truncated": len(data) > 300_000}
    with open(skill_file, "r", encoding="utf-8", errors="replace") as handle:
        text = handle.read()
    others = []
    for path, _dirs, files in os.walk(folder):
        for f in files:
            if f not in FLAGS and _inside(os.path.realpath(os.path.join(path, f)), folder):
                others.append(os.path.relpath(os.path.join(path, f), folder).replace("\\", "/"))
    # Instructions and references first: they are what the agent reads next.
    others.sort(key=lambda p: (not p.lower().endswith((".md", ".txt")), p.count("/"), p))
    return {"name": slug, "folder": folder, "skill": text, "files": others[:300], "total_files": len(others),
            "note": "Read any of these files with soma_read_skill and the file argument (path relative to the skill)."}


def write_skill(name, description, instructions, pending=False):
    slug = slugify(name)
    folder = os.path.join(_skills_dir(), slug)
    os.makedirs(folder, exist_ok=True)
    text = "---\nname: %s\ndescription: %s\n---\n\n%s\n" % (name, str(description or "").replace("\n", " "), str(instructions or "").strip())
    with open(os.path.join(folder, "SKILL.md"), "w", encoding="utf-8") as handle:
        handle.write(text)
    _forget_source(folder)
    _mark(folder, "pending" if pending else "enabled")
    return {"name": slug, "state": "pending" if pending else "enabled", "folder": folder}


def _mark(folder, state):
    for flag in (".pending", ".disabled"):
        try:
            os.remove(os.path.join(folder, flag))
        except OSError:
            pass
    if state in ("pending", "disabled"):
        open(os.path.join(folder, "." + state), "w").close()


def set_skill_state(name, state):
    folder = os.path.join(_skills_dir(), slugify(name))
    if not os.path.isdir(folder):
        raise ValueError("Skill %s not found." % name)
    _mark(folder, state)


def delete_skill(name):
    folder = os.path.join(_skills_dir(), slugify(name))
    if os.path.isdir(folder):
        shutil.rmtree(folder)
    return {"deleted": slugify(name)}


def _ssl_context():
    """HTTPS context with certifi's certificates when present: the Python inside
    Blender or Cinema 4D on the Mac may not find the system ones."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except (ImportError, OSError):
        pass
    # python.org's Python on the Mac trusts nothing until "Install Certificates" runs; macOS ships this bundle.
    if not system.WINDOWS and os.path.isfile("/etc/ssl/cert.pem"):
        context = ssl.create_default_context()
        context.load_verify_locations("/etc/ssl/cert.pem")
        return context
    return ssl.create_default_context()


def _get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "SomaAgente", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(request, timeout=60, context=_ssl_context()) as response:
        return response.read()


def install_skill_from_url(url):
    """A raw SKILL.md URL, or a GitHub folder URL (github.com/<owner>/<repo>/tree/<ref>/<path>).
    Downloaded skills wait for the user's approval."""
    match = re.match(r"https://github\.com/([^/]+)/([^/]+)/tree/([^/]+)/(.+?)/?$", url)
    if match:
        owner, repo, ref, path = match.groups()
        slug = slugify(path.split("/")[-1])
        folder = os.path.join(_skills_dir(), slug)
        os.makedirs(folder, exist_ok=True)

        def fetch(sub, target):
            api = "https://api.github.com/repos/%s/%s/contents/%s?ref=%s" % (owner, repo, urllib.parse.quote(sub), urllib.parse.quote(ref))
            for item in json.loads(_get(api).decode("utf-8")):
                destination = os.path.join(target, item["name"])
                if item["type"] == "dir":
                    os.makedirs(destination, exist_ok=True)
                    fetch(item["path"], destination)
                elif item["type"] == "file" and item.get("size", 0) < 5_000_000:
                    with open(destination, "wb") as handle:
                        handle.write(_get(item["download_url"]))
        fetch(path, folder)
    else:
        text = _get(url.replace("https://github.com/", "https://raw.githubusercontent.com/").replace("/blob/", "/")).decode("utf-8", "replace")
        meta, _ = parse_skill(text)
        slug = slugify(meta.get("name") or os.path.splitext(os.path.basename(urllib.parse.urlparse(url).path))[0])
        folder = os.path.join(_skills_dir(), slug)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "SKILL.md"), "w", encoding="utf-8") as handle:
            handle.write(text)
    if not os.path.isfile(os.path.join(folder, "SKILL.md")):
        shutil.rmtree(folder, ignore_errors=True)
        raise ValueError("No SKILL.md found at %s." % url)
    _forget_source(folder)
    _mark(folder, "pending")
    return {"name": slug, "state": "pending", "note": "Downloaded skills need the user's approval in the Soma panel before use."}


# ---------------------------------------------------------------- catalog
def load_catalog():
    return _read_json(os.path.join(BUNDLED_DIR, "catalog.json"), {}).get("entries", [])


def _entry_slugs(entry):
    return [entry["name"] if (p in (".", "") or entry.get("template")) else slugify(p.rstrip("/").split("/")[-1]) for p in entry["paths"]]


def _from_catalog(folder, name):
    return os.path.isfile(os.path.join(folder, "SKILL.md")) and _read_json(os.path.join(folder, SOURCE_FILE), {}).get("catalog") == name


def skill_catalog():
    root = _skills_dir()
    items = []
    for entry in load_catalog():
        slugs = _entry_slugs(entry)
        installed = all(_from_catalog(os.path.join(root, slug), entry["name"]) for slug in slugs)
        items.append({"name": entry["name"], "title": entry.get("title") or entry["name"], "summary": entry.get("summary", ["", ""]),
                      "license": entry.get("license", ""), "hosts": entry.get("hosts") or [], "skills": slugs, "installed": installed,
                      "source": "https://github.com/%s" % entry["repo"]})
    return items


def _wanted(path):
    name = path.rsplit("/", 1)[-1]
    if any(part.startswith(".git") for part in path.split("/")):
        return False
    return os.path.splitext(name)[1].lower() in TEXT_EXTENSIONS or name.upper().startswith(("LICENSE", "NOTICE", "COPYING", "README"))


def _swap_in(work, target):
    """Puts work in target's place; the old copy comes back if that fails (a locked file on Windows)."""
    old = None
    if os.path.isdir(target):
        old = "%s.old-%d" % (target, os.getpid())
        shutil.rmtree(old, ignore_errors=True)
        os.replace(target, old)
    try:
        os.replace(work, target)
    except OSError:
        if old:
            os.replace(old, target)
        raise
    if old:
        shutil.rmtree(old, ignore_errors=True)


def install_from_catalog(name):
    """Downloads a catalog entry from GitHub at its pinned commit: one skill folder per path, ready to use
    (the catalog is reviewed for Soma, so it does not wait for approval)."""
    entry = next((e for e in load_catalog() if e["name"] == slugify(name)), None)
    if not entry:
        raise ValueError("%s is not in the Soma skill catalog. Use soma_skill_catalog to see the names." % name)
    repo, ref = entry["repo"], entry["ref"]
    root = _skills_dir()
    for slug in _entry_slugs(entry):
        folder = os.path.join(root, slug)
        if os.path.isdir(folder) and not _from_catalog(folder, entry["name"]):
            raise ValueError("There is already a skill named %s that did not come from the catalog. Rename or delete it in the Soma panel first; "
                             "it was left untouched." % slug)
    tree = json.loads(_get("https://api.github.com/repos/%s/git/trees/%s?recursive=1" % (repo, ref)).decode("utf-8"))
    if tree.get("truncated"):
        raise ValueError("GitHub returned a partial file list for %s; try again later." % repo)
    blobs = [item for item in tree.get("tree", []) if item.get("type") == "blob"]
    installed, total, skipped = [], 0, 0
    for path, slug in zip(entry["paths"], _entry_slugs(entry)):
        prefix = "" if path in (".", "") else path.rstrip("/") + "/"
        files = [b for b in blobs if b["path"].startswith(prefix)]
        keep = [b for b in files if _wanted(b["path"]) and b.get("size", 0) <= MAX_CATALOG_FILE]
        skipped += len(files) - len(keep)
        work = os.path.join(root, "." + slug + ".download")
        shutil.rmtree(work, ignore_errors=True)

        def fetch(blob):
            relative = blob["path"][len(prefix):]
            destination = os.path.join(work, *relative.split("/"))
            os.makedirs(os.path.dirname(destination), exist_ok=True)
            url = "https://raw.githubusercontent.com/%s/%s/%s" % (repo, ref, urllib.parse.quote(blob["path"]))
            with open(destination, "wb") as handle:
                handle.write(_get(url))

        try:
            os.makedirs(work, exist_ok=True)
            with ThreadPoolExecutor(max_workers=8) as pool:
                list(pool.map(fetch, keep))
            template = entry.get("template")
            if template:
                shutil.copyfile(os.path.join(BUNDLED_DIR, "_templates", template, "SKILL.md"), os.path.join(work, "SKILL.md"))
            if not os.path.isfile(os.path.join(work, "SKILL.md")):
                raise ValueError("No SKILL.md in %s/%s." % (repo, path))
            target = os.path.join(root, slug)
            disabled = os.path.exists(os.path.join(target, ".disabled"))
            _swap_in(work, target)
            _write_json(os.path.join(target, SOURCE_FILE), {"catalog": entry["name"], "repo": repo, "ref": ref, "hosts": entry.get("hosts") or []})
            _mark(target, "disabled" if disabled else "enabled")
        finally:
            shutil.rmtree(work, ignore_errors=True)
        installed.append(slug)
        total += len(keep)
    return {"catalog": entry["name"], "installed": installed, "files": total, "skipped_media_files": skipped, "state": "enabled",
            "note": "Ready now in every Soma program. Read the skill with soma_read_skill before following it."}


# -------------------------------------------------------------- connectors
def load_connectors():
    try:
        with open(_connectors_file(), "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data.get("connectors", {}) if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_connectors(connectors):
    with open(_connectors_file(), "w", encoding="utf-8") as handle:
        json.dump({"connectors": connectors}, handle, indent=2)


def add_connector(spec, added_by="agent"):
    name = slugify(spec.get("name"))
    if not spec.get("command") and not spec.get("url"):
        raise ValueError("A connector needs a command (stdio MCP server) or a url (HTTP MCP server).")
    entry = {"description": str(spec.get("description") or ""), "addedBy": added_by, "state": "pending" if added_by != "user" else "enabled"}
    if spec.get("url"):
        entry.update({"url": str(spec["url"]), "headers": dict(spec.get("headers") or {})})
    else:
        entry.update({"command": str(spec["command"]), "args": [str(a) for a in (spec.get("args") or [])], "env": {str(k): str(v) for k, v in (spec.get("env") or {}).items()}})
    connectors = load_connectors()
    connectors[name] = entry
    save_connectors(connectors)
    return {"name": name, "state": entry["state"]}


def set_connector_state(name, state):
    connectors = load_connectors()
    if name not in connectors:
        raise ValueError("Connector %s not found." % name)
    connectors[name]["state"] = state
    save_connectors(connectors)


def remove_connector(name):
    connectors = load_connectors()
    connectors.pop(slugify(name), None)
    save_connectors(connectors)
    return {"removed": slugify(name)}


def active_connectors():
    return {name: c for name, c in load_connectors().items() if c.get("state") == "enabled"}


def pending():
    """Things waiting for the user's approval, for the panels."""
    items = [{"kind": "connector", "name": n, "detail": c.get("url") or " ".join([c.get("command", "")] + c.get("args", [])), "description": c.get("description", "")}
             for n, c in load_connectors().items() if c.get("state") == "pending"]
    items += [{"kind": "skill", "name": s["name"], "detail": s["description"], "description": s["title"]} for s in list_skills() if s["state"] == "pending"]
    return items


def approve(kind, name, accept):
    if kind == "connector":
        if accept:
            set_connector_state(name, "enabled")
        else:
            remove_connector(name)
    else:
        if accept:
            set_skill_state(name, "enabled")
        else:
            delete_skill(name)


# ------------------------------------------------------------ agent side
def _short(text, limit=240):
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def _for_host(hosts, host):
    return not host or not hosts or host in hosts


def instructions(host=None):
    skills = [s for s in list_skills() if s["state"] == "enabled" and _for_host(s["hosts"], host)]
    connectors = active_connectors()
    lines = ["Skills and connectors: you can extend yourself. soma_create_skill saves reusable know-how the user asks you to remember (a workflow, a style guide); "
             "soma_install_skill downloads a SKILL.md or a GitHub skill folder, or installs a skill from the Soma catalog by name; soma_add_connector registers an MCP server (stdio command or HTTP URL). "
             "Skills downloaded from a URL and new connectors only work after the user approves them in the Soma panel, so tell the user to approve them; catalog skills are ready at once; connectors become available from the next message. "
             "Skills can have reference files: soma_read_skill lists them and reads one with the file argument.",
             UPDATE_INSTRUCTIONS]
    if skills:
        lines.append("Available skills (call soma_read_skill before using one whose description matches the request): " +
                     "; ".join("%s — %s" % (s["name"], _short(s["description"] or s["title"])) for s in skills) + ".")
    missing = [e for e in skill_catalog() if not e["installed"] and _for_host(e["hosts"], host)]
    if missing:
        lines.append("Soma skill catalog, not installed yet (when a request would clearly benefit from one, tell the user and install it with soma_install_skill {catalog: name}): " +
                     "; ".join("%s — %s" % (e["name"], e["summary"][0]) for e in missing) + ".")
    if connectors:
        lines.append("Connected MCP servers you can use alongside the program's tools: " + ", ".join(
            "%s%s" % (n, (" (" + c["description"] + ")") if c.get("description") else "") for n, c in connectors.items()) + ".")
    return " ".join(lines)


TOOLS = [
    {"name": "soma_list_skills", "description": "List the Soma skills (reusable instructions) with their state.", "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "soma_read_skill", "description": "Read a skill's SKILL.md and list its other files before following it; with file, read one of those files (a reference, an example, a script).",
     "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "file": {"type": "string", "description": "Path relative to the skill folder, as listed."}}, "required": ["name"], "additionalProperties": False}},
    {"name": "soma_create_skill", "description": "Create or update a skill from instructions you write (what to do, steps, preferences). Ready immediately, in every Soma program.",
     "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "description": {"type": "string", "description": "When to use it, one sentence."}, "instructions": {"type": "string", "description": "Markdown instructions."}}, "required": ["name", "description", "instructions"], "additionalProperties": False}},
    {"name": "soma_install_skill", "description": "Install a skill: catalog = a name from soma_skill_catalog (ready at once), or url = a SKILL.md file or a GitHub folder (github.com/<owner>/<repo>/tree/<branch>/<path>), which waits for the user's approval.",
     "inputSchema": {"type": "object", "properties": {"catalog": {"type": "string"}, "url": {"type": "string"}}, "additionalProperties": False}},
    {"name": "soma_skill_catalog", "description": "List the recommended skills of the Soma catalog (motion design, Remotion, Blender…) and whether each is installed.",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "soma_delete_skill", "description": "Delete a skill.", "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"], "additionalProperties": False}},
    {"name": "soma_list_connectors", "description": "List the MCP connectors and their state (enabled, pending approval, disabled).", "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "soma_add_connector", "description": "Register an MCP server as a connector: either command + args (+ env) for a stdio server, or url (+ headers) for an HTTP server. The user must approve it in the Soma panel; it is usable from the next message.",
     "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "description": {"type": "string"}, "command": {"type": "string"}, "args": {"type": "array", "items": {"type": "string"}},
                                                       "env": {"type": "object", "additionalProperties": {"type": "string"}}, "url": {"type": "string"}, "headers": {"type": "object", "additionalProperties": {"type": "string"}}},
                     "required": ["name"], "additionalProperties": False}},
    {"name": "soma_remove_connector", "description": "Remove a connector.", "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"], "additionalProperties": False}},
    {"name": "soma_check_update", "description": "Check GitHub now for a newer Soma Agente: returns the installed version, the latest version, whether an update is available and its release notes.",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "soma_install_update", "description": "Install the latest Soma Agente now (only after the user asked for it). It installs as soon as no Adobe program is open, so tell the user to save and close them.",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
]

UPDATE_INSTRUCTIONS = ("Updates: soma_check_update checks GitHub for a newer Soma Agente; when the user asks about updates or new versions, call it and answer with "
                       "the installed and latest versions and what changed. soma_install_update installs it, only when the user asks.")

HUB_URL = "http://127.0.0.1:47821"


RELEASES = "https://github.com/alanomoxo/soma-agente/releases/latest"


def _github_update(action):
    """Update check straight from GitHub, for a Mac without the Soma Hub; "install" opens the download page."""
    from .agent import VERSION  # agent imports this module
    release = json.loads(_get("https://api.github.com/repos/alanomoxo/soma-agente/releases/latest").decode("utf-8"))
    latest = str(release.get("tag_name") or "").lstrip("vV")
    parts = lambda version: [int(p) if p.isdigit() else 0 for p in version.split(".")]
    newer = parts(latest) > parts(VERSION)
    if action == "install" and newer:
        system.open_url(RELEASES)
    return {"current": VERSION, "latest": latest, "available": newer, "requested": False, "status": "available" if newer else "up-to-date",
            "detail": "", "notes": (release.get("body") or "")[:2000]}


def hub_update(action, force=False):
    """Asks the Soma Hub to check ("check") or install ("install") the latest Release."""
    request = urllib.request.Request(HUB_URL + "/hub/update/" + action, data=json.dumps({"force": force}).encode("utf-8"),
                                     method="POST", headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            return json.loads(response.read().decode("utf-8"))
    except OSError:
        if not system.WINDOWS:
            try:
                return _github_update(action)
            except (OSError, ValueError) as error:
                raise RuntimeError("Could not reach GitHub to check for updates: %s" % error)
        raise RuntimeError("The Soma Hub is not running, so updates cannot be checked. Reinstall Soma Agente or open “Soma Hub” from the Start menu.")


def call(name, args):
    """Runs a soma_* tool; returns the usual {"ok", "data"|"error"} dict."""
    try:
        if name == "soma_list_skills":
            data = {"skills": list_skills()}
        elif name == "soma_read_skill":
            data = read_skill(args.get("name"), args.get("file"))
        elif name == "soma_create_skill":
            data = write_skill(args.get("name"), args.get("description"), args.get("instructions"))
        elif name == "soma_install_skill":
            if args.get("catalog"):
                data = install_from_catalog(args["catalog"])
            elif args.get("url"):
                data = install_skill_from_url(str(args["url"]))
            else:
                raise ValueError("Give catalog (a name from soma_skill_catalog) or url.")
        elif name == "soma_skill_catalog":
            data = {"catalog": skill_catalog()}
        elif name == "soma_delete_skill":
            data = delete_skill(args.get("name"))
        elif name == "soma_list_connectors":
            data = {"connectors": [dict(c, name=n, env=sorted((c.get("env") or {}).keys()), headers=sorted((c.get("headers") or {}).keys())) for n, c in load_connectors().items()]}
        elif name == "soma_add_connector":
            data = add_connector(args, "agent")
            data["note"] = "Ask the user to approve the connector in the Soma panel; it works from the next message."
        elif name == "soma_remove_connector":
            data = remove_connector(args.get("name"))
        elif name == "soma_check_update":
            data = hub_update("check", force=True)
        elif name == "soma_install_update":
            data = hub_update("install")
        else:
            return {"ok": False, "error": "Unknown tool %s" % name}
        return {"ok": True, "data": data}
    except Exception as error:  # noqa: BLE001 - reported to the model
        return {"ok": False, "error": "%s: %s" % (type(error).__name__, error)}


# ------------------------------------------------------ provider configs
def claude_servers():
    servers = {}
    for name, c in active_connectors().items():
        if c.get("url"):
            servers[name] = {"type": "http", "url": c["url"], "headers": c.get("headers") or {}}
        else:
            servers[name] = {"command": c["command"], "args": c.get("args") or [], "env": c.get("env") or {}}
    return servers


def sync_antigravity():
    """Antigravity reads one global MCP config: keep a soma-<name> entry per enabled
    connector (stale ones removed) and allow headless agy to call their tools."""
    wanted = {}
    for name, c in active_connectors().items():
        if c.get("url"):
            wanted["soma-" + name] = {"serverUrl": c["url"], "headers": c.get("headers") or {}}
        else:
            wanted["soma-" + name] = {"command": c["command"], "args": c.get("args") or [], "env": c.get("env") or {}}
    for path in system.antigravity_config_paths():
        try:
            with open(path, "r", encoding="utf-8") as handle:
                text = handle.read().strip()
            config = json.loads(text) if text else {}
        except (OSError, ValueError):
            continue
        servers = config.setdefault("mcpServers", {})
        before = json.dumps(servers, sort_keys=True)
        for key in [k for k in servers if k.startswith("soma-")]:
            del servers[key]
        servers.update(wanted)
        if json.dumps(servers, sort_keys=True) != before:
            with open(path, "w", encoding="utf-8") as handle:
                json.dump(config, handle, indent=2)
    settings_path = os.path.join(system.HOME, ".gemini", "antigravity-cli", "settings.json")
    try:
        with open(settings_path, "r", encoding="utf-8") as handle:
            text = handle.read().strip()
        settings = json.loads(text) if text else {}
    except OSError:
        settings = {}
    except ValueError:
        return
    allow = settings.setdefault("permissions", {}).setdefault("allow", [])
    rules = ["mcp(%s/*)" % key for key in wanted]
    kept = [r for r in allow if not r.startswith("mcp(soma-")]
    if kept + rules != allow:
        settings["permissions"]["allow"] = kept + rules
        os.makedirs(os.path.dirname(settings_path), exist_ok=True)
        with open(settings_path, "w", encoding="utf-8") as handle:
            json.dump(settings, handle, indent=2)


def codex_overrides():
    """-c overrides for codex exec, one MCP server per connector."""
    args = []
    for name, c in active_connectors().items():
        key = "mcp_servers.%s" % name
        if c.get("url"):
            args += ["-c", "%s.url=%s" % (key, json.dumps(c["url"]))]
            if c.get("headers"):
                args += ["-c", "%s.http_headers={%s}" % (key, ", ".join("%s = %s" % (json.dumps(k), json.dumps(v)) for k, v in c["headers"].items()))]
        else:
            args += ["-c", "%s.command=%s" % (key, json.dumps(c["command"])), "-c", "%s.args=%s" % (key, json.dumps(c.get("args") or []))]
            if c.get("env"):
                args += ["-c", "%s.env={%s}" % (key, ", ".join("%s = %s" % (json.dumps(k), json.dumps(v)) for k, v in c["env"].items()))]
        args += ["-c", "%s.default_tools_approval_mode=\"approve\"" % key]
    return args
