# The load generator runs in its own container on the same Docker network as the apps,
# so requests never cross the macOS-to-VM port forwarder.
FROM debian:trixie-slim
ARG TARGETARCH
ADD --chmod=755 https://github.com/hatoo/oha/releases/download/v1.17.0/oha-linux-${TARGETARCH} /usr/local/bin/oha
CMD ["sleep", "infinity"]
