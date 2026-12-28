#!/usr/bin/env python3
"""Code-only candidate audit. Does not read profiles or print candidate secret values."""
import argparse, hashlib, json, re, struct
from pathlib import Path
p = argparse.ArgumentParser()
p.add_argument('--base-app', required=True)
p.add_argument('--app', required=True)
p.add_argument('--baseline-inventory', required=True)
p.add_argument('--inventory', required=True)
p.add_argument('--out', required=True)
p.add_argument('--scope', choices=['magpie', 'pi-recovery', 'notion', 'shutter', 'auxiliary', 'diagram', 'pi-sdk', 'finder-links', 'visual-review', 'visual-review-workbench', 'visual-review-style', 'diagram-reading', 'source-sync', 'context-openai', 'pi-compaction', 'oauth-card', 'pi-images', 'session-messages', 'pi-upgrade', 'browser-dock', 'browser-performance', 'browser-selection', 'session-groups', 'session-groups-renderer'], default='diagram')
a = p.parse_args()
base, app, out = Path(a.base_app), Path(a.app), Path(a.out)
old = {e['path']: e for e in json.loads(Path(a.baseline_inventory).read_text())['entries']}
new = {e['path']: e for e in json.loads(Path(a.inventory).read_text())['entries']}

def unsigned_macho(file):
    data = file.read_bytes()
    assert struct.unpack_from('<I', data)[0] == 0xfeedfacf, 'Expected arm64 Mach-O'
    ncmds = struct.unpack_from('<I', data, 16)[0]
    offset, signature = 32, None
    for _ in range(ncmds):
        command, size = struct.unpack_from('<II', data, offset)
        if command == 0x1d:
            signature = struct.unpack_from('<II', data, offset + 8)
        offset += size
    assert signature is not None, 'Missing embedded signature'
    start, size = signature
    assert start + size == len(data), 'Unexpected trailing data after signature'
    return data[:start]

executable = 'Contents/MacOS/Craft Agents'
base_code = unsigned_macho(base / executable)
candidate_code = unsigned_macho(app / executable)
assert base_code == candidate_code, 'Executable code changed beyond the embedded signature'

