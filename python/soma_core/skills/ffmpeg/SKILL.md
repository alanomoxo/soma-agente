---
name: ffmpeg
description: Render, convert and export video and audio with FFmpeg - image sequences to MP4, adding a soundtrack, ProRes 4444 or WebM with alpha, GIF, vertical or square crops, trims and loops, loudness for social media, burned-in subtitles, frame extraction. Use when the user wants to export, convert, compress, join, cut or deliver a video or audio file.
version: 1
---

# FFmpeg for delivery

Soma downloads a static FFmpeg the first time someone attaches a video. It lives in the Soma data folder:

- Windows: `%APPDATA%\AE Agent\bin\ffmpeg.exe`
- Mac: `~/Library/Application Support/AE Agent/bin/ffmpeg`

If it is missing there, look for `ffmpeg` on the PATH. If neither exists, ask the user to attach any video once (Soma then downloads it) or to install FFmpeg.

## Where to run it

- Blender: execute_python with `subprocess.run([ffmpeg, ...], check=True, capture_output=True)`; report stderr's last lines on failure.
- Cinema 4D: the Python scripting tool, the same way.
- After Effects: execute_script with `system.callSystem('"' + ffmpeg + '" ...')`, only when the user asked for the export. Render the comp first (Render Queue or Media Encoder) to a lossless file or PNG sequence, then convert.
- Anywhere else: give the user the exact command to paste in a terminal.

Always quote paths (they often contain spaces), write next to the source unless told otherwise, add `-y` only when overwriting is intended, and never delete the source.

## Recipes

Image sequence to MP4 (H.264, plays everywhere; yuv420p needs even width and height):

```
ffmpeg -framerate 30 -i "frames/frame_%04d.png" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -movflags +faststart out.mp4
```

Add or replace the soundtrack (picture copied, audio to AAC, cut to the shorter one):

```
ffmpeg -i video.mp4 -i music.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -shortest out.mp4
```

Alpha for editing (ProRes 4444) and for the web (WebM VP9):

```
ffmpeg -framerate 30 -i "frames/f_%04d.png" -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le out.mov
ffmpeg -framerate 30 -i "frames/f_%04d.png" -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 30 out.webm
```

High-quality GIF (palette from the clip itself):

```
ffmpeg -i in.mp4 -vf "fps=15,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" -loop 0 out.gif
```

Vertical 9:16 and square 1:1 from a 16:9 master (centre crop; change `x` to reframe):

```
ffmpeg -i in.mp4 -vf "crop=ih*9/16:ih,scale=1080:1920" -c:a copy vertical.mp4
ffmpeg -i in.mp4 -vf "crop=ih:ih,scale=1080:1080" -c:a copy square.mp4
```

Trim without re-encoding (cuts land on keyframes) and exactly (re-encodes):

```
ffmpeg -ss 00:00:05 -to 00:00:12 -i in.mp4 -c copy part.mp4
ffmpeg -i in.mp4 -ss 5 -to 12 -c:v libx264 -crf 18 -c:a aac part.mp4
```

Loudness for social media (about −14 LUFS, peaks under −1 dBTP):

```
ffmpeg -i in.mp4 -c:v copy -af "loudnorm=I=-14:TP=-1:LRA=11" -c:a aac -b:a 192k out.mp4
```

Burn in subtitles (SRT or ASS; needs an FFmpeg built with libass, and on Windows the path inside the filter uses forward slashes and an escaped drive colon, e.g. `subtitles='C\:/legendas/a.srt'`):

```
ffmpeg -i in.mp4 -vf "subtitles=subs.srt:force_style='FontName=Inter,FontSize=18,Outline=2'" -c:a copy out.mp4
```

Extract frames to look at (one every half second) and a WAV for audio analysis:

```
ffmpeg -i in.mp4 -vf fps=2 "check/%03d.png"
ffmpeg -i in.mp4 -vn -ac 1 -ar 22050 audio.wav
```

Seamless loop check: compare the first and last frame (`-vf "select=eq(n\,0)"` and `-sseof -0.1`) and show both to the user.

## Delivery defaults

- Social (Instagram, TikTok, Reels, Shorts): 1080×1920, 30 fps, H.264 CRF 18–20, AAC 192k, −14 LUFS.
- YouTube: 1920×1080 or 3840×2160, the project's frame rate, CRF 16–18.
- Editing handoff: ProRes 422 HQ (`-profile:v 3`) or 4444 with alpha.
- Check the result with `ffmpeg -i out.mp4` (duration, size, fps) before telling the user it is done.
