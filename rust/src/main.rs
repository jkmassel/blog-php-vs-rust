mod models;
mod security;

// With glibc's allocator, tokio's worker threads wait on each other's locks whenever a request's
// memory is freed on a different thread from the one that allocated it. mimalloc avoids that.
#[cfg(feature = "mimalloc")]
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

use std::sync::Arc;

use askama::Template;
use axum::{
    Form, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use sqlx::MySqlConnection;
use sqlx::mysql::{MySqlConnectOptions, MySqlPool, MySqlPoolOptions};

use models::{Article, ArticleErrors, Comment, STATUSES};
use security::Csrf;

#[derive(Clone)]
struct AppState {
    pool: MySqlPool,
    secret: Arc<str>,
}

enum AppError {
    NotFound,
    Unauthorized,
    InvalidCsrfToken,
    Internal(String),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        match self {
            AppError::NotFound => (StatusCode::NOT_FOUND, "Not found\n").into_response(),
            AppError::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                [(header::WWW_AUTHENTICATE, "Basic realm=\"Application\"")],
                "HTTP Basic: Access denied.\n",
            )
                .into_response(),
            AppError::InvalidCsrfToken => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "Can't verify CSRF token authenticity.\n",
            )
                .into_response(),
            AppError::Internal(message) => {
                eprintln!("{message}");
                (StatusCode::INTERNAL_SERVER_ERROR, "Internal server error\n").into_response()
            }
        }
    }
}

impl From<sqlx::Error> for AppError {
    fn from(error: sqlx::Error) -> Self {
        AppError::Internal(error.to_string())
    }
}

impl From<askama::Error> for AppError {
    fn from(error: askama::Error) -> Self {
        AppError::Internal(error.to_string())
    }
}

type AppResult = Result<Response, AppError>;

#[derive(Template)]
#[template(path = "articles/index.html")]
struct IndexPage<'a> {
    public_count: i64,
    articles: &'a [Article],
}

#[derive(Template)]
#[template(path = "articles/show.html")]
struct ShowPage<'a> {
    article: &'a Article,
    comments: &'a [Comment],
    token: &'a str,
}

#[derive(Template)]
#[template(path = "articles/form.html")]
struct FormPage<'a> {
    heading: &'a str,
    action: String,
    patch: bool,
    submit: &'a str,
    article: &'a Article,
    errors: &'a ArticleErrors,
    statuses: [&'a str; 3],
    token: &'a str,
}

#[derive(Deserialize)]
struct ArticleForm {
    #[serde(rename = "_method")]
    method: Option<String>,
    #[serde(default)]
    authenticity_token: String,
    #[serde(rename = "article[title]", default)]
    title: String,
    #[serde(rename = "article[body]", default)]
    body: String,
    #[serde(rename = "article[status]", default)]
    status: String,
}

#[derive(Deserialize)]
struct CommentForm {
    #[serde(default)]
    authenticity_token: String,
    #[serde(rename = "comment[commenter]", default)]
    commenter: String,
    #[serde(rename = "comment[body]", default)]
    body: String,
    #[serde(rename = "comment[status]", default)]
    status: String,
}

#[derive(Deserialize)]
struct DeleteForm {
    #[serde(rename = "_method")]
    method: Option<String>,
    #[serde(default)]
    authenticity_token: String,
}

fn require_basic_auth(headers: &HeaderMap) -> Result<(), AppError> {
    if security::has_basic_auth(headers) {
        Ok(())
    } else {
        Err(AppError::Unauthorized)
    }
}

fn verify_csrf(state: &AppState, headers: &HeaderMap, form_token: &str) -> Result<(), AppError> {
    if security::verify_csrf(headers, form_token, &state.secret) {
        Ok(())
    } else {
        Err(AppError::InvalidCsrfToken)
    }
}

async fn find_article(conn: &mut MySqlConnection, id: i64) -> Result<Article, AppError> {
    Article::find(conn, id).await?.ok_or(AppError::NotFound)
}

fn redirect(status: StatusCode, location: String) -> Response {
    (status, [(header::LOCATION, location)]).into_response()
}

/// Builds an HTML response and sets the CSRF cookie when the visitor needs a new one.
fn page(status: StatusCode, csrf: Csrf, html: String) -> Response {
    let mut response = (status, Html(html)).into_response();
    if let Some(cookie) = csrf.set_cookie {
        response.headers_mut().insert(header::SET_COOKIE, cookie);
    }
    response
}

fn article_form(
    state: &AppState,
    headers: &HeaderMap,
    status: StatusCode,
    article: &Article,
    errors: &ArticleErrors,
    is_new: bool,
) -> AppResult {
    let csrf = security::csrf_token(headers, &state.secret);
    let html = FormPage {
        heading: if is_new { "New Article" } else { "Edit Article" },
        action: if is_new {
            "/articles".to_owned()
        } else {
            format!("/articles/{}", article.id)
        },
        patch: !is_new,
        submit: if is_new { "Create Article" } else { "Update Article" },
        article,
        errors,
        statuses: STATUSES,
        token: &csrf.token,
    }
    .render()?;

    Ok(page(status, csrf, html))
}

async fn articles_index(State(state): State<AppState>) -> AppResult {
    let mut conn = state.pool.acquire().await?;
    let articles = Article::all(&mut conn).await?;
    let public_count = Article::public_count(&mut conn).await?;
    let html = IndexPage {
        public_count,
        articles: &articles,
    }
    .render()?;

    Ok(Html(html).into_response())
}