def allowed(rel):
    if a.scope == 'oauth-card':
        return (rel == 'Contents/Resources/app/dist/bootstrap-preload.cjs' or
                rel.startswith('Contents/Resources/app/dist/renderer/') or
                '_CodeSignature/' in rel or rel == executable)
    if a.scope in {'diagram-reading', 'browser-selection', 'session-groups-renderer'}:
        return rel.startswith('Contents/Resources/app/dist/renderer/') or '_CodeSignature/' in rel or rel == executable
    common = (rel == 'Contents/Resources/app/dist/main.cjs' or
              '_CodeSignature/' in rel or rel == executable)
    if a.scope == 'magpie' and rel == 'Contents/Resources/app/dist/bootstrap-preload.cjs':
        return True
    if a.scope in {'magpie', 'pi-recovery'}:
        return common or rel.startswith('Contents/Resources/app/dist/renderer/') or rel == 'Contents/Resources/app/resources/pi-agent-server/index.js'
    if a.scope == 'shutter':
        return common or rel.startswith('Contents/Resources/app/dist/renderer/') or rel == 'Contents/Resources/app/dist/bootstrap-preload.cjs'
    if a.scope == 'auxiliary':
        return common or rel.startswith('Contents/Resources/app/dist/renderer/') or rel in {
            'Contents/Resources/app/dist/bootstrap-preload.cjs',
            'Contents/Resources/app/dist/resources/docs/decisions.md',
            'Contents/Resources/app/dist/resources/docs/labels.md','Contents/Resources/app/dist/resources/docs/automations.md','Contents/Resources/app/dist/resources/docs/craft-cli.md',
            'Contents/Resources/app/resources/pi-agent-server/index.js'}
    if a.scope in {'browser-performance', 'session-groups'}:
        return common or rel.startswith('Contents/Resources/app/dist/renderer/')
    if a.scope == 'browser-dock':
        return (common or rel in {'Contents/Resources/app/dist/bootstrap-preload.cjs',
                                  'Contents/Resources/app/dist/browser-page-preload.cjs'} or
                rel in {'Contents/Resources/app/dist/resources/visual-review/' + file
                        for file in ('app.js', 'index.html', 'html-bridge.js', 'module-manifest.json')} or
                rel.startswith('Contents/Resources/app/dist/renderer/'))
    if a.scope == 'context-openai':
        return common or rel == 'Contents/Resources/app/dist/interceptor.cjs'
    if a.scope == 'session-messages':
        return common
    if a.scope == 'pi-upgrade' and rel in {
        'Contents/Resources/app/resources/pi-agent-server/' + file
        for file in ('codemode-worker.js', 'quickjs.wasm', 'docs/codemode.md')
    }:
        return True
    if a.scope in {'pi-images', 'pi-upgrade'}:
        return ((a.scope == 'pi-upgrade' and common) or '_CodeSignature/' in rel or rel == executable or rel in {
            'Contents/Resources/app/resources/pi-agent-server/index.js',
            'Contents/Resources/app/resources/pi-agent-server/image-resize-worker.js',
            'Contents/Resources/app/resources/pi-agent-server/photon_rs_bg.wasm',
        })
    if a.scope in {'notion', 'pi-compaction'}:
        return common or rel == 'Contents/Resources/app/resources/pi-agent-server/index.js'
    if a.scope == 'source-sync':
        return common or rel in {'Contents/Resources/app/resources/pi-agent-server/index.js', 'Contents/Resources/app/dist/resources/docs/sources.md'}
    if a.scope == 'visual-review-style':
        return ('_CodeSignature/' in rel or rel == executable or
                rel in {'Contents/Resources/app/dist/resources/visual-review/' + file
                        for file in ('index.html', 'module-manifest.json')})
    if a.scope == 'visual-review-workbench':
        return (common or rel.startswith('Contents/Resources/app/dist/renderer/')
                or rel.startswith('Contents/Resources/app/dist/resources/visual-review/')
                or rel in {'Contents/Resources/app/dist/browser-page-preload.cjs',
                           'Contents/Resources/app/dist/resources/docs/visual-review.md'})
    if a.scope == 'visual-review':
        return common or rel.startswith('Contents/Resources/app/dist/resources/visual-review/') or rel == 'Contents/Resources/app/dist/resources/docs/visual-review.md'
    if a.scope == 'pi-sdk':
        return common or rel in {
            'Contents/Resources/app/resources/pi-agent-server/index.js',
            'Contents/Resources/app/resources/antigravity-pi-agent-server/index.js',
        }
    return common or rel.startswith('Contents/Resources/app/dist/renderer/')

changed = sorted(k for k in old.keys() & new.keys() if old[k] != new[k])
added, removed = sorted(new.keys() - old.keys()), sorted(old.keys() - new.keys())
unexpected = [k for k in changed + added + removed if not allowed(k)]
diff = {'scope': a.scope, 'changedCommonFiles': len(changed), 'newFiles': len(added), 'removedFiles': len(removed),
        'changedPaths': changed, 'addedPaths': added, 'removedPaths': removed, 'unexpectedChanges': unexpected, 'executableCodeBeforeSignatureIdentical': True,
        'executableUnsignedSha256': hashlib.sha256(base_code).hexdigest()}
(out / 'baseline-diff.json').write_text(json.dumps(diff, ensure_ascii=False, indent=2) + '\n')

