# Wallee Craft Agents personal distribution

## Read first

Read PERSONAL.md, personal-release.json, docs/personal/MAINTENANCE.md and docs/personal/CHANGELOG.md. They are the authoritative maintenance record. The upstream README and old skill playbook are not release instructions.

For desktop UI changes, read [the personal UI design guide](docs/personal/UI-DESIGN.md) and use the accepted Craft Agents 0.14.1 interface as the visual baseline.

## Product policy

- Maintain this personal distribution, not the official upgrade stream. Evaluate upstream only when the user asks. Never merge an upstream version wholesale.
- Freeze the renderer, both preloads, original Pi engine and network interceptor unless the user explicitly approves an exception. Preserve Sol 500K, oauthRelay and earlier backend fixes.
- Approved 2026-10-30 exception: Pi SDK 1.4.0 candidate. Rebuild both Pi bundles and required host SDK bridges, with source and locks aligned. Renderer, preloads, interceptor, Electron and CLIProxy remain frozen. Local candidate only; installation, real-account tests and publication need separate approval. See docs/personal/PI-SDK-1.4-REVIEW.md.
- Approved 2026-10-29 exception: Pele renderer/editor detection, diagram annotations and host Mermaid validation. The candidate was manually installed and accepted on 2026-10-29; stable release is wallee-v1.1.0. Do not reinstall the accepted code as part of metadata-only promotion. Use scripts/personal-build-diagram-candidate.mjs and docs/personal/PELE-REVIEW.md. Both Pi bundles, preloads and interceptor remain byte-identical; static old validator bytes in Pi are not an active fallback.
- Accepted 2026-11-11: the user installed wallee-v1.2.0-rc.2, verified historical output links in Finder, and authorized private GitHub publication as wallee-v1.2.0. Promotion changes metadata only; do not rebuild, re-sign or reinstall the accepted program. Both Pi SDK 1.4.0 bundles and the Finder fix are source-owned and locked. Use scripts/personal-build-finder-candidate.mjs and docs/personal/FINDER-LINKS-REVIEW.md for future approved work; current renderer, preloads and interceptor remain frozen.
- Accepted 2026-11-11: wallee-v1.3.0 uses standard Pi only. Build this line with `scripts/personal-build-pi-only.mjs` and retain the verified wallee-v1.2.0 base asset. Mag派 owns the replacement Antigravity connection. The managed engine branch remains a historical release input.
- Approved 2026-11-11: bundle the local visual review workbench with the personal app. Candidate wallee-v1.4.0-rc.1 may rebuild main and add versioned workbench resources/docs only; renderer, preloads, Pi and interceptor remain frozen. Use scripts/personal-build-visual-review.mjs and docs/personal/VISUAL-REVIEW-REVIEW.md. Do not auto-install or publish.
- Approved 2026-11-11: improve inline Mermaid reading size and fix existing shared image/diagram preview gestures. Renderer changes are limited to those components, their small layout helper and tests. Keep main, Pi, preloads, interceptor and the bundled workbench byte-identical to wallee-v1.4.0. Use scripts/personal-build-reading-candidate.mjs; local wallee-v1.4.1-rc.1 only, with no automatic installation or release. See docs/personal/READING-GESTURES-REVIEW.md.
- Accepted 2026-11-11: the user installed and accepted wallee-v1.4.1-rc.1 and authorized public release as wallee-v1.4.1. Installed full inventory matches the candidate. Promotion is metadata-only: do not rebuild, re-sign or reinstall. The updated renderer is now the frozen baseline in personal-release.json; further changes need approval. Main, Pi, preloads, interceptor and workbench remain identical to 1.4.0.
- Approved 2026-11-11: add optional MCP OAuth scopes and synchronize complete proxy tool snapshots on source changes. Main, standard Pi adapter and bundled sources.md may change; renderer, preloads, interceptor and visual-review resources remain frozen to 1.4.1. Pi dependencies remain 1.4.0. Branch/fork repair is explicitly excluded; use the public Pi active-tools API for removals without session recreation. Local wallee-v1.5.0-rc.1 only, no automatic install or release. See docs/personal/SOURCE-SYNC-REVIEW.md and scripts/personal-build-source-sync-candidate.mjs.
- Accepted 2026-11-11: the user installed wallee-v1.5.0-rc.1 and authorized version management and public release as wallee-v1.5.0. Full installed inventory and active sources guide match the candidate. Promote metadata only; never rebuild, re-sign or reinstall accepted bytes. Current main/standard Pi/sources.md are frozen in the 1.5.0 lock; SDK stays 1.4.0, fork logic unchanged, live OAuth grant testing was not performed.
- Approved 2026-11-17: backport only OSS #1140 bounded context discovery and #1134 OpenAI strict-tool schema preservation from v0.15.10 (`4932ebb68db8`). The interceptor freeze is lifted only for the two OpenAI adapters and test exports. Build local wallee-v1.5.1-rc.1 with `scripts/personal-build-context-openai-candidate.mjs`, using immutable `docs/personal/baselines/wallee-v1.5.0.json`. Only main and interceptor plus necessary signatures may change. Standard Pi 1.4.0, renderer, both preloads, source guide and workbench stay byte-identical. No automatic install or publication. See `docs/personal/CONTEXT-OPENAI-REVIEW.md`.
- Accepted 2026-11-17: user installed wallee-v1.5.1-rc.1 and authorized formal version management and public release as wallee-v1.5.1. Installed 1741-file / 14-link inventory exactly matches the candidate. Promotion is metadata-only; do not rebuild, re-sign or reinstall. The new main and interceptor are frozen by the 1.5.1 lock; standard Pi and all other resources retain 1.5.0 bytes. Historical reproduction of the candidate uses the immutable 1.5.0 lock.
- Accepted 2026-12-10. wallee-v1.10.0 ships the verified wallee-v1.10.0-rc.5 ZIP bytes. The user approved publication. The Antigravity model picker comes from rc.4 and rc.5 updates the main process to improve MCP tool discovery. Use docs/personal/ANTIGRAVITY-ACP-REVIEW.md and the 1.10.0 component lock for this release. The current renderer, preloads, interceptor and standard Pi 1.7.0 are the frozen baseline for later work.
- Accepted 2026-12-14: wallee-v1.11.0 promotes the installed rc.2 ZIP unchanged. Standard Pi is 1.9.0 with direct tool calls as the default. The OAuth continuation fix changes main and standard Pi only relative to rc.1. The user authorized formal version management and publication in this repository.
- Accepted 2026-12-14: wallee-v1.12.0 promotes the verified rc.3 ZIP unchanged. It updates the visual review workbench and chat draft handoff. The installed application inventory matches rc.3. Use `docs/personal/baselines/wallee-v1.12.0.json` as the formal component lock.
- Accepted 2026-12-15: wallee-v1.13.0 promotes the installed wallee-v1.13.0-rc.1 ZIP unchanged. Antigravity streams replies and tool progress, reports context usage and supports native compaction. The verified candidate hashes are in `docs/personal/baselines/wallee-v1.13.0.json`.
- Keep application identity and the existing user profile path. Do not silently change the default model or import a test profile.
- Plan first; implement only after explicit user approval. Do not interrupt or replace the running application.

