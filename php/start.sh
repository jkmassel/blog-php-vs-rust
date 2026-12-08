#!/bin/sh
# Runs PHP-FPM in the background and nginx in the foreground, in one container, so the
# container's CPU and memory figures cover everything PHP needs to serve HTTP.
set -e
php-fpm --daemonize
exec nginx -g 'daemon off;'