patterns = {
    'private-key': rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
    'github-token': rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{60,})',
    'google-api-key': rb'AIza[0-9A-Za-z_-]{35}',
    'provider-key': rb'sk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}',
}
# Individually reviewed, exact file+value digest. This is a documentation URL
# slug inside markdown-it-task-lists, not a provider credential. No bundle/test
# directory is exempted; changing this source map invalidates the review.
review = {
    ('Contents/Resources/app/dist/renderer/assets/styled-dropdown-CubmZhvM.js.map', '75ee51a2dd47ffa436a23404a7a680f59e5bd90658d1e2c81d49adc4758bc950', 'provider-key', '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'):
    'Verified markdown-it-task-lists documentation URL in the frozen wallee-v1.17.1 source map',
    ('Contents/Resources/app/dist/renderer/assets/styled-dropdown-DngMknKW.js.map',
     'e773fc3e599ba0a194de2c8ba216901371f207ba8a27ae610dd5183dfd3994f5',
     'provider-key',
     '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'):
    'Verified markdown-it-task-lists documentation URL in the byte-identical wallee-v1.11.0-rc.1 renderer',
    ('Contents/Resources/app/dist/renderer/assets/index-BmANKZKi.js.map',
     '05e45283ee1ba7a4df230f4697cb769c3a120fa89cea7a9819675f46d24960b2',
     'provider-key',
     '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'):
    'Verified markdown-it-task-lists documentation URL in the retained OAuth candidate source map',
    ('Contents/Resources/app/dist/renderer/assets/index-DhqHKzAi.js.map',
     'fd6476457843e6963617e0ab980120dd6400a19c92941945e9f8213b94bc94d8',
     'provider-key',
     '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'):
    'Verified sourcesContent: markdown-it-task-lists/index.js documentation URL slug, identical to the reviewed baseline value',
    ('Contents/Resources/app/dist/renderer/assets/index-DYOH3DVB.js.map',
     'ad5c99f913209bc8d25d41b0559dbfa108120f0669f2970abd8c4dc7365c6716',
     'provider-key',
     '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'):
    'markdown-it-task-lists documentation URL slug; reviewed source map sourcesContent, not a credential',
    ('Contents/Resources/app/dist/renderer/assets/index-36OwcIRx.js.map',
     '2731514f044dabae24c8415cc01fd55264040d542152885e9ea250c1356155c8',
     'provider-key',
     '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'):
    'Same previously reviewed markdown-it-task-lists documentation URL slug in the Finder candidate source map',
}
findings, count = [], 0
for file in app.rglob('*'):
    if not file.is_file() or file.is_symlink() or file.suffix not in {'.js', '.cjs', '.mjs', '.map', '.json', '.md', '.ts', '.tsx', '.html', '.css', '.txt'}:
        continue
    count += 1
    data = file.read_bytes()
    digest, rel = hashlib.sha256(data).hexdigest(), str(file.relative_to(app))
    for kind, pattern in patterns.items():
        for match in re.finditer(pattern, data):
            matched_digest = hashlib.sha256(match.group()).hexdigest()
            reason = review.get((rel, digest, kind, matched_digest))
            if (a.scope in {'magpie', 'pi-recovery', 'shutter', 'auxiliary', 'pi-upgrade', 'browser-dock', 'browser-performance', 'browser-selection', 'session-groups', 'session-groups-renderer', 'visual-review-workbench', 'visual-review-style'} and not reason and kind == 'provider-key'
                    and matched_digest == '943b839ecafef60eae285966eb79ba49213426741320e3866181a28b2c7b394d'
                    and rel.startswith('Contents/Resources/app/dist/renderer/assets/') and file.suffix == '.map'
                    and data[max(0, match.start() - 31):match.start()].endswith(b'https://github.com/blog/1375-ta')):
                reason = 'Reviewed markdown-it-task-lists documentation URL slug'
            findings.append({'file': rel, 'kind': kind, 'line': data[:match.start()].count(b'\n') + 1,
                             'fileSha256': digest, 'matchSha256': matched_digest,
                             'reviewedFalsePositive': reason})
scan = {'scope': 'application text/code resources only; no user profile', 'filesScanned': count,
        'findings': findings, 'unreviewedFindings': sum(not f['reviewedFalsePositive'] for f in findings),
        'secretValuesPrinted': False}
(out / 'privacy-scan.json').write_text(json.dumps(scan, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'baselineDiff': diff, 'privacy': scan}, ensure_ascii=False, indent=2))
assert not unexpected, 'Unexpected candidate component drift'
assert scan['unreviewedFindings'] == 0, 'Review high-confidence matches locally; values are not printed'
