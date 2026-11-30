# Nihongo Trainer

A small web app for practicing Japanese kana and everyday vocabulary by typing romaji.

You see a kana character or a word, type its romaji, and the app tells you right away whether you got it right. The more often you miss something, the more often it comes back. Sign in with Google and your progress follows you across your computers and phone.

The interface is in Traditional Chinese (the quiz itself is about Japanese).

## What you can practice

- **Single kana**: hiragana, katakana, or both mixed. Choose any of:
  - basic sounds (46)
  - dakuten / handakuten sounds (25)
  - combined sounds, yōon (33)
- **Words**: about 160 common everyday words. Show them in kana or in kanji, with an optional Chinese hint. Kanji mode only asks for words that have an everyday kanji form.
- **Your own words**: after signing in, add, edit and delete custom words. They are asked together with the built-in ones and marked as "custom".

## How it works

- **Instant checking.** The answer counts as correct the moment what you typed matches, with no Enter needed. A wrong answer needs Enter (or the "skip" button), and shows the correct romaji.
- **Several spellings are accepted**: `shi` / `si`, `chi` / `ti`, `tsu` / `tu`, `fu` / `hu`, `ji` / `zi`, `sha` / `sya`, and so on. For words, every accepted spelling is generated from the individual kana, never typed in by hand. A word's `ん` must be written `nn` or `n'` when a vowel, `y` or `n` follows.
- **Mistakes come back more often.** Questions you miss are picked more often, new ones slightly more than mastered ones, and the same question is never asked twice in a row.
- **After a correct answer**, the next question can appear automatically after a pause you choose (none, 0.3 to 2.5 seconds), or only when you press any key.
- **Stats**: current streak, best streak, accuracy and question count for this session, plus a list of the kana and words you miss most.
- **Light and dark themes**, following your system setting.

## Sync across devices

Without signing in, everything works and is kept in your browser. After signing in with Google:

- Your stats, settings and custom words are stored in Firestore under your own user id, and shared by every device you sign in on.
- Stats are added up (never overwritten), so two devices used at the same time do not clobber each other. Your best streak is the highest across all devices.
- Whatever you practiced before signing in is added to your account once, then removed from the browser.
- It works offline: keep practicing without a connection and everything syncs when you are back online.

Security rules (`firestore.rules`) allow a signed-in user to read and write only their own data.

## Backup

Export your custom words and stats to a JSON file, and import them back later or on another account. Importing shows a preview first. Words are de-duplicated by content, stats are added to what you already have, and the same backup file only counts once.

## Tech stack

TypeScript and Vite with no UI framework, Firebase Authentication (Google) and Firestore, Vitest for tests, and GitHub Actions for deployment to GitHub Pages. Fonts come from Google Fonts and everything else is bundled with the app. The one other external dependency is Google sign-in itself, which loads Google's own scripts. The app icon uses the character あ from Noto Sans JP (SIL Open Font License 1.1), converted to an SVG path.

## Project layout

```
data/        Built-in kana and words (JSON)
legacy/      The original single-file version, kept as the reference for layout and behavior
src/core/    Pure functions: romaji matching, word answers, picking, stats, validation, backup format
src/data/    Storage layer: Repository interface, local and Firestore implementations, sign-in
src/state/   Quiz flow, sign-in session, custom word management
src/ui/      Rendering and event handling
tests/       Unit tests, including a question-by-question comparison with the legacy file
```

The UI never talks to Firebase directly; all user data goes through the `Repository` interface.

## Getting started

Requires Node.js 22 or newer.

```
npm install
npm run dev
```

Without any configuration the app runs in local-only mode, with no sign-in button. To enable sign-in and sync, copy `.env.example` to `.env` and fill in your Firebase web app settings.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build to `dist/` |
| `npm test` | Unit tests |
| `npm run test:rules` | Test `firestore.rules` and the Firestore code against the Firebase Emulator (needs Java) |

## Firebase setup

1. Create a Firebase project and add a web app. Copy its config values into `.env`.
2. Enable **Google** under Authentication → Sign-in method.
3. Create a Firestore database.
4. Paste `firestore.rules` into Firestore → Rules and publish.
5. Add your site's domain (for example `<your-name>.github.io`) to Authentication → Settings → Authorized domains.

The web config values are public by design (they end up in the page's JavaScript). Your data is protected by the Firestore rules and the authorized domains, not by hiding these values.

## Deployment

`.github/workflows/deploy.yml` builds and publishes the site to GitHub Pages:

- **Push to `main`**: install, run the unit tests and build, and run the rules tests against the emulator. If all pass, the site is published.
- **Pull request**: tests and build only; nothing is published.

The Vite `base` path comes from the repository name, so the site lives at `https://<your-name>.github.io/<repo-name>/`.

One-time setup in the GitHub repository:

1. Settings → Pages → Source: **GitHub Actions**.
2. Settings → Secrets and variables → Actions: add these six secrets with the values from your Firebase web app:
   `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.

If the secrets are missing, the site is still published but runs in local-only mode, and the workflow prints a warning.

## Contributing

See [CLAUDE.md](CLAUDE.md) for the project rules: the layout of the original version must not be redesigned, which words are accepted, and how user data must be written.
