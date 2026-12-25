//! Things to look at, go through or remember.

use std::{
    collections::HashMap,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::Url;
use uuid::Uuid;

use crate::{
    entries::{Entries, Entry},
    error::{AppError, Result},
    scheduler::{NewTask, Task},
};

/// The longest title that LLM Scheduler takes.
const MAX_TITLE: usize = 255;
pub const MAX_MINUTES: u32 = 24 * 60;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: Uuid,
    #[serde(flatten)]
    pub input: ItemInput,
    /// Milliseconds since the Unix epoch, like the next one.
    #[serde(default)]
    pub added_at: u64,
    #[serde(default)]
    pub done_at: Option<u64>,
    /// Keeps a note at the top of the list.
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub task: Option<SentTask>,
    /// Left behind when a task was sent and no answer came.
    #[serde(default)]
    pub sending: Option<Sending>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemInput {
    #[serde(default)]
    pub kind: Kind,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub link: Option<String>,
    #[serde(default)]
    pub note: String,
    /// How long it takes, when someone has said so.
    #[serde(default)]
    pub minutes: Option<u32>,
    /// May point to a project that is gone, which then counts as none.
    #[serde(default)]
    pub project_id: Option<Uuid>,
}

/// A note is never done and has no task.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    #[default]
    ToDo,
    Note,
}

/// The task in LLM Scheduler that was made from an item.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SentTask {
    pub id: i64,
    /// Tells it from a later task, because the number of a deleted one is used again.
    pub created_at: String,
    /// Local time as LLM Scheduler writes it. `None` while the task waits for one.
    pub starts_at: Option<String>,
    /// Whether it was done there the last time UOP looked. What differs from this was
    /// changed since then: the task by someone there, the entry by someone here.
    #[serde(default)]
    pub done: bool,
}

impl From<&Task> for SentTask {
    fn from(task: &Task) -> Self {
        Self {
            id: task.id,
            created_at: task.created_at.clone(),
            starts_at: task.start_time.clone(),
            done: task.is_done(),
        }
    }
}

impl SentTask {
    pub fn is(&self, task: &Task) -> bool {
        self.id == task.id && self.created_at == task.created_at
    }
}

/// What was sent, to find the task again if LLM Scheduler took it and its answer got lost.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sending {
    title: String,
    description: Option<String>,
    /// Tasks that looked the same before, so they are not from this entry.
    others: Vec<SentTask>,
    #[serde(default)]
    sent_at: u64,
}

/// How long after sending LLM Scheduler can still have added the task. One that looks
/// the same and is newer was made by the user.
const ARRIVES_WITHIN: u64 = 60_000;

impl Sending {
    pub fn new(new: &NewTask, tasks: &[Task]) -> Self {
        let mut sending = Self {
            title: new.title.clone(),
            description: new.description.clone(),
            others: vec![],
            sent_at: now(),
        };
        let same = tasks.iter().filter(|t| sending.looks_like(t));
        sending.others = same.map(SentTask::from).collect();
        sending
    }

    /// The task that came from this, if it arrived.
    pub fn find<'a>(&self, tasks: &'a [Task]) -> Option<&'a Task> {
        tasks.iter().find(|t| {
            !t.is_done()
                && self.looks_like(t)
                && !self.others.iter().any(|o| o.is(t))
                && self.fits(t)
        })
    }

    fn fits(&self, task: &Task) -> bool {
        // Its times are UTC and have no parts of a second.
        let earliest = self.sent_at.saturating_sub(1000);
        task.created_ms()
            .is_some_and(|t| (earliest..=self.sent_at + ARRIVES_WITHIN).contains(&t))
    }

    fn looks_like(&self, task: &Task) -> bool {
        let text = |d: &Option<String>| d.clone().unwrap_or_default();
        task.title == self.title && text(&task.description) == text(&self.description)
    }
}

impl Item {
    /// The task that still has to be finished or opened again, because the entry was.
    pub fn to_tell(&self) -> Option<(i64, bool)> {
        let done = self.done_at.is_some();
        let task = self.task.as_ref().filter(|t| t.done != done)?;
        Some((task.id, done))
    }
}

impl Entry for Item {
    const NOUN: &'static str = "entry";
    fn id(&self) -> Uuid {
        self.id
    }
}

pub struct Library(Entries<Item>);

