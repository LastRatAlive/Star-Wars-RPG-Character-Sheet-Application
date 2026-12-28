# Working on the campaign console

A React and Firestore web app for running FFG Star Wars campaigns: character sheets, dice, combat, notes, and an optional ship module. @README.md covers the layout, the data and the commands.

## This repo is public
- Never commit campaign data, character or player names, emails, GM secrets, or rules text such as talent descriptions. They live in Firestore and are loaded from files outside this repo.
- Before committing, read `git diff` for names and emails. Tests use made-up people at `@test.example`.
- The Firebase web config in `.env.production` is public by design. Nothing else that looks like a key is.

## Design rules
- **Campaign-neutral.** The console is meant for several campaigns, some without a ship. Names and numbers come from data, not code. The ship is a module that can be off.
- **Don't design out the Force.** Force careers, Force powers and Morality will be needed later.
- **Phones first for player pages.** Laptops keep the wide layout. `usePhone()` decides. Tap targets must be finger-sized.
- **No audio in the app.** It writes a sound's name to a feed (`src/sound.ts`), and a separate Discord bot plays it.
- **Secrets are enforced by `firestore.rules`,** not by hiding things on screen. If a player must not know it, it can't be in a record they can read. GM-only data goes under `gm/**`.
- **Each game rule is written once** in `src/rules/`, with a test beside it. Pages, and the Obsidian plugin, only display the results.
- Firestore's free plan allows 50,000 reads a day. Don't add listeners that reread whole collections.

## Where things are
| Path | Holds |
| :--- | :--- |
| `src/App.tsx` | Sign-in, which pages each role gets, top-level data |
| `src/actions.ts` | Nearly all writes to the database |
| `src/encounterActions.ts`, `src/shipRoundActions.ts` | Writes for personal and ship combat |
| `src/rules/` | Game rules and their tests |
| `src/model.ts` | Shapes of stored records |
| `obsidian/` | The Obsidian plugin. It reuses `src/rules/` and only ever reads |
| `scripts/import.mjs` | Loads data files. Its header explains `--add`, `--merge` and `--force` |
| `tests/` | Access rule tests |

Roles are `gm`, `player` and `guest`. A guest can look but not change anything: writes in the rules ask for `isPlayer()`, not `isMember()`.

## Testing
1. `npm test`, `npx oxlint` and `npm run build`. Lint has no errors but 17 known warnings (`only-export-components`, `set-state-in-effect`, `exhaustive-deps`); don't add to them.
2. If `firestore.rules` changed, `npm run test:rules`. It starts its own emulator, so stop any other one first. To use one that is already running: `npx vitest run --config vitest.rules.config.ts`. **That wipes the emulator's data**, so fill it again afterwards.
3. Try the change in the browser: `npm run emulators`, fill the test database, then `npm run dev`. The sign-in page has test buttons for each role. Check as the GM **and** as a player, on a laptop and at phone size (375 wide).

- `localhost:5173` and `[::1]:5173` keep separate sign-ins, so two roles can be open at once.
- The emulator forgets everyone when it restarts. A browser still signed in from before shows SYNCING: sign out and in again.

## Publishing
Pushing `main` runs the tests and publishes to GitHub Pages. **Publish only when the user asks.** Build on a local branch and let them decide.

1. If `firestore.rules` changed, deploy it first: `npx firebase deploy --only firestore:rules --project star-wars-rpg-e47cd`.
2. Import any new data the change needs.
3. Merge to `main` and push. The build takes about a minute.
4. Check that the live bundle contains the change. Add `?v=N` to the address to skip a cached copy.

## Working on the live database
- With `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` set, scripts use the emulator. **Without it they write to the live campaign**, using the owner's gcloud sign-in.
- `--force` overwrites live records, including what players have changed. Never use it on the live campaign. Use `--add` for new records and `--merge` for new fields.
- For a one-off fix, read the record, change it in a transaction that checks it is still what you read, then read it back.
