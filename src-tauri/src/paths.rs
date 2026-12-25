//! Compares paths the way the system does.

use std::path::{Path, PathBuf};

/// Equal for two spellings of one path. Windows takes `C:\Dev` and `c:\dev` for the
/// same folder. Works from the text alone, so the path does not have to exist.
pub fn key(path: &Path) -> PathBuf {
    if cfg!(windows) {
        let text = path.to_string_lossy().to_lowercase();
        return Path::new(&text).components().collect();
    }
    path.components().collect()
}

pub fn same(a: &Path, b: &Path) -> bool {
    key(a) == key(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn case_matters_only_where_the_system_says_so() {
        let same = |a: &str, b: &str| same(Path::new(a), Path::new(b));
        assert_eq!(same("/Dev/Môj", "/dev/mÔj"), cfg!(windows));
        assert_eq!(same(r"C:\Dev\App", "c:/dev/app/"), cfg!(windows));
        assert!(same("/dev/app/", "/dev/app"));
        assert!(!same("/dev/app", "/dev/app2"));
    }
}
