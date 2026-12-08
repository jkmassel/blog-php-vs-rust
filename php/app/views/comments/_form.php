<form method="post" action="/articles/<?= $article->id ?>/comments">
  <input type="hidden" name="authenticity_token" value="<?= csrf_token() ?>">
  <p>
    <label for="comment_commenter">Commenter</label><br>
    <input type="text" name="comment[commenter]" id="comment_commenter">
  </p>
  <p>
    <label for="comment_body">Body</label><br>
    <textarea name="comment[body]" id="comment_body"></textarea>
  </p>
  <p>
    <label for="comment_status">Status</label><br>
    <select name="comment[status]" id="comment_status">
<?php foreach (STATUSES as $status): ?>
      <option value="<?= $status ?>"<?= $status === 'public' ? ' selected' : '' ?>><?= $status ?></option>
<?php endforeach ?>
    </select>
  </p>
  <p><input type="submit" value="Create Comment"></p>
</form>
