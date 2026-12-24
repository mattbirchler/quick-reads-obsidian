# Quick Reads sync for Obsidian

Sync your Quick Reads highlights into Obsidian notes.

## Features

- Imports highlights from your Quick Reads account, one note per article.
- Brings the notes you wrote on your highlights, each under its quote.
- Appends new highlights to the article's existing note.
- Only fetches what changed since the last sync.
- Can add each day's highlights to your daily note.
- Supports automatic sync on startup and at a configurable interval.
- Includes customizable templates for notes and for highlights.

## Requirements

- Obsidian `1.6.6` or newer
- A Quick Reads API key from `https://quickreads.app/app/settings/developer`

## Setup

1. Install and enable **Quick Reads sync** in Obsidian.
2. Open plugin settings.
3. Paste your API key.
4. Choose a destination folder for imported highlights.
5. (Optional) Enable startup sync or set an auto-sync interval.

## Command and actions

- Command palette: `Sync highlights from Quick Reads`
- Ribbon icon: `Sync Quick Reads highlights`
- Settings button: `Sync`

## Templates

The note template sets the layout of each article note. It supports:

- `{{articleId}}`
- `{{articleTitle}}`
- `{{author}}`
- `{{siteName}}`
- `{{url}}`
- `{{highlights}}`

Values placed in the properties block at the top of the template (between the `---` lines) are written as quoted text, so a title with a colon or quotes in it stays valid. Keep `quickReadsArticleId: {{articleId}}` in your template: it is how the plugin finds an article's note again, even if you rename or move it.

The highlight template sets how each highlight is written inside `{{highlights}}`. It supports:

- `{{text}}`: the highlighted passage, as a quote. Required.
- `{{note}}`: your note on the highlight. A line with `{{note}}` on it is left out when a highlight has no note.

The default is the quote, then `**Note:** {{note}}` under it.

## Daily note

Turn on **Add highlights to daily note** to list your highlights in your daily note, under a heading you choose (the default is "Quick Reads highlights"). Each one links to its article note.

- A highlight goes to the daily note for the day you made it, not the day it synced.
- The plugin uses the folder, date format and template from your Daily notes settings, or from Periodic Notes if you use that for daily notes.
- A daily note is only created when **Create daily note if missing** is on. When it is off, highlights wait (for up to 30 days) and are added on the next sync after the note exists.
- A highlight that is already in the daily note is not added again.
- The first sync, and a sync after **Reset**, only add today's highlights to the daily note.

## Behavior details

- The plugin remembers how far the last sync got and only asks Quick Reads for highlights that are new or have a changed note since then.
- A highlight whose text is already in the article's note is not added again.
- If you add, edit or remove a note in Quick Reads, the note in your vault is updated, as long as that highlight is still exactly as the plugin wrote it. If you edited the quote or the note in Obsidian, or wrote your own text under the quote, the plugin leaves it alone.
- A highlight you delete in Quick Reads stays in your vault. Delete it from the note yourself if you want it gone.
- **Reset** makes the next sync fetch everything again. Highlights already in your notes are not duplicated.

## Troubleshooting

- If sync fails, verify your API key in plugin settings.
- Confirm your vault has permission to create notes in the selected folder.
- Check Obsidian developer console logs for API or network errors.

## Development

- Install dependencies: `npm install`
- Build: `npm run build`
- Dev build/watch: `npm run dev`

## License

This project is licensed under the MIT License. See `LICENSE`.
