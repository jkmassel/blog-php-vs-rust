<?php
declare(strict_types=1);

function find_article(int $id): Article
{
    return Article::find($id) ?? not_found();
}

function article_from_form(Article $article): Article
{
    $article->title  = form_field('article', 'title');
    $article->body   = form_field('article', 'body');
    $article->status = form_field('article', 'status');

    return $article;
}

function articles_index(): never
{
    render('articles/index', ['articles' => Article::all(), 'publicCount' => Article::publicCount()]);
}

function articles_show(int $id): never
{
    $article = find_article($id);

    render('articles/show', ['article' => $article, 'comments' => $article->comments()]);
}

function articles_new(): never
{
    require_basic_auth();

    render('articles/new', ['article' => new Article()]);
}

function articles_create(): never
{
    require_basic_auth();
    verify_csrf();

    $article = article_from_form(new Article());

    if ($article->save()) {
        redirect("/articles/$article->id");
    }

    render('articles/new', ['article' => $article], 422);
}

function articles_edit(int $id): never
{
    require_basic_auth();

    render('articles/edit', ['article' => find_article($id)]);
}

function articles_update(int $id): never
{
    require_basic_auth();
    verify_csrf();

    $article = article_from_form(find_article($id));

    if ($article->save()) {
        redirect("/articles/$article->id");
    }

    render('articles/edit', ['article' => $article], 422);
}

function articles_destroy(int $id): never
{
    require_basic_auth();
    verify_csrf();

    find_article($id)->destroy();

    redirect('/', 303);
}

function comments_create(int $articleId): never
{
    verify_csrf();

    $article = find_article($articleId);

    new Comment(
        id: null,
        articleId: $article->id,
        commenter: form_field('comment', 'commenter'),
        body: form_field('comment', 'body'),
        status: form_field('comment', 'status'),
    )->save();

    redirect("/articles/$article->id");
}

function comments_destroy(int $articleId, int $id): never
{
    require_basic_auth();
    verify_csrf();

    $article = find_article($articleId);
    Comment::destroy($article->id, $id);

    redirect("/articles/$article->id", 303);
}
