<h1 align="center">Aklımda</h1>

<p align="center">
  <img src="assets/aklimda-icon.png" alt="Aklımda icon" width="96" height="96">
</p>

<p align="center">
  <a href="README.md">Türkçe</a> · <a href="README.en.md">English</a>
</p>

Aklımda is a local Markdown memory for projects you work on with AI tools. Keep session outcomes, decisions, and open tasks in your own folder. At the start of a new session an agent can run `context` to pick up your project, search history with `ara`, and record what changed with a local Git commit using `kaydet`.

## 1. Create your own memory

You need Node.js 22 or later and Git. There are no npm packages to install and no API key to configure.

Clone this source repository or extract its ZIP. Open a terminal in the source folder and run:

```sh
node araclar/kurulum.mjs ../my-memory
node araclar/aklimda.mjs --hafiza ../my-memory dogrula
```

The setup creates a new folder outside existing Git working trees and initializes an independent local Git repository. Running it again against an existing path leaves your files intact. Run commands from the Aklımda source folder and select the target with `--hafiza` each time. A single Aklımda checkout can manage multiple memory folders. Update the engine in the source checkout. If an existing memory has `BEYIN.md` and a `kayitlar/` directory, use `--hafiza <existing-folder> context` to read its context without running setup again.

To try a fictional project, run `node araclar/kurulum.mjs ../aklimda-demo --demo` from the source checkout. From the source folder, run `node araclar/aklimda.mjs --hafiza ../aklimda-demo context --proje reading-room` to see the reading group's last decision, session, and open task.

## 2. Record your first project and session

Edit the files below inside `../my-memory`.

1. Copy `sablonlar/project.en.md` to `projeler/my-project.md`. Fill in the date, purpose, and current status.
2. Copy `sablonlar/session.en.md` to `kayitlar/oturumlar/YYYY-MM-DD-HHMM-my-project-agent.md`. Replace the date and time placeholders. Set `projeler: [my-project]`, describe the outcome, and add the next step if work remains. Paths in `kaynaklar` are relative to the memory folder.
3. If you haven't configured your Git identity, run `git -C ../my-memory config user.name "Your Name"` and `git -C ../my-memory config user.email "you@example.com"` from the Aklımda source folder. Preview and commit the record:

```sh
node araclar/aklimda.mjs --hafiza ../my-memory kaydet --kuru
node araclar/aklimda.mjs --hafiza ../my-memory kaydet
node araclar/aklimda.mjs --hafiza ../my-memory context --proje my-project
```

## 3. Connect your agent

Run `node araclar/aklimda.mjs --hafiza ../my-memory kur --en` from the Aklımda source folder. Use `kur` for Turkish instructions. Paste the output into your own user settings or private agent instructions. The command prints text and leaves configuration files alone. In your first session, ask the agent to run the generated `context` command.

`context` infers the current project from the Git working directory. If the folder or GitHub repository name differs from your project card's filename, select the project with `context --proje my-project`. To save the association, call the Aklımda CLI from that Git repository with `--hafiza <memory-folder> bagla my-project`.

## Everyday commands

| Command | What it does |
| --- | --- |
| `context --proje <slug>` | Prints up to 2,000 characters of project context |
| `ara "query" --proje <slug>` | Searches memory with BM25 and Turkish stemming |
| `recap --gun 7` | Shows outcomes from the last seven days |
| `yakala "note text"` | Captures raw material to the Git-ignored `gelen/` inbox |
| `dogrula` | Checks record fields, links, and common secret patterns |
| `kontrol` | Reports old open work, stale project cards, and pending captures |
| `kaydet` | Regenerates `DURUM.md`, validates the workspace, and creates a local commit |

Prefix each command with `node araclar/aklimda.mjs --hafiza ../my-memory`. Command names and CLI output headings are in Turkish. The English templates under `sablonlar/` keep the metadata keys the CLI expects and let you write the content in English.

### Search engines

Ordinary `ara` and `bul` queries run with Node.js. On Windows, when the optional Blood build is available, `ara --yenile` rebuilds the index with Blood and passes it to subsequent Node searches. Node.js handles the rebuild when Blood is unavailable. [Blood build and usage guide](deneyler/blood-ara/README.md)

## Privacy and sync

`kaydet` never pulls or pushes. To sync across devices, use a private Git remote of your own and run the Git commands explicitly. Keep credentials and raw chat transcripts out of records. `gizli: true` masks details in some summaries. Access to files, Git history, and any local context shared with an agent depends on the tools you use.

## Inspiration and related projects

- **Andrej Karpathy’s LLM Wiki pattern** describes preserving sources and having an agent maintain linked Markdown topic pages. It informed the design discussion about separating sources from notes and accumulating reusable knowledge across sessions. [LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f/ac46de1ad27f92b28ac95459c782c07f6b8c964a)
- **AvenoxBeyin** uses local Markdown notes as portable session memory for agents. Its sourced session records, capture inbox, and session handoff were examined as design references. [AvenoxBeyin](https://github.com/avenoxai/avenoxbeyin)
- **Basic Memory** provides search and context over local project folders. It was used as a comparison for project scoping and tracing results back to files. [Basic Memory local tools](https://docs.basicmemory.com/local/mcp-tools-local)
- **soou** records note provenance and makes it explicit when a decision supersedes an older one. Aklımda’s corresponding fields are `kaynaklar` and `yerine_gecer`. [soou](https://github.com/LucasAlvarezS/soou#provenance-and-validity)
- **Global Agent Memory** is a comparison for project-scoped Markdown memory and owner review. In Aklımda, users can inspect the files directly and preview the commit with `kaydet --kuru`. [Global Agent Memory](https://github.com/ozankasikci/global-agent-memory#readme)

You can open the memory folder in a plain-text editor or in Obsidian. `dogrula` checks both Markdown links and `[[wikilink]]` links. [Obsidian link formats](https://obsidian.md/help/links)

`kaydet` adds Obsidian links at the end of notes for existing files listed in `kaynaklar` and in decision notes’ `yerine_gecer` field. The generated links update when those fields change. `kaydet --kuru` lists the notes that would change. The `context` summary omits these link lists.

See the [memory protocol](BEYIN.en.md) for record format and agent workflow. Run `npm test` in the source checkout. The software is [MIT licensed](LICENSE).
