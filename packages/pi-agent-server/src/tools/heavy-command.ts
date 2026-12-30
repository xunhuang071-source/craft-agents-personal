import { basename } from 'node:path';

// Scheduling hint only. Never expand variables, evaluate expressions, read scripts or
// feed parsed tokens back to the shell. Permissions apply to the original command.
const mediaTool = /^(?:ffmpeg(?:-\d+)?|avconv|avconvert|handbrakecli|tesseract|ocrmypdf|paddleocr|easyocr|rapidocr|macocr|visionocr|ocr)$/i;
const scriptName = /^(?:encode|clips|render|extract_frames)\.(?:py|sh)$|video|ffmpeg|moviepy|opencv|ocr|transcod|extract[_-]?frames?|frame[_-]?extract|视频|抽帧|转码|文字识别/i;
const pythonCode = /\b(?:cv2|moviepy|imageio_ffmpeg|ffmpeg|pytesseract|paddleocr|easyocr|rapidocr|ocrmypdf)\.(?!__version__\b)|\b(?:VideoFileClip|VideoCapture|VideoWriter|PaddleOCR|RapidOCR|av\.open|imageio\.(?:get_reader|get_writer|imopen))\s*\(/i;
const visionCode = /\bVNRecognizeTextRequest(?:\.alloc)?\s*\(/;
const pythonSubprocess = /\b(?:subprocess\.|os\.(?:system|popen)\s*\()/;

function mediaCode(code: string): boolean {
  return pythonCode.test(code) || visionCode.test(code) ||
    (pythonSubprocess.test(code) && /\b(?:ffmpeg|tesseract|ocrmypdf)\b/i.test(code));
}
const videoPath = /\.(?:mp4|mov|mkv|avi|webm|m4v|mpeg|mpg|mts)$/i;
const probe = /^--?(?:h|help|version|formats|codecs|encoders|decoders|filters|devices|hwaccels|list-langs|list-languages)$/i;

function pythonJob(args: string[], stdin: string): boolean {
  for (let i = 0; i < args.length; i++) {
    const value = args[i]!;
    if (value === '-') break;
    if (value === '-c') return mediaCode(args[i + 1] ?? '');
    if (value === '-m') return scriptName.test(args[i + 1] ?? '');
    if (value === '-W' || value === '-X') { i++; continue; }
    if (value.startsWith('-')) continue;
    return scriptName.test(basename(value)) || args.slice(i + 1).some(arg => videoPath.test(arg));
  }
  return mediaCode(stdin);
}

function heavyInvocation(words: string[], stdin: string, depth: number): boolean {
  let i = 0;
  while (i < words.length) {
    const word = words[i++]!;
    if (/^[A-Za-z_][\w]*=/.test(word)) continue;
    const name = basename(word);
    if (name === 'command' && /^-[vV]$/.test(words[i] ?? '')) return false;
    if (/^(?:command|exec|time|nohup|nice|taskpolicy|env|timeout|gtimeout|rtk|xargs|uv|poetry|conda|do|then|if|!)$/.test(name)) {
      if (name === 'rtk' && words[i] === 'proxy') i++;
      if (/^(?:uv|poetry|conda)$/.test(name)) {
        if (words[i++] !== 'run') return false;
      }
      while (words[i]?.startsWith('-')) {
        const flag = words[i++]!;
        if (/^(?:-n|-P|-I|-L|-u|-C|-s|-k|--python|--project|--with|--name)$/.test(flag)) i++;
      }
      if (name === 'timeout' || name === 'gtimeout') i++;
      continue;
    }
    if (name === 'find') {
      const exec = words.indexOf('-exec', i);
      if (exec < 0) return false;
      i = exec + 1;
      continue;
    }
    if (/^(?:sh|bash|zsh|dash)$/.test(name) && depth < 3) {
      const flag = words.findIndex((arg, j) => j >= i && /^-[a-z]*c[a-z]*$/i.test(arg));
      if (flag >= 0) return isHeavyCommand(words[flag + 1] ?? '', depth + 1);
      return isHeavyCommand(stdin, depth + 1) || words.slice(i).some(arg => /\.sh$/.test(arg) && scriptName.test(basename(arg)));
    }
    const args = words.slice(i);
    if (args.some(arg => probe.test(arg)) || (args.length === 1 && /^-[vV]$/.test(args[0]!))) return false;
    if (name === 'swift') return visionCode.test(stdin) || args.some((arg, j) =>
      (arg === '-e' && visionCode.test(args[j + 1] ?? '')) || (/\.swift$/.test(arg) && scriptName.test(basename(arg))));
    if (mediaTool.test(name)) return true;
    if (/^(?:pythonw?|pypy)(?:\d+(?:\.\d+)*)?$/.test(name)) return pythonJob(args, stdin);
    return /\.(?:py|sh|swift)$/i.test(name) && scriptName.test(name);
  }
  return false;
}

/** Scan simple commands, preserving quoted arguments and treating here-documents as data. */
export function isHeavyCommand(command: string, depth = 0): boolean {
  if (/^\s*CRAFT_HEAVY=1\s+/.test(command)) return true;
  if (!/ffmpeg|avconv|handbrake|tesseract|ocr|python|pypy|\.py\b|\.sh\b|swift/i.test(command)) return false;
  const text = command.replace(/\\\r?\n/g, '');
  const token = /#[^\n]*|<<-?|[\n;|&()<>]|(?:[^\s;|&()<>'"\\]|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+/g;
  let words: string[] = [];
  let delimiter: string | undefined;
  let inputCommand: string[] | undefined;
  let redirect = false;
  let match: RegExpExecArray | null;
  while ((match = token.exec(text))) {
    const part = match[0];
    if (part.startsWith('#')) continue;
    if (part === '<<' || part === '<<-') { delimiter = ''; continue; }
    if (part === '<' || part === '>') { redirect = true; continue; }
    if (/^[\n;|&()]$/.test(part)) {
      let stdin = '';
      // In `python <<PY | tee log`, the here-document belongs to python.
      if (delimiter && part !== '\n') inputCommand ??= words;
      if (delimiter && part === '\n') {
        const start = token.lastIndex;
        while (token.lastIndex < text.length) {
          const end = text.indexOf('\n', token.lastIndex);
          const next = end === -1 ? text.length : end;
          if (text.slice(token.lastIndex, next).trim() === delimiter) {
            stdin = text.slice(start, token.lastIndex);
            token.lastIndex = next;
            break;
          }
          token.lastIndex = next + 1;
        }
      }
      if (inputCommand && stdin && heavyInvocation(inputCommand, stdin, depth)) return true;
      if (heavyInvocation(words, inputCommand ? '' : stdin, depth)) return true;
      words = [];
      if (part === '\n') {
        delimiter = undefined;
        inputCommand = undefined;
      }
      redirect = false;
      continue;
    }
    const value = part.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"|\\(.)/g,
      (_, single, double, escaped) => single ?? double?.replace(/\\(["\\$`])/g, '$1') ?? escaped);
    if (delimiter === '') delimiter = value;
    else if (redirect) redirect = false;
    else words.push(value);
  }
  return heavyInvocation(words, '', depth);
}
