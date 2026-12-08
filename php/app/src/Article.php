<?php
declare(strict_types=1);

final class Article
{
    /** @var array<string, list<string>> Validation messages by field, filled by validate(). */
    public array $errors = ['title' => [], 'body' => [], 'status' => []];

    public function __construct(
        public ?int $id = null,
        public string $title = '',
        public string $body = '',
        public string $status = 'public',
    ) {
    }

    private static function fromRow(array $row): self
    {
        return new self((int) $row['id'], $row['title'], $row['body'], $row['status']);
    }

    /** @return list<Article> */
    public static function all(): array
    {
        return array_map(self::fromRow(...), db()->query('SELECT id, title, body, status FROM articles ORDER BY id')->fetchAll());
    }

    public static function find(int $id): ?self
    {
        $statement = db()->prepare('SELECT id, title, body, status FROM articles WHERE id = ? LIMIT 1');
        $statement->execute([$id]);
        $row = $statement->fetch();

        return $row ? self::fromRow($row) : null;
    }

    public static function publicCount(): int
    {
        return (int) db()->query("SELECT COUNT(*) FROM articles WHERE status = 'public'")->fetchColumn();
    }

    public function isArchived(): bool
    {
        return $this->status === 'archived';
    }

    public function validate(): bool
    {
        $this->errors = ['title' => [], 'body' => [], 'status' => []];

        if (trim($this->title) === '') {
            $this->errors['title'][] = "Title can't be blank";
        }
        if (trim($this->body) === '') {
            $this->errors['body'][] = "Body can't be blank";
        }
        if (mb_strlen($this->body) < 10) {
            $this->errors['body'][] = 'Body is too short (minimum is 10 characters)';
        }
        if (!in_array($this->status, STATUSES, true)) {
            $this->errors['status'][] = 'Status is not included in the list';
        }

        return $this->errors === ['title' => [], 'body' => [], 'status' => []];
    }

    /**
     * Inserts or updates the article. Returns false, with $errors filled, when it is invalid.
     */
    public function save(): bool
    {
        if (!$this->validate()) {
            return false;
        }

        if ($this->id === null) {
            db()->prepare('INSERT INTO articles (title, body, status, created_at, updated_at) VALUES (?, ?, ?, NOW(6), NOW(6))')
                ->execute([$this->title, $this->body, $this->status]);
            $this->id = (int) db()->lastInsertId();
        } else {
            db()->prepare('UPDATE articles SET title = ?, body = ?, status = ?, updated_at = NOW(6) WHERE id = ?')
                ->execute([$this->title, $this->body, $this->status, $this->id]);
        }

        return true;
    }

    /**
     * Deletes the article and its comments.
     */
    public function destroy(): void
    {
        db()->beginTransaction();
        db()->prepare('DELETE FROM comments WHERE article_id = ?')->execute([$this->id]);
        db()->prepare('DELETE FROM articles WHERE id = ?')->execute([$this->id]);
        db()->commit();
    }

    /** @return list<Comment> */
    public function comments(): array
    {
        return Comment::forArticle($this->id);
    }
}