async fn articles_show(State(state): State<AppState>, Path(id): Path<i64>, headers: HeaderMap) -> AppResult {
    let mut conn = state.pool.acquire().await?;
    let article = find_article(&mut conn, id).await?;
    let comments = article.comments(&mut conn).await?;
    let csrf = security::csrf_token(&headers, &state.secret);
    let html = ShowPage {
        article: &article,
        comments: &comments,
        token: &csrf.token,
    }
    .render()?;

    Ok(page(StatusCode::OK, csrf, html))
}

async fn articles_new(State(state): State<AppState>, headers: HeaderMap) -> AppResult {
    require_basic_auth(&headers)?;

    let article = Article {
        id: 0,
        title: String::new(),
        body: String::new(),
        status: "public".to_owned(),
    };

    article_form(&state, &headers, StatusCode::OK, &article, &ArticleErrors::default(), true)
}

async fn articles_create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<ArticleForm>,
) -> AppResult {
    require_basic_auth(&headers)?;
    verify_csrf(&state, &headers, &form.authenticity_token)?;

    let mut article = Article {
        id: 0,
        title: form.title,
        body: form.body,
        status: form.status,
    };
    let errors = article.validate();

    if !errors.is_empty() {
        return article_form(&state, &headers, StatusCode::UNPROCESSABLE_ENTITY, &article, &errors, true);
    }

    article.insert(&mut *state.pool.acquire().await?).await?;
    Ok(redirect(StatusCode::FOUND, format!("/articles/{}", article.id)))
}

async fn articles_edit(State(state): State<AppState>, Path(id): Path<i64>, headers: HeaderMap) -> AppResult {
    require_basic_auth(&headers)?;

    let article = find_article(&mut *state.pool.acquire().await?, id).await?;

    article_form(&state, &headers, StatusCode::OK, &article, &ArticleErrors::default(), false)
}

/// Handles the edit form (`_method=patch`) and the destroy button (`_method=delete`), which both POST here.
async fn articles_write(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Form(form): Form<ArticleForm>,
) -> AppResult {
    let method = form.method.as_deref().unwrap_or_default().to_ascii_lowercase();
    if !matches!(method.as_str(), "patch" | "put" | "delete") {
        return Err(AppError::NotFound);
    }

    require_basic_auth(&headers)?;
    verify_csrf(&state, &headers, &form.authenticity_token)?;

    let mut conn = state.pool.acquire().await?;
    let mut article = find_article(&mut conn, id).await?;

    if method == "delete" {
        article.destroy(&mut conn).await?;
        return Ok(redirect(StatusCode::SEE_OTHER, "/".to_owned()));
    }

    article.title = form.title;
    article.body = form.body;
    article.status = form.status;
    let errors = article.validate();

    if !errors.is_empty() {
        return article_form(&state, &headers, StatusCode::UNPROCESSABLE_ENTITY, &article, &errors, false);
    }

    article.update(&mut conn).await?;
    Ok(redirect(StatusCode::FOUND, format!("/articles/{}", article.id)))
}

async fn comments_create(
    State(state): State<AppState>,
    Path(article_id): Path<i64>,
    headers: HeaderMap,
    Form(form): Form<CommentForm>,
) -> AppResult {
    verify_csrf(&state, &headers, &form.authenticity_token)?;

    let mut conn = state.pool.acquire().await?;
    let article = find_article(&mut conn, article_id).await?;
    Comment::create(&mut conn, article.id, &form.commenter, &form.body, &form.status).await?;

    Ok(redirect(StatusCode::FOUND, format!("/articles/{}", article.id)))
}

async fn comments_destroy(
    State(state): State<AppState>,
    Path((article_id, id)): Path<(i64, i64)>,
    headers: HeaderMap,
    Form(form): Form<DeleteForm>,
) -> AppResult {
    if !form.method.is_some_and(|method| method.eq_ignore_ascii_case("delete")) {
        return Err(AppError::NotFound);
    }

    require_basic_auth(&headers)?;
    verify_csrf(&state, &headers, &form.authenticity_token)?;

    let mut conn = state.pool.acquire().await?;
    let article = find_article(&mut conn, article_id).await?;
    Comment::destroy(&mut conn, article.id, id).await?;

    Ok(redirect(StatusCode::SEE_OTHER, format!("/articles/{}", article.id)))
}

#[tokio::main]
async fn main() {
    let env = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("{name} must be set"));

    let options = MySqlConnectOptions::new()
        .host(&env("DB_HOST"))
        .username(&env("DB_USER"))
        .password(&env("DB_PASSWORD"))
        .database(&env("DB_NAME"));

    let pool = MySqlPoolOptions::new()
        .max_connections(env("DB_POOL_SIZE").parse().expect("DB_POOL_SIZE must be a number"))
        // sqlx pings a connection when it goes back into the pool, which cannot be turned off.
        // A second ping before each use would cost every request one more round trip to MySQL.
        .test_before_acquire(false)
        .connect_with(options)
        .await
        .expect("connect to MySQL");

    let state = AppState {
        pool,
        secret: env("SECRET_KEY_BASE").into(),
    };

    let app = Router::new()
        .route("/", get(articles_index))
        .route("/articles", get(articles_index).post(articles_create))
        .route("/articles/new", get(articles_new))
        .route("/articles/{id}", get(articles_show).post(articles_write))
        .route("/articles/{id}/edit", get(articles_edit))
        .route("/articles/{id}/comments", post(comments_create))
        .route("/articles/{article_id}/comments/{id}", post(comments_destroy))
        .fallback(|| async { AppError::NotFound })
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000")
        .await
        .expect("bind port 3000");

    axum::serve(listener, app).await.expect("serve HTTP");
}
