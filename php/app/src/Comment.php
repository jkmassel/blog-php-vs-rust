<?php
declare(strict_types=1);

final class Comment
{
    public function __construct(
        public ?int $id,
        public int $articleId,
        public string $commenter,
        public string $body,
        public string $status,
    ) {
    }

    /** @return list<Comment> */
    public static function forArticle(int $articleId): array
    {
        $statement = db()->prepare('SELECT id, article_id, commenter, body, status FROM comments WHERE article_id = ? ORDER BY id');
        $statement->execute([$articleId]);

        return array_map(
            static fn (array $row) => new self((int) $row['id'], (int) $row['article_id'], $row['commenter'], $row['body'], $row['status']),
            $statement->fetchAll(),
        );
    }

    public function isArchived(): bool
    {
        return $this->status === 'archived';
    }

    /**
     * Inserts the comment. Returns false when its status is not one of STATUSES.
     */
    public function save(): bool
    {
        if (!in_array($this->status, STATUSES, true)) {
            return false;
        }

        db()->prepare('INSERT INTO comments (commenter, body, status, article_id, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(6), NOW(6))')
            ->execute([$this->commenter, $this->body, $this->status, $this->articleId]);
        $this->id = (int) db()->lastInsertId();

        return true;
    }

    public static function destroy(int $articleId, int $id): void
    {
        db()->prepare('DELETE FROM comments WHERE id = ? AND article_id = ?')->execute([$id, $articleId]);
    }
}