impl std::ops::Deref for Library {
    type Target = Entries<Item>;
    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Library {
    pub fn new(data_dir: &Path) -> Self {
        Self(Entries::new(data_dir.join("library.json")))
    }

    /// Adds an entry when `id` is `None`, otherwise changes that entry.
    pub fn save(&self, id: Option<Uuid>, input: ItemInput) -> Result<Item> {
        let input = clean(input)?;
        self.put(id, |id, before, _| {
            Ok(match before {
                Some(item) if input.kind == Kind::ToDo => Item {
                    input,
                    ..item.clone()
                },
                Some(item) => Item {
                    input,
                    done_at: None,
                    task: None,
                    sending: None,
                    ..item.clone()
                },
                None => Item {
                    id,
                    input,
                    added_at: now(),
                    done_at: None,
                    pinned: false,
                    task: None,
                    sending: None,
                },
            })
        })
    }

    /// Its task follows with [`Item::to_tell`], unless the entry has to `leave_task`,
    /// because that one is history and doing it again needs a new one.
    pub fn set_done(&self, id: Uuid, done: bool, leave_task: bool) -> Result<Item> {
        self.change(id, |item| {
            item.done_at = done.then(now);
            if leave_task {
                item.task = None;
            }
        })
    }

    /// Remembers what LLM Scheduler answered, unless the entry has left that task.
    pub fn told(&self, id: Uuid, task: &Task) -> Result<Item> {
        self.change(id, |item| {
            if item.task.as_ref().is_some_and(|t| t.is(task)) {
                item.task = Some(task.into());
            }
        })
    }

    pub fn set_pinned(&self, id: Uuid, pinned: bool) -> Result<Item> {
        self.change(id, |item| item.pinned = pinned)
    }

    pub fn set_task(&self, id: Uuid, task: &Task, minutes: u32) -> Result<Item> {
        self.change(id, |item| {
            item.task = Some(task.into());
            item.sending = None;
            item.input.minutes = Some(minutes);
        })
    }

    pub fn set_sending(&self, id: Uuid, sending: Sending) -> Result<Item> {
        self.change(id, |item| item.sending = Some(sending))
    }

    fn change(&self, id: Uuid, change: impl FnOnce(&mut Item)) -> Result<Item> {
        self.put(Some(id), |_, before, _| {
            let mut item = before.expect("put finds the entry first").clone();
            change(&mut item);
            Ok(item)
        })
    }

    /// Takes over what happened in LLM Scheduler. `tasks` are all it has.
    pub fn follow(&self, tasks: &[Task]) -> Result<Vec<Item>> {
        let mut items = self.list()?;
        if follow(&mut items, tasks) {
            self.file().update(|saved| {
                follow(saved, tasks);
                items.clone_from(saved);
                Ok(())
            })?;
        }
        Ok(items)
    }

    /// Adds the entries that are not here yet. Only the id tells them apart, because
    /// two entries may well have the same link or title. Tasks stay behind, because
    /// they belong to the LLM Scheduler of the other computer.
    pub fn import(&self, incoming: Vec<Item>, projects: &HashMap<Uuid, Uuid>) -> Result<usize> {
        let incoming: Vec<Item> = incoming
            .into_iter()
            .map(|mut item| {
                item.input = clean(item.input)?;
                let project = item.input.project_id;
                item.input.project_id = project.and_then(|id| projects.get(&id).copied());
                item.task = None;
                item.sending = None;
                if item.added_at == 0 {
                    item.added_at = now();
                }
                Ok(item)
            })
            .collect::<Result<_>>()?;
        Ok(self.merge(incoming, |_, _| false)?.len())
    }

    /// Those of the entries that an import would add.
    pub fn to_import(&self, incoming: Vec<Item>) -> Result<Vec<Item>> {
        self.missing(incoming, |_, _| false)
    }
}

/// Whether anything changed.
fn follow(items: &mut [Item], tasks: &[Task]) -> bool {
    let mut changed = false;
    for item in items.iter_mut() {
        let Some(sent) = &item.task else { continue };
        let task = tasks.iter().find(|t| sent.is(t)).map(SentTask::from);
        if task == item.task {
            continue;
        }
        if let Some(done) = task.as_ref().map(|t| t.done).filter(|d| *d != sent.done) {
            item.done_at = done.then(|| item.done_at.unwrap_or_else(now));
        }
        item.task = task;
        changed = true;
    }
    changed
}

/// Trims and checks an entry. Without a title it is called by its link, or else by
/// the first line of its note.
pub fn clean(mut input: ItemInput) -> Result<ItemInput> {
    // The link as it was typed, because a parsed one spells out letters such as “é” in codes.
    let typed = input.link.take().unwrap_or_default().trim().to_owned();
    if !typed.is_empty() {
        input.link = Some(parse_link(&typed)?.to_string());
    }
    input.note = input.note.trim().to_owned();
    let mut title = input.title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        title = short_link(&typed).to_owned();
    }
    if title.is_empty() {
        title = input.note.lines().next().unwrap_or_default().to_owned();
    }
    if title.is_empty() {
        return Err(AppError::invalid("Enter a title, a link or a note."));
    }
    input.title = title.chars().take(MAX_TITLE).collect();
    if let Some(minutes) = input.minutes {
        check_minutes(minutes)?;
    }
    Ok(input)
}

