"""Reads Photoshop files (.psd and .psb) without Photoshop: the layer tree (groups, text,
smart objects, adjustments, hidden layers) and the flattened image as a PNG.

Only what an AI needs to understand the file: no layer pixels are decoded, and the
flattened image is sampled down while it is read, so large files stay fast."""

import struct
import zlib

ADJUSTMENTS = {
    b"levl": "Levels", b"curv": "Curves", b"brit": "Brightness/Contrast", b"hue2": "Hue/Saturation",
    b"hue ": "Hue/Saturation", b"blnc": "Color Balance", b"vibA": "Vibrance", b"selc": "Selective Color",
    b"mixr": "Channel Mixer", b"grdm": "Gradient Map", b"phfl": "Photo Filter", b"expA": "Exposure",
    b"nvrt": "Invert", b"thrs": "Threshold", b"post": "Posterize", b"clrL": "Color Lookup", b"blwh": "Black & White",
}
FILLS = {b"SoCo": "solid color fill", b"GdFl": "gradient fill", b"PtFl": "pattern fill"}
# Additional layer info whose length is 8 bytes in .psb files.
LONG_KEYS = {b"LMsk", b"Lr16", b"Lr32", b"Layr", b"Mt16", b"Mt32", b"Mtrn", b"Alph", b"FMsk", b"lnk2", b"FEid", b"FXid", b"PxSD"}
MODES = {0: "bitmap", 1: "grayscale", 2: "indexed", 3: "RGB", 4: "CMYK", 7: "multichannel", 8: "duotone", 9: "Lab"}
BLENDS = {b"norm": "normal", b"mul ": "multiply", b"scrn": "screen", b"over": "overlay", b"sLit": "soft light", b"hLit": "hard light",
          b"dark": "darken", b"lite": "lighten", b"diff": "difference", b"colr": "color", b"lum ": "luminosity", b"pass": "pass through",
          b"lddg": "linear dodge (add)", b"div ": "color dodge", b"idiv": "color burn", b"smud": "exclusion", b"hue ": "hue", b"sat ": "saturation"}


class Reader:
    def __init__(self, data, offset=0):
        self.data, self.pos = data, offset

    def take(self, size):
        if size < 0 or self.pos + size > len(self.data):
            raise ValueError("The Photoshop file is cut short or damaged.")
        chunk = self.data[self.pos:self.pos + size]
        self.pos += size
        return chunk

    def u8(self):
        return self.take(1)[0]

    def u16(self):
        return struct.unpack(">H", self.take(2))[0]

    def i16(self):
        return struct.unpack(">h", self.take(2))[0]

    def u32(self):
        return struct.unpack(">I", self.take(4))[0]

    def i32(self):
        return struct.unpack(">i", self.take(4))[0]

    def u64(self):
        return struct.unpack(">Q", self.take(8))[0]


def _text_of(block):
    """The text of a type layer (TySh): the "Txt " string of its descriptor."""
    at = block.find(b"Txt TEXT")
    if at < 0:
        return ""
    count = struct.unpack(">I", block[at + 8:at + 12])[0]
    raw = block[at + 12:at + 12 + count * 2]
    return raw.decode("utf-16-be", "replace").rstrip("\x00").replace("\r", "\n")


def _layers(r, psb, end):
    """Layer records, bottom to top, each a dict."""
    count = r.i16()
    merged_alpha = count < 0
    layers = []
    for _ in range(abs(count)):
        top, left, bottom, right = r.i32(), r.i32(), r.i32(), r.i32()
        channels = r.u16()
        r.take(channels * (10 if psb else 6))
        r.take(4)  # 8BIM
        blend = r.take(4)
        opacity, clipping, flags = r.u8(), r.u8(), r.u8()
        r.take(1)
        extra_end = r.pos + 4
        extra_end += r.u32()
        r.take(r.u32())  # mask data
        r.take(r.u32())  # blending ranges
        name_length = r.u8()
        name = r.take(name_length).decode("mac_roman", "replace")
        r.take((4 - (name_length + 1) % 4) % 4)
        layer = {"name": name, "bounds": (left, top, right, bottom), "opacity": round(opacity * 100 / 255),
                 "hidden": bool(flags & 2), "clipped": clipping == 1, "blend": BLENDS.get(blend, blend.decode("latin-1").strip()),
                 "kind": "pixel", "section": 0, "text": ""}
        while r.pos + 12 <= extra_end:
            if r.take(4) not in (b"8BIM", b"8B64"):
                break
            key = r.take(4)
            size = r.u64() if psb and key in LONG_KEYS else r.u32()
            block = r.take(min(size, extra_end - r.pos))
            if key == b"luni" and len(block) >= 4:
                chars = struct.unpack(">I", block[:4])[0]
                layer["name"] = block[4:4 + chars * 2].decode("utf-16-be", "replace").rstrip("\x00")
            elif key in (b"lsct", b"lsdk") and len(block) >= 4:
                layer["section"] = struct.unpack(">I", block[:4])[0]
            elif key == b"TySh":
                layer["kind"], layer["text"] = "text", _text_of(block)
            elif key in (b"SoLd", b"PlLd", b"SoLE"):
                layer["kind"] = "smart object"
            elif key in ADJUSTMENTS and layer["kind"] == "pixel":
                layer["kind"] = "adjustment: " + ADJUSTMENTS[key]
            elif key in FILLS:
                layer["kind"] = FILLS[key]
            elif key in (b"vscg",) and layer["kind"] == "pixel":
                layer["kind"] = "shape"
            elif key in (b"vmsk", b"vsms") and layer["kind"] == "pixel":
                layer["kind"] = "shape"
        r.pos = extra_end
        layers.append(layer)
    return layers, merged_alpha


