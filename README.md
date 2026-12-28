# Kashshāf

Desktop application for searching Arabic texts (pre-1930) with token-level morphological data. Currently in testing. Features and documentation at [kashshaf.com](https://www.kashshaf.com/).

## Features

- **Lemma search**: all inflected forms of a word
- **Root search**: every derivation of a triconsonantal root
- **Surface search**: exact forms, with optional clitic expansion
- **Proximity search**: terms within N words of each other
- **Name search**: pattern generation for kunya, nasab, and nisba
- **Variants (experimental)**: other passages that share the words of a highlighted one
- **Wildcards**: prefix, suffix, and infix patterns (`أب*`, `*رف`, `أح*مد`)
- **Boolean queries**: AND/OR combinations
- **Token overlay**: click any word for lemma, root, POS, and features
- **Table of contents**: chapter structure for every text that has one
- **Two texts side by side**, with linked scrolling
- **Filtering**: period, chosen texts or saved collections, and tags for subject, form, affiliation and region
- **MCP server**: lets an AI assistant search the local corpus (see `mcp/`)
- **Export**: results and metadata to TSV or Excel

Morphological analysis uses CAMeL Tools with the MSA database. Archaic vocabulary and rare classical forms may receive inaccurate lemmas or tags.

## Architecture

| Layer | Technology |
|---|---|
| UI | React 18, Tailwind CSS |
| Desktop | Tauri 2 (Rust) |
| Search | Tantivy (local) or REST API (remote), sharing one engine crate |
| Storage | SQLite (tokens, metadata, contents), Tantivy index |

**Offline**: full corpus on disk (10.7 GB). **Online**: queries go to the API; no download.

## Platforms

Windows, macOS (Intel and Apple Silicon), Linux (AppImage, deb).

## Reporting a problem

Open **Help** and press **Bug?** beside its title. Open a GitHub issue with the details prefilled, or e-mail antonio@kashshaf.com with the subject `[Bug] Kashshāf Issue`; copy the details block from the dialog into either. **About** shows the version and corpus. 

## Development

Node 20+, stable Rust, and Tauri's platform prerequisites.

```bash
npm install
npm run tauri dev
npm run tauri build
```

The workspace also contains `api/` (the server), `mcp/` (the MCP server), `engine/` (shared search) and `common/` (data directory, manifests, download).

## Corpus

Version 6.6.0, the oldest the app accepts.

| | |
|---|---|
| Texts | 8,197 |
| Pages | 6,547,586 |
| Tokens | 1,173,230,938 |
| Distinct surface/lemma/root triples | 2,812,329 |
| Tags | 119, in four dimensions |
| Download | 10.7 GB |

Sources: al-Maktaba al-Shāmila (4,642 texts), OpenITI/KITAB (1,769), Maktabat Ahl al-Bayt (1,717), Nuṣūṣ (69). All texts are from authors who died before 1348/1930.

### Pipeline

```
sources → canonical JSON → clean → CAMeL BERT morphology → corpus.db + Tantivy index
```

1. **Convert**: Shamela JSON, OpenITI mARkdown, and Nuṣūṣ TEI to one page-level JSON format. Long unpaginated pages are split; endnotes and footnotes removed.
2. **Clean**: markup, control tokens, and stray Latin removed; entities decoded; chapter headings preserved as `<title>` tags.
3. **Analyse**: CAMeL Tools with BERT disambiguation assigns surface, lemma, root, POS, features, and clitics to every token.
4. **Build**: token definitions deduplicated into a triple table; page token streams stored as compressed id blobs; a single-segment Tantivy index in reading order; table of contents and frequency tables as sidecars.

Pipeline code and metadata will be available at launch.

### Files

| File | Size | Contents |
|---|---|---|
| `corpus.db` | 2.8 GB | token streams, definitions, triples |
| `tantivy_index/` | 6.4 GB | full-text index and page bodies |
| `boundary_index/` | 1.0 GB | page boundaries, for searches that cross pages |
| `toc.db` | 335 MB | chapter structure |
| `triples.bin` | 146 MB | surface/lemma/root maps |
| `metadata.db` | 57 MB | texts, authors, tags, genres |

## License

MIT

## Acknowledgments

[Shamela](https://shamela.ws/), [OpenITI](https://openiti.org/), Maktabat Ahl al-Bayt, and [Nuṣūṣ](https://www.nusus.net/) for the texts. [CAMeL Lab](https://camel-lab.com/) for the Arabic NLP tools.
