<h1><?= e($article->title) ?></h1>
<p><?= e($article->body) ?></p>
<ul>
  <li><a href="/articles/<?= $article->id ?>/edit">Edit</a></li>
  <li>
    <form method="post" action="/articles/<?= $article->id ?>">
      <input type="hidden" name="_method" value="delete">
      <input type="hidden" name="authenticity_token" value="<?= csrf_token() ?>">
      <button type="submit">Destroy</button>
    </form>
  </li>
</ul>
<h2>Comments</h2>
<?php foreach ($comments as $comment): ?>
<?php if (!$comment->isArchived()): ?>
<?php require __DIR__ . '/../comments/_comment.php' ?>
<?php endif ?>
<?php endforeach ?>
<h2>Add a comment:</h2>
<?php require __DIR__ . '/../comments/_form.php' ?>
