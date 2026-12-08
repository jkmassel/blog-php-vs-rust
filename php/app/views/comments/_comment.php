<p><strong>Commenter:</strong> <?= e($comment->commenter) ?></p>
<p><strong>Comment:</strong> <?= e($comment->body) ?></p>
<form method="post" action="/articles/<?= $comment->articleId ?>/comments/<?= $comment->id ?>">
  <input type="hidden" name="_method" value="delete">
  <input type="hidden" name="authenticity_token" value="<?= csrf_token() ?>">
  <button type="submit">Destroy Comment</button>
</form>
