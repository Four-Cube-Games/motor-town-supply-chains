# Motor Town Supply Chains

An interactive guide to the cargo economy of *Motor Town: Behind the Wheel*: where every cargo comes from, where it goes, and what each facility makes. The data is read directly from your own installed copy of the game.

The repo has two parts:

- **`generator/`** is the program that reads the game's files and writes the data.
- **`app/`** is the guide itself, a React page with no build step that displays that data.

No game data is included. You run the generator once against your install, then open `app/index.html`.

## Screenshots

**Explore**: pick a cargo to see what it is made from, what it is made into, and where to pick it up and deliver it.

![Explore tab showing the production chain for Steel Coil with its pickup and delivery sites](docs/screenshots/explore.png)

**Planner**: lay out a supply chain as numbered hauls, and mark each one as run by an AI driver or a player.

![Planner tab with a five-step steel coil plan, one haul and one task assigned to players](docs/screenshots/planner.png)

**Flow**: every supply chain on the island as a Sankey diagram, raw sites on the left and end users on the right.

![Flow tab showing all facility types connected by cargo flows](docs/screenshots/flow.png)

Click a bar in the Flow tab to see only what feeds it and what it feeds, with hourly rates.

![Flow tab focused on the steel mill, with its inputs and outputs listed](docs/screenshots/flow-focus.png)

## Quick start

You need:

- Motor Town installed
- [.NET 10 SDK](https://dotnet.microsoft.com/download)
- [Node.js](https://nodejs.org) 18 or later
- the pak encryption (AES) key for your game build
- a `.usmap` mappings file for your game build (see [Getting a mappings file](#getting-a-mappings-file))

Steps:

1. Copy `generator/config.example.json` to `generator/config.local.json` and fill in the game folder and the key. That file is ignored by git.
2. Put your `.usmap` file in `generator/mappings/`.
3. From the repo folder, run:

   ```powershell
   node generator\generate.js
   ```

4. Open `app\index.html` in a browser.

The generator takes about a minute. It writes `app\data\guide.js` and `app\data\worldmap.jpg`. The first run also downloads the NuGet packages and the Oodle decompression library.

Settings can also be given on the command line (`--game`, `--usmap`, `--aes-key`) or as environment variables (`MT_GAME_DIR`, `MT_USMAP`, `MT_AES_KEY`). `--skip-extract` reuses the raw files from the previous run, which is useful when changing only the JavaScript steps.

## Getting a mappings file

The `.usmap` file describes how the game's data is laid out. It cannot be read from the installed files; it has to be dumped from the running game, and it goes out of date whenever the game updates. The generator checks for this: if the mappings do not match the game build, it stops with "The mappings file is out of date" and leaves the existing data alone.

To make one:

1. Install [UE4SS](https://github.com/UE4SS-RE/RE-UE4SS) into the game's `MotorTown\Binaries\Win64` folder.
2. Dump the mappings from inside the running game. A one-line Lua mod that calls `DumpUSMAP()` does it.
3. Copy the `.usmap` file it writes (inside the UE4SS folder) to `generator\mappings\`, named after the game build, and remove UE4SS again.

The generator uses the newest file in `generator\mappings\` unless `usmap` is set in the config. The AES key can also change with a game update.

## What the generator does

1. **Extract** (`generator/extract`, C#, uses [CUE4Parse](https://github.com/FabianFG/CUE4Parse)): opens the pak files and writes three things into `generator/.work/raw`: the cargo tables and delivery-point blueprints as JSON, every delivery point placed on the Jeju map with its position, and the world map texture.
2. **Normalize** (`generator/lib/normalize.js`): merges each blueprint with its parent classes and each placed site with its per-site overrides.
3. **Build the guide** (`generator/lib/guide.js`): groups drop-off points with the factory they feed, classifies each recipe (make, relay, boost or use), gives things readable names, and drops what the page does not need.

## The app

`app/index.html` works straight from disk and needs no server. (The fonts load from Google Fonts; offline it falls back to system fonts.) Until the generator has been run, it shows a message saying there is no data.

It has three tabs:

- **Explore**: pick a cargo to see its production chain, where to pick it up, where to deliver it, and those places on the map.
- **Planner**: build a supply chain as a list of hauls, mark each one as run by an AI driver or a player, and share the plan as text. Plans are saved in the browser.
- **Flow**: a Sankey diagram of every supply chain on the island.

### How the page is put together

There is no bundler and no JSX. `index.html` loads React 18 and [htm](https://github.com/developit/htm) from `app/vendor/` as plain scripts, then the data, then the app's own files in order. Components are written with htm's tagged templates, which read like JSX. React 18 is used because it is the last version shipped as a plain script file; React 19 needs a module loader, which browsers block for pages opened from disk.

| File | What it holds |
|---|---|
| `data/guide.js` | The game data, as `window.MT_GUIDE = {...}`. Generated, not in the repo. |
| `data/worldmap.jpg` | The in-game world map. Generated, not in the repo. |
| `js/model.js` | Lookups and helpers shared by all views |
| `js/explore.js` | Explore tab |
| `js/planner.js` | Planner tab |
| `js/flowmodel.js` | Turns the data into the Sankey's nodes and links |
| `js/flow.js` | Flow tab |
| `js/app.js` | Header, tabs and shared state |
| `styles.css` | All styling |

## Limits of the data

- It shows what the files say, not measured behaviour. Treating a recipe with a speed multiplier and no output as a "boost" is a reading of the field names and has not been tested in game.
- Payment formulas, demand curves and town growth are not included.
- Flow rates assume every recipe runs at full speed all the time.

## Notes

- This is a fan project and is not affiliated with the developers of Motor Town.
- The build prints vulnerability warnings for `SixLabors.ImageSharp`. That package is a dependency of CUE4Parse; the extractor only reads your own game files with it.
- `app/vendor` holds React (MIT licence) and htm (Apache 2.0 licence), unmodified.
