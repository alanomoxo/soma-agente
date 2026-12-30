(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.SomaPsd = api;
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  // Photoshop files (.psd and .psb) without Photoshop: the layer tree (groups, text,
  // smart objects, adjustments, hidden layers) and the flattened image as a PNG.
  // Mirrors python/soma_core/psd.py. No layer pixels are decoded, and the flattened
  // image is sampled down while it is read, so large files stay fast.

  var ADJUSTMENTS = {
    levl: "Levels", curv: "Curves", brit: "Brightness/Contrast", hue2: "Hue/Saturation", "hue ": "Hue/Saturation",
    blnc: "Color Balance", vibA: "Vibrance", selc: "Selective Color", mixr: "Channel Mixer", grdm: "Gradient Map",
    phfl: "Photo Filter", expA: "Exposure", nvrt: "Invert", thrs: "Threshold", post: "Posterize", clrL: "Color Lookup", blwh: "Black & White"
  };
  var FILLS = { SoCo: "solid color fill", GdFl: "gradient fill", PtFl: "pattern fill" };
  var LONG_KEYS = ["LMsk", "Lr16", "Lr32", "Layr", "Mt16", "Mt32", "Mtrn", "Alph", "FMsk", "lnk2", "FEid", "FXid", "PxSD"];
  var MODES = { 0: "bitmap", 1: "grayscale", 2: "indexed", 3: "RGB", 4: "CMYK", 7: "multichannel", 8: "duotone", 9: "Lab" };
  var BLENDS = {
    norm: "normal", "mul ": "multiply", scrn: "screen", over: "overlay", sLit: "soft light", hLit: "hard light", dark: "darken",
    lite: "lighten", diff: "difference", colr: "color", "lum ": "luminosity", pass: "pass through", lddg: "linear dodge (add)",
    "div ": "color dodge", idiv: "color burn", smud: "exclusion", "hue ": "hue", "sat ": "saturation"
  };
  var MAC_ROMAN_HIGH = "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";

  function Reader(buf, pos) { this.buf = buf; this.pos = pos || 0; }
  Reader.prototype.need = function (size) {
    if (size < 0 || this.pos + size > this.buf.length) { throw new Error("The Photoshop file is cut short or damaged."); }
  };
  Reader.prototype.take = function (size) { this.need(size); var out = this.buf.slice(this.pos, this.pos + size); this.pos += size; return out; };
  Reader.prototype.tag = function () { return this.take(4).toString("latin1"); };
  Reader.prototype.u8 = function () { this.need(1); return this.buf[this.pos++]; };
  Reader.prototype.u16 = function () { this.need(2); var v = this.buf.readUInt16BE(this.pos); this.pos += 2; return v; };
  Reader.prototype.i16 = function () { this.need(2); var v = this.buf.readInt16BE(this.pos); this.pos += 2; return v; };
  Reader.prototype.u32 = function () { this.need(4); var v = this.buf.readUInt32BE(this.pos); this.pos += 4; return v; };
  Reader.prototype.i32 = function () { this.need(4); var v = this.buf.readInt32BE(this.pos); this.pos += 4; return v; };
  Reader.prototype.u64 = function () { var high = this.u32(); return high * 4294967296 + this.u32(); };

  function utf16be(buf) {
    var out = "";
    for (var i = 0; i + 1 < buf.length; i += 2) { out += String.fromCharCode(buf.readUInt16BE(i)); }
    return out.replace(/\u0000+$/, "");
  }

  function macRoman(buf) {
    var out = "";
    for (var i = 0; i < buf.length; i += 1) { out += buf[i] < 128 ? String.fromCharCode(buf[i]) : MAC_ROMAN_HIGH.charAt(buf[i] - 128); }
    return out;
  }

  // The text of a type layer (TySh): the "Txt " string of its descriptor.
  function textOf(block) {
    var at = block.indexOf("Txt TEXT", 0, "latin1");
    if (at < 0 || at + 12 > block.length) { return ""; }
    var count = block.readUInt32BE(at + 8);
    return utf16be(block.slice(at + 12, Math.min(block.length, at + 12 + count * 2))).replace(/\r/g, "\n");
  }

  function readLayers(r, psb, end) {
    var count = r.i16(), mergedAlpha = count < 0, layers = [];
    for (var index = 0; index < Math.abs(count); index += 1) {
      var top = r.i32(), left = r.i32(), bottom = r.i32(), right = r.i32();
      var channels = r.u16();
      r.take(channels * (psb ? 10 : 6));
      r.take(4);
      var blend = r.tag();
      var opacity = r.u8(), clipping = r.u8(), flags = r.u8();
      r.take(1);
      var extraLength = r.u32(), extraEnd = r.pos + extraLength;
      r.take(r.u32());
      r.take(r.u32());
      var nameLength = r.u8();
      var name = macRoman(r.take(nameLength));
      r.take((4 - (nameLength + 1) % 4) % 4);
      var layer = { name: name, bounds: [left, top, right, bottom], opacity: Math.round(opacity * 100 / 255), hidden: Boolean(flags & 2),
        clipped: clipping === 1, blend: BLENDS[blend] || blend.trim(), kind: "pixel", section: 0, text: "" };
      while (r.pos + 12 <= extraEnd) {
        var signature = r.tag();
        if (signature !== "8BIM" && signature !== "8B64") { break; }
        var key = r.tag();
        var size = psb && LONG_KEYS.indexOf(key) >= 0 ? r.u64() : r.u32();
        var block = r.take(Math.min(size, extraEnd - r.pos));
        if (key === "luni" && block.length >= 4) {
          layer.name = utf16be(block.slice(4, 4 + block.readUInt32BE(0) * 2));
        } else if ((key === "lsct" || key === "lsdk") && block.length >= 4) {
          layer.section = block.readUInt32BE(0);
        } else if (key === "TySh") {
          layer.kind = "text";
          layer.text = textOf(block);
        } else if (key === "SoLd" || key === "PlLd" || key === "SoLE") {
          layer.kind = "smart object";
        } else if (ADJUSTMENTS[key] && layer.kind === "pixel") {
          layer.kind = "adjustment: " + ADJUSTMENTS[key];
        } else if (FILLS[key]) {
          layer.kind = FILLS[key];
        } else if ((key === "vscg" || key === "vmsk" || key === "vsms") && layer.kind === "pixel") {
          layer.kind = "shape";
        }
      }
      r.pos = extraEnd;
      layers.push(layer);
    }
    return { layers: layers, mergedAlpha: mergedAlpha };
  }

  // Top-to-bottom tree; groups come from section dividers (bottom to top: a divider opens, the folder record closes).
  function tree(layers) {
    var stack = [[]];
    layers.forEach(function (layer) {
      if (layer.section === 3) {
        stack.push([]);
      } else if ((layer.section === 1 || layer.section === 2) && stack.length > 1) {
        var children = stack.pop();
        layer.kind = "group";
        stack[stack.length - 1].push({ layer: layer, children: children.reverse() });
      } else {
        stack[stack.length - 1].push({ layer: layer, children: [] });
      }
    });
    while (stack.length > 1) { var rest = stack.pop(); stack[stack.length - 1] = stack[stack.length - 1].concat(rest); }
    return stack[0].reverse();
  }

  function describeTree(nodes, limit) {
    var lines = [];
    limit = limit || 400;
    (function walk(list, depth) {
      list.forEach(function (node) {
        if (lines.length >= limit) { return; }
        var layer = node.layer, b = layer.bounds, details = [layer.kind];
        if (layer.kind !== "group" && b[2] > b[0]) { details.push((b[2] - b[0]) + "×" + (b[3] - b[1]) + " px at " + b[0] + "," + b[1]); }
        if (layer.hidden) { details.push("hidden"); }
        if (layer.opacity < 100) { details.push("opacity " + layer.opacity + "%"); }
        if (layer.blend !== "normal" && layer.blend !== "pass through") { details.push("blend " + layer.blend); }
        if (layer.clipped) { details.push("clipping mask"); }
        var line = new Array(depth + 1).join("  ") + "- " + (layer.name || "(no name)") + " (" + details.join(", ") + ")";
        if (layer.text) {
          var text = layer.text.trim().replace(/\n/g, " / ");
          line += ": \"" + (text.length > 300 ? text.slice(0, 300) + "…" : text) + "\"";
        }
        lines.push(line);
        walk(node.children, depth + 1);
      });
    }(nodes, 0));
    return lines.join("\n");
  }

  // CEP panels reach Buffer through the node require bridge (app.js passes node.Buffer).
  var B = typeof Buffer !== "undefined" ? Buffer : null;

  var CRC_TABLE = null;
  function crc32(buf) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n += 1) {
        var c = n;
        for (var k = 0; k < 8; k += 1) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
        CRC_TABLE.push(c >>> 0);
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i += 1) { crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8); }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // PNG bytes from rows of 8-bit samples (1 gray, 2 gray+alpha, 3 RGB, 4 RGBA).
  function png(n, width, height, rows, channels) {
    function chunk(kind, body) {
      var head = B.alloc(4), tail = B.alloc(4), typed = B.concat([B.from(kind, "latin1"), body]);
      head.writeUInt32BE(body.length, 0);
      tail.writeUInt32BE(crc32(typed), 0);
      return B.concat([head, typed, tail]);
    }
    var ihdr = B.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; ihdr[9] = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels];
    var raw = B.concat(rows.map(function (row) { return B.concat([B.from([0]), row]); }));
    return B.concat([B.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk("IHDR", ihdr),
      chunk("IDAT", n.zlib.deflateSync(raw, { level: 6 })), chunk("IEND", B.alloc(0))]);
  }

  function unpackBits(data, size) {
    var out = B.alloc(size), o = 0, i = 0;
    while (i < data.length && o < size) {
      var count = data[i++];
      if (count < 128) {
        for (var k = 0; k <= count && o < size; k += 1) { out[o++] = data[i + k]; }
        i += count + 1;
      } else if (count > 128) {
        var value = data[i++];
        for (var j = 0; j < 257 - count && o < size; j += 1) { out[o++] = value; }
      }
    }
    return out;
  }

  // The flattened image, sampled to fit maxEdge: { png, width, height } or null.
  function composite(n, buf, offset, header, mergedAlpha, maxEdge) {
    var channels = header.channels, height = header.height, width = header.width, depth = header.depth, mode = header.mode;
    if ((depth !== 8 && depth !== 16) || [1, 3, 4].indexOf(mode) < 0 || !width || !height) { return null; }
    var r = new Reader(buf, offset), compression = r.u16();
    if (compression !== 0 && compression !== 1) { return null; }
    var step = Math.max(1, Math.ceil(Math.max(width, height) / maxEdge));
    var outW = Math.ceil(width / step), outH = Math.ceil(height / step);
    var color = { 1: 1, 3: 3, 4: 4 }[mode];
    // The merged transparency is the channel after the colors, present when the layer count was negative.
    var use = Math.min(channels, color + (mergedAlpha && mode !== 4 && channels > color ? 1 : 0));
    var sample = depth / 8, rowBytes = width * sample, planes = [], channel, y;
    if (compression === 1) {
      var counts = [], starts = [];
      for (var i = 0; i < channels * height; i += 1) { counts.push(header.psb ? r.u32() : r.u16()); }
      starts.push(r.pos);
      counts.forEach(function (count) { starts.push(starts[starts.length - 1] + count); });
      for (channel = 0; channel < use; channel += 1) {
        var plane = [];
        for (y = 0; y < height; y += step) {
          var index = channel * height + y;
          plane.push(unpackBits(buf.slice(starts[index], starts[index + 1]), rowBytes));
        }
        planes.push(plane);
      }
    } else {
      for (channel = 0; channel < use; channel += 1) {
        var rawPlane = [];
        for (y = 0; y < height; y += step) {
          var at = r.pos + (channel * height + y) * rowBytes;
          rawPlane.push(buf.slice(at, at + rowBytes));
        }
        planes.push(rawPlane);
      }
    }
    var outChannels = mode === 4 ? 3 : use, rows = [], first = null, flat = true;
    for (y = 0; y < outH; y += 1) {
      var line = B.alloc(outW * outChannels);
      for (var x = 0; x < outW; x += 1) {
        var source = x * step * sample;
        var s = [];
        for (channel = 0; channel < use; channel += 1) { s.push(planes[channel][y][source] || 0); }
        if (mode === 4) {  // CMYK is stored inverted: 255 means no ink
          s = [Math.floor(s[0] * s[3] / 255), Math.floor(s[1] * s[3] / 255), Math.floor(s[2] * s[3] / 255)];
        }
        for (channel = 0; channel < outChannels; channel += 1) { line[x * outChannels + channel] = s[channel]; }
        var key = s.join(",");
        if (first === null) { first = key; } else if (flat && key !== first) { flat = false; }
      }
      rows.push(line);
    }
    if (flat) { return null; }  // one flat color: saved without "Maximize compatibility"
    return { png: png(n, outW, outH, rows, outChannels), width: outW, height: outH };
  }

  // { width, height, depth, mode, psb, layers (count), tree (text), png (Buffer or null),
  //   previewSize ([w, h] or null), thumbnail (JPEG Buffer or null) }
  function read(n, file, maxEdge) {
    if (n.Buffer) { B = n.Buffer; }
    var buf = n.fs.readFileSync(file), r = new Reader(buf);
    if (r.tag() !== "8BPS") { throw new Error("This is not a Photoshop file."); }
    var psb = r.u16() === 2;
    r.take(6);
    var header = { channels: r.u16(), height: r.u32(), width: r.u32(), depth: r.u16(), mode: r.u16(), psb: psb };
    r.take(r.u32());
    var thumbnail = null, resourcesLength = r.u32(), resourcesEnd = r.pos + resourcesLength;
    while (r.pos + 12 <= resourcesEnd) {
      if (r.tag() !== "8BIM") { break; }
      var ident = r.u16(), nameLength = r.u8();
      r.take(nameLength + ((nameLength + 1) % 2 === 0 ? 0 : 1));
      var size = r.u32(), block = r.take(size);
      if (size % 2) { r.take(1); }
      if ((ident === 1036 || ident === 1033) && block.length > 28) { thumbnail = block.slice(28); }
    }
    r.pos = resourcesEnd;
    var sectionLength = psb ? r.u64() : r.u32(), sectionEnd = r.pos + sectionLength, parsed = { layers: [], mergedAlpha: false };
    if (sectionLength) {
      try {
        var infoLength = psb ? r.u64() : r.u32(), infoEnd = r.pos + infoLength;
        if (infoLength) {
          parsed = readLayers(r, psb, infoEnd);
        } else {
          // 16- and 32-bit files keep their layers in a tagged block after the global mask.
          r.pos = infoEnd;
          r.pos += 4 + r.u32();
          while (r.pos + 12 <= sectionEnd) {
            var signature = r.tag();
            if (signature !== "8BIM" && signature !== "8B64") { break; }
            var key = r.tag(), length = psb && LONG_KEYS.indexOf(key) >= 0 ? r.u64() : r.u32();
            if (key === "Lr16" || key === "Lr32" || key === "Layr") { parsed = readLayers(new Reader(buf, r.pos), psb, r.pos + length); break; }
            r.pos += length + (length % 4 ? 4 - length % 4 : 0);
          }
        }
      } catch (error) { /* keep what was read */ }
    }
    var image = null;
    try { image = composite(n, buf, sectionEnd, header, parsed.mergedAlpha, maxEdge || 1600); } catch (error) { image = null; }
    return {
      width: header.width, height: header.height, depth: header.depth, mode: MODES[header.mode] || String(header.mode), psb: psb,
      layers: parsed.layers.filter(function (layer) { return layer.section !== 3; }).length,
      tree: describeTree(tree(parsed.layers)),
      png: image ? image.png : null, previewSize: image ? [image.width, image.height] : null,
      thumbnail: thumbnail && thumbnail[0] === 0xFF && thumbnail[1] === 0xD8 ? thumbnail : null
    };
  }

  return { read: read };
}));