pub fn check_minutes(minutes: u32) -> Result<()> {
    if (1..=MAX_MINUTES).contains(&minutes) {
        Ok(())
    } else {
        Err(AppError::invalid(
            "Enter a time between 1 minute and 24 hours.",
        ))
    }
}

/// Only pages for a browser, because opening anything else could start a program.
pub fn parse_link(text: &str) -> Result<Url> {
    let full = if text.contains("://") {
        text.to_owned()
    } else {
        format!("https://{text}")
    };
    Url::parse(&full)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
        .ok_or_else(|| AppError::invalid("Enter a link such as https://example.com/article."))
}

fn short_link(link: &str) -> &str {
    let rest = link.split_once("://").map_or(link, |(_, rest)| rest);
    rest.strip_prefix("www.")
        .unwrap_or(rest)
        .trim_end_matches('/')
}

fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.unwrap_or_default().as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(title: &str, link: &str) -> ItemInput {
        ItemInput {
            kind: Kind::ToDo,
            title: title.into(),
            link: Some(link.into()),
            note: String::new(),
            minutes: None,
            project_id: None,
        }
    }

    fn task(id: i64, created_at: &str, status: &str, start: Option<&str>) -> Task {
        Task {
            id,
            title: "Read".into(),
            description: None,
            status: status.into(),
            start_time: start.map(Into::into),
            created_at: created_at.into(),
        }
    }

    #[test]
    fn a_link_is_enough_and_only_leads_to_a_page() {
        let link = clean(input(" ", " www.example.com/a/ ")).unwrap();
        assert_eq!(link.title, "example.com/a");
        assert_eq!(link.link.as_deref(), Some("https://www.example.com/a/"));
        assert_eq!(
            clean(input("", "a.sk/kurz-č")).unwrap().title,
            "a.sk/kurz-č"
        );
        assert_eq!(clean(input(" A \n b ", "")).unwrap().title, "A b");
        for bad in ["", "file:///etc/passwd", "javascript://x", "a b"] {
            assert_eq!(clean(input("", bad)).unwrap_err().code, "invalid", "{bad}");
        }
        let long = ItemInput {
            minutes: Some(MAX_MINUTES + 1),
            ..input("A", "")
        };
        assert!(clean(long).is_err());
    }

    #[test]
    fn a_note_keeps_its_text_and_has_no_task() {
        let dir = tempfile::tempdir().unwrap();
        let library = Library::new(dir.path());
        let id = library.save(None, input("Read", "")).unwrap().id;
        let sent = task(1, "mon", "backlog", None);
        library.set_task(id, &sent, 45).unwrap();
        let note = ItemInput {
            kind: Kind::Note,
            note: "Review prompt\n  - be  short\n".into(),
            ..input("", "")
        };
        library.set_pinned(id, true).unwrap();
        let item = library.save(Some(id), note).unwrap();
        assert!(item.pinned);
        assert_eq!(item.input.title, "Review prompt");
        assert_eq!(item.input.note, "Review prompt\n  - be  short");
        assert_eq!(item.task, None);
    }

    #[test]
    fn only_a_task_that_came_after_sending_is_ours() {
        let new = NewTask {
            title: "Read".into(),
            description: None,
            duration_minutes: 30,
            not_before: None,
            deadline: None,
        };
        let by_hand = task(1, "2026-12-24T19:08:23", "backlog", None);
        let mut sending = Sending::new(&new, std::slice::from_ref(&by_hand));
        // 19:08:23.500, so LLM Scheduler writes the same second.
        sending.sent_at = by_hand.created_ms().unwrap() + 500;
        assert_eq!(sending.find(std::slice::from_ref(&by_hand)), None);
        let arrived = task(2, "2026-12-24T19:08:23", "backlog", None);
        let tasks = [by_hand, arrived.clone()];
        assert_eq!(sending.find(&tasks), Some(&arrived));
        let done = task(2, "2026-12-24T19:08:23", "done", None);
        assert_eq!(sending.find(&[done]), None);
        // Nothing arrived, and the user made the same task later.
        let later = task(2, "2026-12-24T19:10:00", "backlog", None);
        assert_eq!(sending.find(&[later]), None);
    }

    #[test]
    fn an_import_keeps_entries_that_look_the_same() {
        let dir = tempfile::tempdir().unwrap();
        let old = Library::new(&dir.path().join("old"));
        let note = ItemInput {
            kind: Kind::Note,
            ..input("A", "a.sk")
        };
        for entry in [input("A", "a.sk"), note, input("B", ""), input("B", "")] {
            old.save(None, entry).unwrap();
        }
        let new = Library::new(&dir.path().join("new"));
        let import = || new.import(old.list().unwrap(), &HashMap::new()).unwrap();
        assert_eq!(import(), 4);
        assert_eq!(new.list().unwrap(), old.list().unwrap());
        assert_eq!(import(), 0);
    }

    #[test]
    fn an_entry_follows_its_task() {
        let dir = tempfile::tempdir().unwrap();
        let library = Library::new(dir.path());
        let id = library.save(None, input("Read", "")).unwrap().id;
        let sent = task(1, "mon", "backlog", None);
        library.set_task(id, &sent, 45).unwrap();
        // An edit keeps the task.
        library.save(Some(id), input("Read it", "")).unwrap();

        let planned = task(1, "mon", "scheduled", Some("2026-12-25 18:00:00"));
        let item = &library.follow(&[planned]).unwrap()[0];
        let starts_at = item.task.as_ref().unwrap().starts_at.as_deref();
        assert_eq!(starts_at, Some("2026-12-25 18:00:00"));
        assert_eq!(item.done_at, None);

        let done = task(1, "mon", "done", None);
        assert!(library.follow(&[done]).unwrap()[0].done_at.is_some());
        // Done again it can be sent again, and the finished task does not close it.
        let item = library.set_done(id, false, true).unwrap();
        assert_eq!((item.done_at, item.task), (None, None));

        // Deleted there, and the number now belongs to another task.
        library.set_task(id, &sent, 45).unwrap();
        let other = task(1, "tue", "done", None);
        let item = &library.follow(&[other]).unwrap()[0];
        assert_eq!((item.done_at, item.task.clone()), (None, None));
        assert_eq!(library.list().unwrap()[0], *item);
    }

    #[test]
    fn a_task_follows_its_entry() {
        let dir = tempfile::tempdir().unwrap();
        let library = Library::new(dir.path());
        let id = library.save(None, input("Read", "")).unwrap().id;
        let open = task(1, "mon", "scheduled", Some("2026-12-25 18:00:00"));
        let done = task(1, "mon", "done", Some("2026-12-25 18:00:00"));
        let follow = |task: &Task| {
            library
                .follow(std::slice::from_ref(task))
                .unwrap()
                .remove(0)
        };
        assert_eq!(library.set_task(id, &open, 45).unwrap().to_tell(), None);

        // Finished here while LLM Scheduler was closed. Its open task changes nothing here.
        library.set_done(id, true, false).unwrap();
        let item = follow(&open);
        assert!(item.done_at.is_some());
        assert_eq!(item.to_tell(), Some((1, true)));
        assert_eq!(library.told(id, &done).unwrap().to_tell(), None);

        // The same the other way round.
        library.set_done(id, false, false).unwrap();
        let item = follow(&done);
        assert_eq!((item.done_at, item.to_tell()), (None, Some((1, false))));
        assert_eq!(library.told(id, &open).unwrap().to_tell(), None);

        // Finished and opened again there.
        let first = follow(&done).done_at;
        assert!(first.is_some());
        assert_eq!(follow(&done).done_at, first);
        let item = follow(&open);
        assert_eq!((item.done_at, item.to_tell()), (None, None));

        // An answer about a task that the entry has left does not bring it back.
        library.set_done(id, false, true).unwrap();
        assert_eq!(library.told(id, &done).unwrap().task, None);
    }
}
