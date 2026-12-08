FROM php:8.5-fpm-trixie

RUN apt-get update \
 && apt-get install -y --no-install-recommends nginx \
 && rm -rf /var/lib/apt/lists/* \
 && docker-php-ext-install pdo_mysql \
 && mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

COPY php.ini /usr/local/etc/php/conf.d/zz-app.ini
COPY php-fpm.conf /usr/local/etc/php-fpm.d/zzz-app.conf
COPY nginx.conf /etc/nginx/nginx.conf
COPY start.sh /usr/local/bin/start-app
COPY app /app

CMD ["start-app"]
