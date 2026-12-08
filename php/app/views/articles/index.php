<h1>Articles</h1>
<p>Our blog has <?= $publicCount ?> articles and counting!</p>
<ul>
<?php foreach ($articles as $article): ?>
<?php if (!$article->isArchived()): ?>
  <li><a href="/articles/<?= $article->id ?>"><?= e($article->title) ?></a></li>
<?php endif ?>
<?php endforeach ?>
</ul>
<a href="/articles/new">New Article</a>