def _tree(layers):
    """Top-to-bottom tree: [{"layer": ..., "children": [...]}]; groups come from section dividers."""
    root = []
    stack = [root]
    for layer in layers:  # bottom to top: a divider (3) opens a group, the folder record (1/2) closes it
        if layer["section"] == 3:
            stack.append([])
        elif layer["section"] in (1, 2) and len(stack) > 1:
            children = stack.pop()
            layer["kind"] = "group"
            stack[-1].append({"layer": layer, "children": children[::-1]})
        else:
            stack[-1].append({"layer": layer, "children": []})
    while len(stack) > 1:  # unbalanced file: keep what was read
        children = stack.pop()
        stack[-1].extend(children)
    return root[::-1]


def describe_tree(tree, limit=400):
    lines = []

    def walk(nodes, depth):
        for node in nodes:
            if len(lines) >= limit:
                return
            layer = node["layer"]
            left, top, right, bottom = layer["bounds"]
            details = [layer["kind"]]
            if layer["kind"] != "group" and right > left:
                details.append("%d×%d px at %d,%d" % (right - left, bottom - top, left, top))
            if layer["hidden"]:
                details.append("hidden")
            if layer["opacity"] < 100:
                details.append("opacity %d%%" % layer["opacity"])
            if layer["blend"] not in ("normal", "pass through"):
                details.append("blend " + layer["blend"])
            if layer["clipped"]:
                details.append("clipping mask")
            line = "%s- %s (%s)" % ("  " * depth, layer["name"] or "(no name)", ", ".join(details))
            if layer["text"]:
                text = layer["text"].strip().replace("\n", " / ")
                line += ': "%s"' % (text[:300] + ("…" if len(text) > 300 else ""))
            lines.append(line)
            walk(node["children"], depth + 1)

    walk(tree, 0)
    return "\n".join(lines)


def _png(width, height, rows, channels):
    """PNG bytes from rows of 8-bit samples (1 gray, 2 gray+alpha, 3 RGB, 4 RGBA)."""
    color = {1: 0, 2: 4, 3: 2, 4: 6}[channels]

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + row for row in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, color, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def _unpack_bits(data, size):
    out = bytearray()
    i, n = 0, len(data)
    while i < n and len(out) < size:
        count = data[i]
        i += 1
        if count < 128:
            out += data[i:i + count + 1]
            i += count + 1
        elif count > 128:
            out += data[i:i + 1] * (257 - count)
            i += 1
    return bytes(out[:size])


