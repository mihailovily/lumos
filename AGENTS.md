# Working on Lumos

Lumos is a single-user Windows application: Python 3.13 / FastAPI / SQLite, React + TypeScript + Vite.
Keep user-facing text in Russian. The user's Apple Music web screenshots are the visual source of truth.
Match their layout, density, typography, surfaces, artwork, and states literally. Do not invent a landing page,
decorative record covers, oversized slogans, promotional sections, letter-spaced labels or an alternative brand style.
Brand text is `lumos`; clicking it resets search, never the queue or chosen formats.
Desktop sidebar: 20 px outer padding, 12 px item padding, 40 px rows, 4 px gaps.
Desktop: ~260 px sidebar, cyan navigation icons, gray selection, neutral #1f1f1f dark background.
Mobile (<768 px): 52 px header with hamburger, centered Lumos and settings; reveal navigation as a panel.
Do not add a player. Keep all download features and explicit source/quality selection.
References: C:/Users/mihai/OneDrive/Изображения/Screenshots/Снимок экрана 2026-11-23
002643.png (desktop search), 002653.png (album), 002720.png (playlist),
003039.png / 003045.png / 003057.png (mobile shell/search/menu).
Compare screenshot content areas at equal CSS scale, excluding browser chrome. Apple HIG resolves behavior questions.
Preserve the user's saved theme; verify dark first and also light/system.

## Layout and commands
- `src/lumos`: API, providers, job persistence and isolated download worker.
- `frontend`: React UI. Production build is served by FastAPI; no Node server is needed at runtime.
- `tests`: isolated unit/API/provider-contract tests. No tests may require an account by default.
- `.local`: ignored runtime data and default downloads. Never put secrets in this directory.
- Install: `python -m venv .venv`, `.venv\Scripts\python -m pip install -r requirements.lock`,
  `.venv\Scripts\python -m pip install --no-deps -e .`, then `npm ci --prefix frontend`.
- Check: `.venv\Scripts\python -m pytest`, `.venv\Scripts\ruff check .`,
  `npm run build --prefix frontend`, `git diff --check`.
- Run: `start.cmd` or `.venv\Scripts\python -m lumos.launcher`.

## Invariants
- Bind only to 127.0.0.1. Validate Host, Origin, input URLs, local wrapper addresses and output paths.
- Provider input and output models are shared. Keep credentials out of models, SQLite, events and logs.
- Store tokens through OS keyring (Windows Credential Manager); never add plaintext fallback storage.
- Spawn tools with argument arrays, `shell=False`. Downloads run in cancellable subprocesses.
- Never mark a codec or quality as available until probed. Never silently downgrade a selected format.
- Lossy audio must never be converted to FLAC/ALAC and labelled lossless. Verify the resulting file.
- Source selection is always manual. Show differing editions, remix/live/remaster and uncertain matches.
- Do not expose provider media URLs, session credentials or decryption material to the browser.
- Existing files are not overwritten. Cancelled/incomplete files stay outside the library.
- Preserve LICENSE, existing Git remote and unrelated user edits.
- Do not commit, push, deploy or leave test servers running unless the user explicitly asks.

History clearing must preserve the library. Delete files only by registered job IDs with explicit UI confirmation.
Test deletion exclusively on isolated QA files; never clear the user library during checks.

## Verification
Cover URL validation, edition matching, quality downgrade rejection, persistence/restart, cancellation,
partial failures, missing tools and expired authentication. Inspect desktop/mobile and both themes.
Distinguish mocked/provider-contract checks from actual authenticated downloads in every delivery report.
Do not claim Apple Music or Yandex is verified without an actual account-backed download.
