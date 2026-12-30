import { describe, expect, test } from 'bun:test';
import { isHeavyCommand } from './heavy-command.ts';

describe('heavy shell invocation detection', () => {
  test('identifies actual commands through common shell wrappers and pipelines', () => {
    for (const cmd of [
      'CRAFT_HEAVY=1 python3 verify.py',
      'ffmpeg -v error -i input.mov result.mp4',
      'cd /work && "/opt/My Tools/ffmpeg" -hide_banner -i in.mov out.mp4',
      'set -e\n# encode next\nFFREPORT=file=report env A=B nice -n 5 ffmpeg -i a b',
      'find . -name "*.png" -exec /opt/homebrew/bin/tesseract {} stdout \\;',
      'printf path | xargs -P 2 -n 1 ocrmypdf -l chi_sim',
      '/bin/zsh -lc \'cd "input files" && /usr/bin/env python3 -u "视频 转码.py"\'',
      'timeout 30 sh -c "ffmpeg -i a b"',
      'rtk proxy bash -c \'tesseract page.png stdout\'',
      '(nohup ./extract_frames.py in.mov > frames.log 2>&1 &)',
      'for item in *.mov; do ffmpeg -i "$item" out.mp4; done',
      'cat in | \\\n /opt/homebrew/bin/ffmpeg -i - out.mp4',
      'avconvert --source input.mov --output output.mp4',
      'swift /tmp/vision_ocr.swift input.png',
    ]) expect({ cmd, heavy: isHeavyCommand(cmd) }).toEqual({ cmd, heavy: true });
  });

  test('identifies media scripts, inline Python, and quoted heredocs without opening files', () => {
    for (const cmd of [
      'python3.12 /tmp/video_export.py',
      'python3 -u encode.py', 'python3 /tmp/clips.py',
      '/opt/venv/bin/python -u "tools/run ocr.py" input.png',
      'uv run --python 3.12 python -m ocrmypdf in.pdf out.pdf',
      'python3 render.py --input clip.mp4',
      'python3 -c \'import cv2; cap = cv2.VideoCapture("input.mov")\'',
      'python3 - <<\'PY\'\nimport subprocess\nsubprocess.run(["ffmpeg", "-i", path])\nPY',
      'python <<EOF\nimport pytesseract\npytesseract.image_to_string(img)\nEOF',
      'bash <<\'EOF\'\npython3 -m paddleocr\nEOF',
      'swift - <<\'SWIFT\'\nlet request = VNRecognizeTextRequest()\nSWIFT',
      'swift -e \'let request = VNRecognizeTextRequest()\'',
      'python3 - <<\'PY\' | head -20\nimport cv2\ncap=cv2.VideoCapture(path)\nPY',
      'python - <<PY > out.txt\nfrom Vision import VNRecognizeTextRequest\nr=VNRecognizeTextRequest.alloc()\nPY',
      'cat <<EOF\nbody\nEOF\nffmpeg -i a b',
    ]) expect({ cmd, heavy: isHeavyCommand(cmd) }).toEqual({ cmd, heavy: true });
  });

  test('leaves ordinary work, help, tool lookup and quoted examples alone', () => {
    for (const cmd of [
      'git status', 'ls /opt/ffmpeg', 'which ffmpeg', 'command -v tesseract', 'type ffmpeg',
      'ffmpeg -version', 'ffmpeg -hide_banner -encoders', 'tesseract --list-langs', 'ocrmypdf --help',
      'ffprobe -i input.mov', 'python3 --version', 'python -m pip install opencv-python',
      'python3 /tmp/video/scripts/notes.py', 'python -c \'print("ffmpeg")\'',
      'rg -n "ffmpeg|ocr" scripts/', 'git log --grep=ffmpeg', 'cat video_ocr.py',
      'echo "ffmpeg -i a b"', 'echo "example; ffmpeg -i a b"', 'bash -lc \'echo "usage; ffmpeg foo"\'',
      'cat <<\'EOF\'\nffmpeg -i sample test\nEOF', 'echo done # ffmpeg -i a b',
      'python3 - <<\'PY\'\nprint("video_ocr.py")\nPY',
      'python - <<PY\nimport cv2\nprint(cv2.__version__)\nPY',
      'cat <<EOF | tee list\nffmpeg -i x y\nEOF',
    ]) expect({ cmd, heavy: isHeavyCommand(cmd) }).toEqual({ cmd, heavy: false });
  });
});
