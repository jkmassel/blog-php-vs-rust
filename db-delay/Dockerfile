FROM rust:1.100-slim-trixie AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY src src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,id=db-delay-target,target=/app/target \
    cargo build --release \
 && cp target/release/db-delay /usr/local/bin/db-delay \
 && cp Cargo.lock /Cargo.lock

FROM debian:trixie-slim
COPY --from=build /usr/local/bin/db-delay /usr/local/bin/db-delay
COPY --from=build /Cargo.lock /Cargo.lock
EXPOSE 3306
CMD ["db-delay"]
