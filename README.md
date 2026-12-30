# Iron Aegis Ship Console

A live ship console for the *Iron Aegis* bridge crew. The GM runs the ship from a control panel; each player opens their own station in a browser and sees the ship change as it happens.

A campaign platform for FFG Star Wars games, with the ship console as a module a campaign can switch on. Each campaign keeps its own members, data and GM secrets under `campaigns/{id}`.

This repo holds code only. Campaign data and GM secrets live in Firestore, behind the access rules in `firestore.rules`.

## Layout
- `src/rules/`: game rules, each written once with a test (crew strength, setback dice, dice pools, hits and zones, power tokens, casualties, fuel).
- `src/model.ts`: the shapes of the stored records.
- `firestore.rules`: who can read and change what. Tested in `tests/firestore.rules.test.ts`.
- `.github/workflows/deploy.yml`: tests, builds and publishes to GitHub Pages on every push to `main`.

## Data
All paths below are inside `campaigns/{id}/`. The campaign document itself holds its name and modules (members read, GM writes).

| Collection | Who reads | Who writes |
| :--- | :--- | :--- |
| `members/{email}` | GM; each player their own | GM |
| `tableFeeds/{id}` | Anyone who knows the ID, no account needed | GM. One record: the turn order, conditions and public rolls for the Owlbear Rodeo panel (`owlbear.html`, `src/owlbear`). It may hold only what every player sees |
| `ship/state` | Members | GM; the Engineer may change only `power.spent` |
| `departments/{id}` | Members | GM; a player may flip `acted` on their own station's teams |
| `crew`, `craft`, `cargo`, `captives` | Members | GM |
| `chats/{pair}` | GM; the two people in it | GM; those two may add a message as themselves or mark it read. Nobody else can change or delete one |
| `messages/{email}` | GM; each player their own | GM. Older one-way notes, moved into `chats` when the GM opens the app |
| `settings/people` | Members | GM's app. Player and character names, never emails |
| `threads/{id}` | GM; players see `OPEN` and `RESOLVED` | GM |
| `picks/{email}` | Members | GM; each player their own |
| `gm/**`, `log` | GM only | GM only |

Member document IDs are the player's Google email in **lower case**.

## Commands
```bash
npm install
npm test            # rule tests
npm run test:rules  # access rule tests on the local emulator (needs Java)
npm run emulators   # local database and sign-in for development
npm run dev         # the app, at http://localhost:5173
```

`npm run dev` uses the local emulators (`.env.development`). Builds for GitHub Pages use the real project (`.env.production`). The Firebase web config there is public by design.

## Obsidian plugin

`obsidian/` is a plugin that pulls live data into the GM's notes. It fills only the text between
`%% console:ship %%` and `%% /console %%` markers, and it never writes to the console.

1. Run `npm run build:obsidian` and copy both files from `dist-obsidian/` into `<vault>/.obsidian/plugins/campaign-console/`.
2. In Obsidian, turn the plugin on, enter the console's address in its settings and press **Connect**.
3. In the console, signed in as the GM, press **Connect Obsidian**.
4. Use **Insert a console section here** in any note, then **Pull from the console**.
