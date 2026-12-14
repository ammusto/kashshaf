# kashshaf-mcp

Lets an AI assistant search the Kashshaf corpus that is on this computer. It
is a [Model Context Protocol](https://modelcontextprotocol.io) server: an MCP
client (a desktop assistant, a coding agent, an editor) starts it, asks it to
search, and closes it.

- It reads the corpus the desktop app downloaded, with the app's own engine.
- It only reads. It opens no port and uses no network.
- It has no window. It ends when the client closes it or goes away.
- Kashshaf does not have to be open. The corpus has to be downloaded.

## Connecting it

Give the client the program's path as the command. Most take a JSON entry:

```json
{ "mcpServers": { "kashshaf": { "command": "C:\\path\\to\\kashshaf-mcp.exe" } } }
```

Others use their own format (TOML, a settings screen) for the same command.
It is installed beside the app (in an AppImage: the AppImage itself with
`--mcp`). The app's Help > MCP tab gives both with your computer's path.

## Where it looks for the corpus

`--data-dir <folder>` or `KASHSHAF_DATA_DIR` if given. Otherwise where the
app keeps it: `data` beside the executable, then the per-user folder
(`%APPDATA%\Kashshaf` on Windows). The corpus is opened at the first search,
which takes about a second; a corpus older than 5.0.0 is refused.

## Tools

| tool | what it does |
|---|---|
| `corpus_info` | version, size, genres |
| `find_books` | books by title or author (Arabic or romanized), death year, genre |
| `search` | pages with all of some terms, and any of others |
| `search_near` | two or three terms within a number of words |
| `search_name` | a person, under the forms their name takes |
| `count_hits` | how a search is spread: pages by book, author, century or genre |
| `read_page` | a page in full with a footnote to it, by the corpus's ids or the printed volume and page |
| `page_words` | each word of a page with its lemma, root and part of speech |
| `book_contents` | a book's details, its full citation, and its headings |

A term is a word or exact phrase with a mode (`surface`, `lemma`, `root`). A
search gives at most 25 results a call; `offset` pages on. Searches take
`book_ids`, `died_from`, `died_to`, `genre`; `count_hits` tallies 20,000 pages.

## Building and testing

```
cargo build --release -p kashshaf-mcp-server   # gives target/release/kashshaf-mcp-server
KASHSHAF_SAMPLE_DIR="<a sample corpus>" CARGO_TARGET_DIR=target-test cargo test --release -p kashshaf-mcp-server
```

Only the protocol goes to stdout; the engine logs to stderr. `tauri build`
stages the program for the installers, which place it beside the app as
`kashshaf-mcp` (`npm run bundle:mcp` does that step alone).
