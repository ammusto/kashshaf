# Changelog

## [0.9.12] — 2026-12-27

**Display settings.** A new Display tab in Settings sets the text size of the interface, reader, results, table of contents and text browser separately, the Arabic font of the reader and contents (Scheherazade New, Amiri, Noto Naskh Arabic, Noto Sans Arabic), and the reader's line height.

**Editors' marks.** Footnote markers and rule lines that printed editions left in the text are drawn small in the reader and in results, and can be hidden or shown as in the source.

**Name search.** A laqab field and an optional death year, which leaves out texts written more than 100 years earlier. Each result shows how many elements of the name it has, and results that contradict the name (a different grandfather, a different kunya, a name that is part of someone else's nasab) are marked and can be hidden. The looser forms are together under Advanced options.

**Results.** Long volume and page labels such as المقدمة 15 are shortened (م15), with the full label on hover. A match inside a page and one running on to the next page are one row.

**Select Texts and Browse Texts.** Confirm, Cancel, Select Showing and Clear Selected are at the foot of the dialog, Enter confirms, the search field has a clear button, and the tag filters read any / only. The Authors tab has a Region column.

**Search panel.** Select Texts shows how many texts are searched, and Clear Form appears once a form has been changed.

**Export.** TSV replaces CSV; Excel is unchanged.

**Reader.** Copying a selection takes whole words, as highlighted.

**Help.** Running a search closes Help and reopening it returns to the same place; its tabs scroll when the panel is narrow.

**macOS.** The disk image has an Applications shortcut to drag the app onto.

## [0.9.11] — 2026-12-26

**Tags.** Genres replaced with tags for better filtering

**Requires corpus 6.6.0.** An older corpus is replaced on first start.

## [0.9.10] — 2026-12-17

**Variants (experimental).** A third search: highlight a passage, pick the words that matter, and find other passages that contain them. Turn on **Show experimental features** in Settings to use it.

**Esc** closes whichever dialog is open.

## [0.9.9] — 2026-12-16

**Two texts side by side.** A second text opens beside the main reader, from a result or from Browse Texts, with Back, linked scrolling and Open as main.

**Reader.** Pages are up to 1200px wide, and headings are green and slightly larger.

## [0.9.8] — 2026-12-14

**Announcements.** They appear in the app's language, and their links open in the browser.

## [0.9.7] — 2026-12-14

**Fixed.** An issue with Delete Local Data and partial downloads.

## [0.9.6] — 2026-12-14

**Signing.** The Windows installer is now code-signed through Azure Artifact Signing

## [0.9.5] — 2026-12-14

Reads corpus 6.0.0 as well as 5.0.0.

**Languages.** The interface is in English, Arabic, French, German, Spanish and Italian; Arabic is laid out right to left.

**Look.** Warmer colours, Geist for Latin text, outlined buttons, and results that run to the window's edges.

**Tabs.** Each tab keeps its own reader and results, so switching fetches nothing and loses no scroll position

**Citations.** Footnote and bibliography forms, in Chicago 18 and MLA 9. The Arabic citation is fully in Arabic.

**Page numbers.** Corpus 6.0.0 numbers 280 texts that had no page numbers.

**Fixed.** Very long texts (Biḥār al-anwār, Tārīkh Dimashq) could not be read past ~30k pages.

**Fixed.** Dragging the reader's scrollbar made it jump, now it loads the page when you let go.

**Browse Texts.** Keeps its filters, sort and place while the app is open.

**MCP.** Full citations, reading by printed volume and page, limits by period and genre, and three new tools: name search, counts by book, author or century, and word analysis.

## [0.9.0] — 2026-11-29

Requires corpus 5.0.0: the app asks for the download if the corpus on disk is older.

**Authors.** Author metadata is cleaned and standardized

**Dates.** Authors who died before the Hijra are dated BH and sort firs. Other dates are estimated for unknown deaths.

**Metadata.** Metadata is now read from tsv files.

**Roots and lemmas.** CAMeL analyzer scores roots based on grammatical features. Where there is a tie CAMeL chooses based on frequency, sometimes incorrectly. Now users can search both CAMeL's first choice as well as secondary roots

**MCP.** Kashshāf MCP is installed with the application, allowing  AI assistant that supports the Model Context Protocol search the corpus on your computer. Help → MCP says how to connect it.

**Citations.** Bibliography entries use the author's full name. Notes on a record are in plain sentences. The citation in Arabic is shown where the source has one.

**Page numbers.** Texts whose page numbers are not those of a printed edition say so, and why; their citations leave the volume and page out.

**Words.** Punctuation, digits and Latin letters end a word, so highlights fall on the words that matched.

## [0.8.8] — 2026-11-9

**Metadata.** Author, century and genre are read from the metadata database only; the search index no longer carries them

## [0.8.7] — 2026-10-31

**Fixed.** A wildcard in a Boolean search was not working properly.

**Selected result.** UI update to better show what search result you are looking at. Opening a result scrolls the reader to the highlighted match.

**Contents.** Larger text titles and moveable column.

**Result details.** Result title tooltip cleaned.

**Catalogue API update.** Updated API to fetch new books.json when metadata updated

## [0.8.6] — 2026-10-23

**Fixed.** The reader was not properly rendering line breaks

## [0.8.5] — 2026-10-22

**Fixed.** "Ignore clitics" on a Boolean AND term turned it into OR terms

## [0.8.4] — 2026-10-7

**Lighter start.** The web app and desktop online mode load a catalogue of eight fields per text instead of every text's full record (40 MB before; 1.2 MB, 230 KB compressed).

## [0.8.3] — 2026-09-27

**Reader Mode.** You can now select a text and enter "Reader" mode along with the ability to search the currently open text.

## [0.8.2] — 2026-09-26

**Bug? and About.** Report a problem from the top bar, by GitHub issue or e-mail, with the app's details ready to copy. About shows the version and corpus.

**Settings.** Whether a search folds the sidebar, and whether a book opens with its table of contents, are now preferences (both on by default).

**Open Text.** Browse Texts → a text → Open Text reads it from its first page, with the contents pane open and the results pane folded down; your selection and results stay.

**Search in Text.** Beside Cite in the reader. With no texts selected, this text becomes the selection; with a selection, choose to add this text or search it alone.

## [0.8.1] — 2026-09-21

**Faster under load.** Searches no longer queue behind one another, faster.

## [0.8.0] — 2026-09-21

**Proximity.** Chain up to three terms, each with its own distance. Require order. Add up to two terms the page must also contain, highlighted in a second colour.

**Name search.** Faster, and names split across a page turn are now found.

**Faster searches.** Phrases run up to 8× faster with exact counts. Loading more results is instant. Result rows carry a snippet, not the whole page. Online, one long search no longer delays everyone else's page loads, and a very common phrase answers at once, its count settling a moment later.

**Lemma searches match the exact word.** A phrase with a name or clitic form in it (احمد, وسلم) is found instead of nothing.

**Text selection.** Moved to the top bar. Cancel restores what you had.

**Fixed.** A proximity search with a page term could hold the server for minutes. A result tooltip could stay open.

## [0.7.1] — 2026-09-20

**Fixed.** Clicking a name-search result in the web app failed for names with many forms. Name patterns are now expanded on the server.

## [0.7.0] — 2026-09-20

**Search across page breaks.** A phrase or proximity match split by a page turn is now found and highlighted across both pages. Needs corpus 4.3.0.

## [0.6.0] — 2026-09-19

**Reading.** Pages scroll continuously and look like pages. Search highlights follow you as you scroll.

**Table of contents.** New pane on the right; follows your position, jumps on click. Ctrl+T.

**Search.** Sidebar folds away when you search; Ctrl+B brings it back with your query intact.

**Fixed.** Export returns the full 2,000 rows; the corpus update prompt no longer says "must" for optional updates.

**Web.** Scrolling a book no longer trips the server's rate limit: a page is one request (text, tokens and highlights together), only the pages in view and the next one are fetched, and if the server does ask the app to wait it waits quietly and carries on. The server gives the reader its own, larger allowance; searches keep the strict one.

## [0.5.2] - 2026-09-13

- The corpus update prompt now tells an optional update apart from a first
  install. With a working corpus you can see what changed and update later.
- Exporting results stopped at 250 rows. It now pages through to the 2,000-row
  limit.

## [0.5.1] - 2026-09-12

Server and release fixes. No changes to the app.

## [0.5.0] - 2026-09-12

**Faster search.** Most searches are 2 to 10 times faster, and the corpus
download is about a third smaller.

**Accurate result counts.** Proximity and wildcard searches used to report
counts that were too low, sometimes by a lot. Counts are now exact, or marked
as a lower bound (`20,000+`) when a search matches too much to count quickly.
Working from local data, you can turn on exact counts for every search.

**Better wildcards.** Wildcards work anywhere in a word and you can use more
than one: `أب*`, `*رف`, `أح*مد`, `*قول*`, `مع*رف*`. Wide patterns like `ال*` no
longer fail. Wildcards are still surface-mode only and need at least two
letters.

**Scrolling results is instant.** The next page no longer re-runs the search.

**New:** a Settings window, an exact-counts option, and a panel showing where
your corpus lives.

### Fixed

- The corpus download failed on Windows when Kashshaf was installed to Program
  Files. The corpus and settings now go to `%APPDATA%\Kashshaf`.
- The download screen now shows where files will go and whether you have room.
- Wildcard searches were not running as wildcards; the `*` was being stripped.
- In 45 texts where page numbers restart each volume, the word popup could show
  words from the wrong volume.
- Root-mode highlighting was misplaced on about 9% of pages.
- Searching the same word twice (`الله الله`) was treated as one word.

### Requires

Corpus 4.0.0.

## [0.4.1] - 2026-05-08

- Lemma variants in display and search.

## [0.4.0] - 2026-05-07

- Citations in Chicago and MLA style, cleaner book metadata, sortable columns
  in the text browser.

## [0.3.1] - 2026-05-06

- Fixed a build error from a package version mismatch.

## [0.3.0] - 2026-05-06 (required update)

- Volume and page navigation, book metadata shipped with the corpus, results in
  reading order.

## [0.2.3] - 2026-01-12

- Page numbering per book, updated data.

## [0.2.2] - 2026-01-11

- Collections.

## [0.2.1] - 2026-01-11

- Fixed the desktop build announcement.

## [0.2.0] - 2026-01-10

- Full corpus release. Concordance removed. Matched words in a result capped at
  five.

## [0.1.5] - 2026-01-06

- Web build.

## [0.1.0] to [0.1.4] - 2026-01-05

- First release, updater, startup screens, fixes.
