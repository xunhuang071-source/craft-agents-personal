"""Compare offline Pi request captures and Notion passage fixtures. Requires tiktoken."""
import json, sys, pathlib, tiktoken
enc = tiktoken.get_encoding('o200k_base')
def capture(file, marker):
    lines = pathlib.Path(file).read_text().splitlines()
    return json.loads(next(line[len(marker):] for line in lines if line.startswith(marker)))
def count(s):
    return len(enc.encode_ordinary(s))
base, after, page = sys.argv[1:]
initial, current = [count(json.dumps(capture(p, 'NOTION_BUDGET '), separators=(',', ':'), ensure_ascii=False)) for p in (base, after)]
full, part, unchanged = map(count,capture(page,'PASSAGE_BUDGET '))
print(json.dumps(dict(encoding='o200k_base', fixture=True, originalTools=initial, newTools=current, full=full, focus=part, unchanged=unchanged)))
assert current <= initial * 0.2 and part <= full * 0.2 and unchanged < part
