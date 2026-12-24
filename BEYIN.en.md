# Memory protocol

[Türkçe](BEYIN.md)

1. At session start, run the shared Aklımda CLI with `--hafiza <directory> context` from the active project directory. Add `--proje <slug>` to select a project explicitly.
2. Read enough records to answer the current question. Use `ara "query" --proje <slug>` to narrow the search.
3. After substantive work, use the [session template](sablonlar/session.en.md). Fill in the date, tool, project, outcome, and sources. For unfinished work, set `durum: devam` and write one actionable sentence in `sonraki_adim`. Use `durum: tamam` for completed work. Close a previous open task by adding its session filename to `kapatir`.
4. Use the [decision template](sablonlar/decision.en.md) for new decisions. List superseded decision filenames under `yerine_gecer`. Update the [project card](sablonlar/project.en.md) when its status changes and keep its `tarih` current.
5. Run `kaydet --kuru` to preview the plan, then `kaydet` to commit locally. The CLI generates `DURUM.md`.

Markdown front matter uses simple YAML keys and lists. Paths under `kaynaklar` are relative to the memory root. Cite files in other repositories by repository name and path in the note body.

Keep passwords, keys, and raw transcripts out of permanent records. `gelen/` is the local inbox for raw captures. `.calisma/` holds locks, the search index, and edit backups. Git ignores both directories.
