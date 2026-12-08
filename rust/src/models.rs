use sqlx::{Connection, FromRow, MySqlConnection};

pub const STATUSES: [&str; 3] = ["public", "private", "archived"];

#[derive(FromRow)]
pub struct Article {
    pub id: i64,
    pub title: String,
    pub body: String,
    pub status: String,
}

/// Validation messages by field.
#[derive(Default)]
pub struct ArticleErrors {
    pub title: Vec<&'static str>,
    pub body: Vec<&'static str>,
    pub status: Vec<&'static str>,
}

impl ArticleErrors {
    pub fn is_empty(&self) -> bool {
        self.title.is_empty() && self.body.is_empty() && self.status.is_empty()
    }
}

impl Article {
    pub async fn all(conn: &mut MySqlConnection) -> sqlx::Result<Vec<Article>> {
        sqlx::query_as("SELECT id, title, body, status FROM articles ORDER BY id")
            .fetch_all(&mut *conn)
            .await
    }

    pub async fn find(conn: &mut MySqlConnection, id: i64) -> sqlx::Result<Option<Article>> {
        sqlx::query_as("SELECT id, title, body, status FROM articles WHERE id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *conn)
            .await
    }

    pub async fn public_count(conn: &mut MySqlConnection) -> sqlx::Result<i64> {
        sqlx::query_scalar("SELECT COUNT(*) FROM articles WHERE status = 'public'")
            .fetch_one(&mut *conn)
            .await
    }

    pub fn is_archived(&self) -> bool {
        self.status == "archived"
    }

    pub fn has_status(&self, status: &str) -> bool {
        self.status == status
    }

    pub fn validate(&self) -> ArticleErrors {
        let mut errors = ArticleErrors::default();

        if self.title.trim().is_empty() {
            errors.title.push("Title can't be blank");
        }
        if self.body.trim().is_empty() {
            errors.body.push("Body can't be blank");
        }
        if self.body.chars().count() < 10 {
            errors.body.push("Body is too short (minimum is 10 characters)");
        }
        if !STATUSES.contains(&self.status.as_str()) {
            errors.status.push("Status is not included in the list");
        }

        errors
    }

    /// Inserts the article and sets its `id`.
    pub async fn insert(&mut self, conn: &mut MySqlConnection) -> sqlx::Result<()> {
        let result = sqlx::query(
            "INSERT INTO articles (title, body, status, created_at, updated_at) VALUES (?, ?, ?, NOW(6), NOW(6))",
        )
        .bind(&self.title)
        .bind(&self.body)
        .bind(&self.status)
        .execute(&mut *conn)
        .await?;

        self.id = result.last_insert_id() as i64;
        Ok(())
    }

    pub async fn update(&self, conn: &mut MySqlConnection) -> sqlx::Result<()> {
        sqlx::query("UPDATE articles SET title = ?, body = ?, status = ?, updated_at = NOW(6) WHERE id = ?")
            .bind(&self.title)
            .bind(&self.body)
            .bind(&self.status)
            .bind(self.id)
            .execute(&mut *conn)
            .await?;
        Ok(())
    }

    /// Deletes the article and its comments.
    pub async fn destroy(&self, conn: &mut MySqlConnection) -> sqlx::Result<()> {
        let mut transaction = conn.begin().await?;

        sqlx::query("DELETE FROM comments WHERE article_id = ?")
            .bind(self.id)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("DELETE FROM articles WHERE id = ?")
            .bind(self.id)
            .execute(&mut *transaction)
            .await?;

        transaction.commit().await
    }

    pub async fn comments(&self, conn: &mut MySqlConnection) -> sqlx::Result<Vec<Comment>> {
        sqlx::query_as("SELECT id, article_id, commenter, body, status FROM comments WHERE article_id = ? ORDER BY id")
            .bind(self.id)
            .fetch_all(&mut *conn)
            .await
    }
}

#[derive(FromRow)]
pub struct Comment {
    pub id: i64,
    pub article_id: i64,
    pub commenter: String,
    pub body: String,
    pub status: String,
}

impl Comment {
    pub fn is_archived(&self) -> bool {
        self.status == "archived"
    }

    /// Inserts a comment. Returns `false` without inserting when `status` is not one of `STATUSES`.
    pub async fn create(
        conn: &mut MySqlConnection,
        article_id: i64,
        commenter: &str,
        body: &str,
        status: &str,
    ) -> sqlx::Result<bool> {
        if !STATUSES.contains(&status) {
            return Ok(false);
        }

        sqlx::query(
            "INSERT INTO comments (commenter, body, status, article_id, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(6), NOW(6))",
        )
        .bind(commenter)
        .bind(body)
        .bind(status)
        .bind(article_id)
        .execute(&mut *conn)
        .await?;

        Ok(true)
    }

    pub async fn destroy(conn: &mut MySqlConnection, article_id: i64, id: i64) -> sqlx::Result<()> {
        sqlx::query("DELETE FROM comments WHERE id = ? AND article_id = ?")
            .bind(id)
            .bind(article_id)
            .execute(&mut *conn)
            .await?;
        Ok(())
    }
}
