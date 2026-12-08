<form method="post" action="<?= $action ?>">
<?php if ($patch): ?>
  <input type="hidden" name="_method" value="patch">
<?php endif ?>
  <input type="hidden" name="authenticity_token" value="<?= csrf_token() ?>">
  <div>
    <label for="article_title">Title</label><br>
    <input type="text" name="article[title]" id="article_title" value="<?= e($article->title) ?>">
<?php foreach ($article->errors['title'] as $message): ?>
    <div><?= e($message) ?></div>
<?php endforeach ?>
  </div>
  <div>
    <label for="article_body">Body</label><br>
    <textarea name="article[body]" id="article_body"><?= e($article->body) ?></textarea><br>
<?php foreach ($article->errors['body'] as $message): ?>
    <div><?= e($message) ?></div>
<?php endforeach ?>
  </div>
  <div>
    <label for="article_status">Status</label><br>
    <select name="article[status]" id="article_status">
<?php foreach (STATUSES as $status): ?>
      <option value="<?= $status ?>"<?= $status === $article->status ? ' selected' : '' ?>><?= $status ?></option>
<?php endforeach ?>
    </select>
<?php foreach ($article->errors['status'] as $message): ?>
    <div><?= e($message) ?></div>
<?php endforeach ?>
  </div>
  <div><input type="submit" value="<?= $submit ?>"></div>
</form>
