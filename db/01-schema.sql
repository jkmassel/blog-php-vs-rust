-- The schema the Rails "Getting Started" guide ends up with: articles that have many comments.
DROP TABLE IF EXISTS comments;
DROP TABLE IF EXISTS articles;

CREATE TABLE articles (
  id         BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title      VARCHAR(255) NOT NULL,
  body       TEXT         NOT NULL,
  status     VARCHAR(255) NOT NULL DEFAULT 'public',
  created_at DATETIME(6)  NOT NULL,
  updated_at DATETIME(6)  NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE comments (
  id         BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  commenter  VARCHAR(255) NOT NULL,
  body       TEXT         NOT NULL,
  status     VARCHAR(255) NOT NULL DEFAULT 'public',
  article_id BIGINT       NOT NULL,
  created_at DATETIME(6)  NOT NULL,
  updated_at DATETIME(6)  NOT NULL,
  KEY index_comments_on_article_id (article_id),
  CONSTRAINT fk_comments_article_id FOREIGN KEY (article_id) REFERENCES articles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
