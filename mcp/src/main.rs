//! kashshaf-mcp: the local Kashshaf corpus as a Model Context Protocol server.
//!
//! An MCP client (an AI assistant's desktop application, a coding agent, an
//! editor) starts this program and speaks JSON-RPC to it
//! over stdin and stdout, one message a line. It opens the corpus the desktop
//! app downloaded, read only, with the app's own engine, and answers searches.
//! It opens no socket and makes no request; it ends when its stdin closes.
//!
//! stdout carries the protocol and nothing else: the engine logs to stderr.

mod catalog;
mod cite;
mod names;
mod tools;

use serde_json::{json, Value};
use std::io::{BufRead, IsTerminal, Write};
use std::path::{Path, PathBuf};

/// The protocol revisions this server speaks, newest first.
const PROTOCOLS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
const VERSION: &str = env!("CARGO_PKG_VERSION");

const INSTRUCTIONS: &str = "Kashshaf is a corpus of premodern Arabic texts on this computer, searched locally. \
Search in Arabic. Use `search` for words and phrases, `search_near` for terms close to each other, `search_name` for a \
person under the forms their name takes, and `count_hits` to see how a search is spread over books, authors or \
centuries. Any of them can be limited by the authors' death years, a genre, or books from `find_books`. Use `read_page` \
to read a hit in full before quoting it, by the ids a result gives or by the printed volume and page; `page_words` \
gives the lemma and root of each word of a page. Results are ordered by the authors' death years (Hijri). Cite a \
passage with the `cite` line `read_page` gives, a full footnote; `book_contents` gives the bibliography entry and \
anything uncertain about the record. Where a result says the page numbers are not a printed edition's, say so.";

fn has_corpus(dir: &Path) -> bool {
    dir.join("corpus.db").exists() && dir.join("tantivy_index").is_dir()
}

/// Where the corpus is: `--data-dir` or `KASHSHAF_DATA_DIR` if given, else
/// where the desktop app keeps it — `data` beside the executable (a portable
/// install), then the per-user folder (`%APPDATA%\Kashshaf` on Windows). The
/// second value is every place looked in, for the message when none has one.
fn find_corpus(given: Option<PathBuf>) -> (Option<PathBuf>, Vec<PathBuf>) {
    let mut places: Vec<PathBuf> = Vec::new();
    if let Some(dir) = given.or_else(|| std::env::var_os("KASHSHAF_DATA_DIR").map(PathBuf::from)) {
        places.push(dir);
    } else {
        if let Some(exe) = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)) {
            places.push(exe.join("data"));
        }
        if let Some(user) = dirs::data_dir() {
            places.push(user.join("Kashshaf"));
        }
    }
    (places.iter().find(|p| has_corpus(p)).cloned(), places)
}

struct Server {
    given: Option<PathBuf>,
    corpus: Option<tools::Corpus>,
}

impl Server {
    /// The corpus, opened at the first call that needs it: starting and
    /// listing the tools take no time and need no corpus.
    fn corpus(&mut self) -> Result<&tools::Corpus, String> {
        if self.corpus.is_none() {
            let (found, places) = find_corpus(self.given.clone());
            let Some(dir) = found else {
                let looked: Vec<String> = places.iter().map(|p| p.display().to_string()).collect();
                return Err(format!(
                    "No Kashshaf corpus was found on this computer (looked in: {}). Open the Kashshaf app and let it download the corpus, then try again.",
                    looked.join("; ")
                ));
            };
            let opened = tools::Corpus::open(&dir).map_err(|e| {
                format!("The Kashshaf corpus in {} could not be opened: {e:#}. Open the Kashshaf app; if it offers a corpus update, take it.", dir.display())
            })?;
            self.corpus = Some(opened);
        }
        Ok(self.corpus.as_ref().expect("just opened"))
    }

    /// The reply to one message, or `None` for a notification.
    fn handle(&mut self, message: &Value) -> Option<Value> {
        let id = message.get("id").cloned();
        let method = message.get("method").and_then(|m| m.as_str());
        let reply = |result: Value| id.clone().map(|id| json!({"jsonrpc": "2.0", "id": id, "result": result}));
        let fail = |code: i64, text: String| id.clone().map(|id| json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": text}}));
        let Some(method) = method else {
            // A response to something we never asked: nothing to say.
            return if message.get("result").is_some() || message.get("error").is_some() {
                None
            } else {
                Some(json!({"jsonrpc": "2.0", "id": id.unwrap_or(Value::Null), "error": {"code": -32600, "message": "not a request"}}))
            };
        };
        match method {
            "initialize" => {
                let asked = message.pointer("/params/protocolVersion").and_then(|v| v.as_str()).unwrap_or(PROTOCOLS[0]);
                let speak = if PROTOCOLS.contains(&asked) { asked } else { PROTOCOLS[0] };
                reply(json!({
                    "protocolVersion": speak,
                    "capabilities": {"tools": {"listChanged": false}},
                    "serverInfo": {"name": "kashshaf", "title": "Kashshaf", "version": VERSION},
                    "instructions": INSTRUCTIONS
                }))
            }
            "ping" => reply(json!({})),
            "tools/list" => reply(json!({"tools": tools::definitions()})),
            "tools/call" => {
                let name = message.pointer("/params/name").and_then(|n| n.as_str()).unwrap_or("").to_string();
                let args = message.pointer("/params/arguments").cloned().unwrap_or_else(|| json!({}));
                let outcome = match self.corpus() {
                    Ok(corpus) => tools::call(corpus, &name, &args).map_err(|e| format!("{e:#}")),
                    Err(e) => Err(e),
                };
                // A tool's failure is a result the model reads, not a protocol error.
                let (text, failed) = match outcome {
                    Ok(text) => (text, false),
                    Err(text) => (text, true),
                };
                reply(json!({"content": [{"type": "text", "text": text}], "isError": failed}))
            }
            // Asked of every server by some clients; this one has none.
            "resources/list" => reply(json!({"resources": []})),
            "resources/templates/list" => reply(json!({"resourceTemplates": []})),
            "prompts/list" => reply(json!({"prompts": []})),
            m if m.starts_with("notifications/") => None,
            other => fail(-32601, format!("method not found: {other}")),
        }
    }
}

fn serve(given: Option<PathBuf>) {
    let mut server = Server { given, corpus: None };
    let stdin = std::io::stdin();
    let mut out = std::io::stdout().lock();
    for line in stdin.lock().lines() {
        // stdin closed or unreadable: the client is gone, and so are we.
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(message) => server.handle(&message),
            Err(e) => Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": format!("not JSON: {e}")}})),
        };
        if let Some(reply) = reply {
            if writeln!(out, "{reply}").and_then(|_| out.flush()).is_err() {
                break;
            }
        }
    }
}