def _composite(data, offset, header, merged_alpha, max_edge):
    """The flattened image, sampled to fit max_edge: (png bytes, width, height) or None."""
    channels, height, width, depth, mode, psb = header
    if depth not in (8, 16) or mode not in (1, 3, 4) or not width or not height:
        return None
    r = Reader(data, offset)
    compression = r.u16()
    if compression not in (0, 1):
        return None
    step = max(1, -(-max(width, height) // max_edge))
    out_w, out_h = -(-width // step), -(-height // step)
    color = {1: 1, 3: 3, 4: 4}[mode]
    # The merged transparency is the channel after the colors, present when the layer count was negative.
    use = min(channels, color + (1 if merged_alpha and mode != 4 and channels > color else 0))
    sample = depth // 8
    row_bytes = width * sample
    planes = []
    if compression == 1:
        counts_size = 4 if psb else 2
        fmt = ">%d%s" % (channels * height, "I" if psb else "H")
        counts = struct.unpack(fmt, r.take(channels * height * counts_size))
        starts = [r.pos]
        for count in counts:
            starts.append(starts[-1] + count)
        for channel in range(use):
            plane = []
            for y in range(0, height, step):
                index = channel * height + y
                row = _unpack_bits(data[starts[index]:starts[index + 1]], row_bytes)
                plane.append(row)
            planes.append(plane)
    else:
        base = r.pos
        for channel in range(use):
            plane = []
            for y in range(0, height, step):
                at = base + (channel * height + y) * row_bytes
                plane.append(data[at:at + row_bytes])
            planes.append(plane)
    rows = []
    for y in range(out_h):
        samples = []
        for channel in range(use):
            row = planes[channel][y]
            row = row[::sample] if sample == 2 else row  # 16-bit: the high byte
            samples.append(row[::step].ljust(out_w, b"\x00"))
        if mode == 4:  # CMYK is stored inverted: 255 means no ink
            c, m, yy, k = samples[:4]
            rgb = bytearray(out_w * 3)
            for x in range(out_w):
                rgb[3 * x] = c[x] * k[x] // 255
                rgb[3 * x + 1] = m[x] * k[x] // 255
                rgb[3 * x + 2] = yy[x] * k[x] // 255
            rows.append(bytes(rgb))
            continue
        line = bytearray(out_w * use)
        for channel in range(use):
            line[channel::use] = samples[channel]
        rows.append(bytes(line))
    out_channels = 3 if mode == 4 else use
    if len(set(rows)) == 1 and len(set(rows[0][i:i + out_channels] for i in range(0, len(rows[0]), out_channels))) == 1:
        return None  # one flat color: saved without "Maximize compatibility"
    return _png(out_w, out_h, rows, out_channels), out_w, out_h


def read(path, max_edge=1600):
    """{"width", "height", "depth", "mode", "psb", "layers" (count), "tree" (text), "png" or None,
    "thumbnail" (JPEG bytes or None), "preview_size"}."""
    with open(path, "rb") as handle:
        data = handle.read()
    r = Reader(data)
    if r.take(4) != b"8BPS":
        raise ValueError("This is not a Photoshop file.")
    version = r.u16()
    psb = version == 2
    r.take(6)
    channels, height, width, depth, mode = r.u16(), r.u32(), r.u32(), r.u16(), r.u16()
    r.take(r.u32())  # color mode data
    thumbnail = None
    resources_end = r.pos + 4
    resources_end += r.u32()
    while r.pos + 12 <= resources_end:
        if r.take(4) != b"8BIM":
            break
        ident = r.u16()
        name_length = r.u8()
        r.take(name_length + (0 if (name_length + 1) % 2 == 0 else 1))
        size = r.u32()
        block = r.take(size)
        if size % 2:
            r.take(1)
        if ident in (1036, 1033) and len(block) > 28:
            thumbnail = block[28:]
    r.pos = resources_end
    section_length = r.u64() if psb else r.u32()
    section_end = r.pos + section_length
    layers, merged_alpha = [], False
    if section_length:
        try:
            info_length = r.u64() if psb else r.u32()
            info_end = r.pos + info_length
            if info_length:
                layers, merged_alpha = _layers(r, psb, info_end)
            else:
                # 16- and 32-bit files keep their layers in a tagged block after the global mask.
                r.pos = info_end
                r.pos += 4 + r.u32()
                while r.pos + 12 <= section_end:
                    if r.take(4) not in (b"8BIM", b"8B64"):
                        break
                    key = r.take(4)
                    size = r.u64() if psb and key in LONG_KEYS else r.u32()
                    if key in (b"Lr16", b"Lr32", b"Layr"):
                        layers, merged_alpha = _layers(Reader(data, r.pos), psb, r.pos + size)
                        break
                    r.pos += size + (size % 4 and 4 - size % 4)
        except (ValueError, struct.error):
            pass
    header = (channels, height, width, depth, mode, psb)
    composite = None
    try:
        composite = _composite(data, section_end, header, merged_alpha, max_edge)
    except (ValueError, struct.error, IndexError):
        composite = None
    tree = _tree(layers)
    return {
        "width": width, "height": height, "depth": depth, "mode": MODES.get(mode, str(mode)), "psb": psb,
        "layers": sum(1 for layer in layers if layer["section"] != 3), "tree": describe_tree(tree),
        "png": composite[0] if composite else None, "preview_size": composite[1:] if composite else None,
        "thumbnail": thumbnail if thumbnail and thumbnail[:2] == b"\xff\xd8" else None,
    }
