import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// edge-tts (pip install edge-tts) renders neural voices; set EDGE_TTS to its path.
const EDGE_TTS = process.env.EDGE_TTS || 'edge-tts';

const srtTime = (stamp) => {
  const [h, m, rest] = stamp.split(':');
  const [s, ms] = rest.split(/[,.]/);
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
};

function parseSrt(text) {
  return text
    .trim()
    .split(/\r?\n\r?\n/)
    .map((block) => block.split(/\r?\n/))
    .filter((lines) => lines.length >= 3)
    .map(([, times, ...words]) => {
      const [start, end] = times.split(' --> ');
      return { start: srtTime(start), end: srtTime(end), text: words.join(' ').trim() };
    });
}

/** Splits long sentence cues into caption-sized pieces, timed by word share. */
function captionCues(cues, maxChars = 78) {
  return cues.flatMap((cue) => {
    const words = cue.text.split(/\s+/);
    if (cue.text.length <= maxChars) return [cue];
    const chunks = [];
    let current = [];
    for (const word of words) {
      if ([...current, word].join(' ').length > maxChars && current.length) {
        chunks.push(current);
        current = [];
      }
      current.push(word);
    }
    if (current.length) chunks.push(current);
    const total = cue.text.replace(/\s+/g, '').length;
    let at = cue.start;
    return chunks.map((chunk) => {
      const text = chunk.join(' ');
      const span = ((cue.end - cue.start) * text.replace(/\s+/g, '').length) / total;
      const piece = { start: at, end: at + span, text };
      at += span;
      return piece;
    });
  });
}

async function duration(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(stdout.trim());
}

/** Renders each scene's voiceover; returns { id: { audio, duration, cues } }. */
export async function renderVoice(scenes, { voice, rate, outDir }) {
  const result = {};
  for (const scene of scenes) {
    const audio = join(outDir, `${scene.id}.mp3`);
    const subs = join(outDir, `${scene.id}.srt`);
    const args = ['--voice', voice, `--rate=${rate}`, '--text', scene.text, '--write-media', audio, '--write-subtitles', subs];
    // The voice service drops connections now and then: retry with a pause.
    for (let attempt = 0; ; attempt += 1) {
      try {
        await run(EDGE_TTS, args);
        break;
      } catch (error) {
        if (attempt >= 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 5000 * (attempt + 1)));
      }
    }
    result[scene.id] = { audio, duration: await duration(audio), cues: captionCues(parseSrt(readFileSync(subs, 'utf8'))) };
  }
  return result;
}