fn about() -> String {
    let exe = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_else(|_| "kashshaf-mcp".to_string());
    let (found, places) = find_corpus(None);
    let corpus = match found {
        Some(dir) => format!("Corpus found in {}", dir.display()),
        None => format!(
            "No corpus found (looked in: {}).\nOpen Kashshaf and let it download the corpus first.",
            places.iter().map(|p| p.display().to_string()).collect::<Vec<_>>().join("; ")
        ),
    };
    let config = serde_json::to_string_pretty(&json!({"mcpServers": {"kashshaf": {"command": exe}}})).unwrap_or_default();
    format!(
        "kashshaf-mcp {VERSION}\n\n\
         This program lets an AI assistant search the Kashshaf corpus on this\n\
         computer. It is a Model Context Protocol (MCP) server. It is not opened\n\
         by hand: the assistant's application (the MCP client) starts it when a\n\
         conversation needs the corpus and closes it afterwards. It only reads\n\
         the corpus, and it uses no network.\n\n\
         {corpus}\n\n\
         To connect a client, give it this command in its MCP settings:\n\n  \"{exe}\"\n\n\
         Most clients take it as an entry in a JSON config file:\n\n{config}\n\n\
         Options: --data-dir <folder>   read the corpus in this folder\n\
         \x20        --version             print the version\n"
    )
}

fn main() {
    let mut args = std::env::args().skip(1);
    let mut given: Option<PathBuf> = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--data-dir" => given = args.next().map(PathBuf::from),
            "--version" | "-V" => {
                println!("kashshaf-mcp {VERSION}");
                return;
            }
            "--help" | "-h" => {
                print!("{}", about());
                return;
            }
            other => {
                eprintln!("kashshaf-mcp: unknown option {other} (see --help)");
                std::process::exit(2);
            }
        }
    }
    // Run by hand (a double click, or typed in a terminal): say what this is
    // and how to connect it, instead of waiting silently for a protocol.
    if std::io::stdin().is_terminal() {
        print!("{}", about());
        println!("\nPress Enter to close.");
        let _ = std::io::stdin().lock().lines().next();
        return;
    }
    serve(given);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server() -> Server {
        // A folder with no corpus, so nothing on this machine is opened.
        Server { given: Some(std::env::temp_dir().join("kashshaf-mcp-no-corpus-here")), corpus: None }
    }

    #[test]
    fn it_introduces_itself_in_the_version_the_client_speaks() {
        let mut s = server();
        let r = s.handle(&json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05"}})).unwrap();
        assert_eq!(r["result"]["protocolVersion"], "2024-11-05");
        assert_eq!(r["result"]["serverInfo"]["name"], "kashshaf");
        assert!(r["result"]["capabilities"]["tools"].is_object());
        // A revision it does not know: its own newest.
        let r = s.handle(&json!({"jsonrpc": "2.0", "id": 2, "method": "initialize", "params": {"protocolVersion": "2099-01-01"}})).unwrap();
        assert_eq!(r["result"]["protocolVersion"], PROTOCOLS[0]);
    }

    #[test]
    fn it_lists_its_tools_without_a_corpus_and_stays_quiet_on_notifications() {
        let mut s = server();
        let r = s.handle(&json!({"jsonrpc": "2.0", "id": "a", "method": "tools/list"})).unwrap();
        assert_eq!(r["id"], "a");
        assert_eq!(r["result"]["tools"].as_array().unwrap().len(), 9);
        assert!(s.handle(&json!({"jsonrpc": "2.0", "method": "notifications/initialized"})).is_none());
        assert_eq!(s.handle(&json!({"jsonrpc": "2.0", "id": 3, "method": "ping"})).unwrap()["result"], json!({}));
        assert_eq!(s.handle(&json!({"jsonrpc": "2.0", "id": 4, "method": "no/such"})).unwrap()["error"]["code"], -32601);
    }

    #[test]
    fn a_call_with_no_corpus_tells_the_model_to_open_the_app() {
        let mut s = server();
        let r = s.handle(&json!({"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "search", "arguments": {"terms": ["الله"]}}})).unwrap();
        assert_eq!(r["result"]["isError"], true);
        assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("Open the Kashshaf app"));
    }
}
