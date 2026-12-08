FROM rust:1.100-slim-trixie AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY src src
COPY templates templates
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target \
    cargo build --release \
 && cp target/release/blog /usr/local/bin/blog \
 && cp Cargo.lock /Cargo.lock

FROM debian:trixie-slim
COPY --from=build /usr/local/bin/blog /usr/local/bin/blog
COPY --from=build /Cargo.lock /Cargo.lock
EXPOSE 3000
CMD ["blog"]
