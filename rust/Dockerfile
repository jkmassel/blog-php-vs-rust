FROM rust:1.100-slim-trixie AS build
# Cargo features to build with. The `rust-mimalloc` service sets this to `mimalloc`.
ARG FEATURES=""
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY src src
COPY templates templates
# Both builds use the same target directory, so only one may have it at a time.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target,sharing=locked \
    cargo build --release --features "$FEATURES" \
 && cp target/release/blog /usr/local/bin/blog \
 && cp Cargo.lock /Cargo.lock

FROM debian:trixie-slim
COPY --from=build /usr/local/bin/blog /usr/local/bin/blog
COPY --from=build /Cargo.lock /Cargo.lock
EXPOSE 3000
CMD ["blog"]
