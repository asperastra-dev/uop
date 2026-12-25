use serde::Serialize;

/// An error the interface can show. `code` is stable, `message` is for people.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: "invalid",
            message: message.into(),
        }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self {
            code: "not_found",
            message: message.into(),
        }
    }

    pub fn io(message: impl Into<String>) -> Self {
        Self {
            code: "io",
            message: message.into(),
        }
    }

    /// A data file that exists but cannot be used. UOP never writes over it.
    pub fn unreadable(message: impl Into<String>) -> Self {
        Self {
            code: "unreadable_data",
            message: message.into(),
        }
    }
}