- Accepted 2026-12-16: wallee-v1.14.0 ships the installed rc.1 app in a metadata-free ZIP. Preserve global auxiliary routing and the scoped legacy cleanup. See docs/personal/AUXILIARY-REVIEW.md.

- Accepted 2026-12-16: wallee-v1.15.0 promotes rc.2 unchanged. Keep the new renderer baseline and see docs/personal/NOTION-FOLLOW-UP-REVIEW.md.

- Accepted 2026-12-16: wallee-v1.15.1 ships rc.1 unchanged. Use its renderer lock. The 1.15.0 tag is an intermediate build only.

- Accepted 2026-12-17: wallee-v1.16.0 ships the installed rc.2 ZIP unchanged. Keep its renderer lock and stable spell slot IDs.

- Installed 2026-12-17: wallee-v1.17.0 matches Shutter rc.2. Preserve the main, renderer and bootstrap preload locks. Use scripts/personal-build-shutter-candidate.mjs with the immutable 1.16.0 baseline for reproduction.

- Installed 2026-12-17: wallee-v1.17.1 matches Finder rc.1. Use the 1.17.1 component lock.

## Version and release

- The repository is https://github.com/xunhuang071-source/craft-agents-personal. On 2026-11-11 the user explicitly approved making this repository and its existing release history public, and publishing the accepted workbench build as wallee-v1.4.0. This does not authorize publishing other private repositories, workspaces, skills or user data. Host source is on main; historical managed engine source remains pinned on engine.
- Commit source and lockfiles before publishing. Runtime bundle-only patches are not a complete deliverable: mirror changes in source and record any frozen resources.
- Build from repository roots using the script specified by the current release lock. Do not run the generic full Electron build; it rebuilds frozen UI/preloads/old Pi.
- Follow the manual release checklist in docs/personal/MAINTENANCE.md. Never enable imported Actions workflows or official auto-updates without separate approval.
- Keep code-only release archives in this repository's GitHub Releases, not Git/LFS. Exclude node_modules, generated binaries, profiles and logs from Git.
- Include `Co-Authored-By: Craft Agent <agents-noreply@craft.do>` on agent-created commits; use GitHub's private noreply identity, not a local hostname.

## Privacy and rollback

- Never upload real config, credentials, OAuth account directories, conversations, attachments, workspace files, environment secrets or machine memory.
- Never inspect Google credential JSON. CLIProxy owns account tokens. Tests use local fixtures and mock endpoints.
- Normal releases replace application code only. No full-profile backup/restore rehearsal, and no old data snapshot overwrites new conversations.
- A data-format migration requires a separate approved plan. Git tracks code; it is not a backup of user data.
- Scan added source and final application content locally before upload. Review false positives individually; do not broadly exclude all tests or bundles.

## Existing local worktrees

Use ~/.craft-agent/development/craft-agents-personal as the independent host repository. Check origin against personal-release.json. Legacy worktrees still share a separate Git database. Do not reset other worktrees, edit shared remotes or global Git identity, push --all, or force-push. Push only explicit approved refs to this repository URL. Keep unrelated staged/unstaged files untouched.
