#!/usr/bin/env bash
#
# Привязка домена к уже работающему серверу: правит .env и перезапускает
# docker compose, чтобы Caddy выпустил сертификаты Let's Encrypt.
#
# Запуск на ВМ из корня проекта:
#   bash deploy/apply-domain.sh seorewriter.ru
#
# Полезные флаги:
#   --ip 81.26.187.115   ожидаемый IP для проверки A-записи (по умолчанию проверка только на наличие)
#   --force              продолжать, даже если DNS ещё не разошёлся
#   --no-restart         только обновить .env, без перезапуска контейнеров
#
set -euo pipefail

cd "$(dirname "$0")/.."

DOMAIN_ARG="${1:-seorewriter.ru}"
EXPECTED_IP=""
FORCE=0
RESTART=1

shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --ip) EXPECTED_IP="${2:-}"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --no-restart) RESTART=0; shift ;;
    *) echo "Неизвестный аргумент: $1" >&2; exit 2 ;;
  esac
done

DOMAIN_ARG="${DOMAIN_ARG#https://}"
DOMAIN_ARG="${DOMAIN_ARG#http://}"
DOMAIN_ARG="${DOMAIN_ARG%/}"

if [ ! -f .env ]; then
  echo "ОШИБКА: .env не найден. Создайте его из .env.example и заполните секреты." >&2
  exit 1
fi

echo "== Домен: $DOMAIN_ARG"
echo "== Проверка DNS"

resolve() {
  # getent есть в Ubuntu по умолчанию; dig может отсутствовать.
  if command -v getent >/dev/null 2>&1; then
    getent hosts "$1" 2>/dev/null | awk '{print $1}' | head -1
  else
    dig +short "$1" A 2>/dev/null | tail -1
  fi
}

fail_dns=0
for host in "$DOMAIN_ARG" "www.$DOMAIN_ARG"; do
  ip="$(resolve "$host")"
  if [ -z "$ip" ]; then
    echo "   $host → НЕ РЕЗОЛВИТСЯ (NXDOMAIN или зона не делегирована)"
    fail_dns=1
  elif [ -n "$EXPECTED_IP" ] && [ "$ip" != "$EXPECTED_IP" ]; then
    echo "   $host → $ip (ожидался $EXPECTED_IP)"
    fail_dns=1
  else
    echo "   $host → $ip"
  fi
done

if [ "$fail_dns" -eq 1 ]; then
  echo
  echo "DNS ещё не готов. Caddy не сможет выпустить сертификат для этих имён."
  echo "Пропишите A-записи у регистратора и дождитесь распространения (до нескольких часов)."
  if [ "$FORCE" -ne 1 ]; then
    echo "Прервано. Повторите позже или запустите с --force, если уверены."
    exit 1
  fi
  echo "Продолжаю из-за --force."
fi

echo
echo "== Обновление .env"

cp .env ".env.bak.$(date -u +%Y%m%dT%H%M%SZ)"
echo "   резервная копия: .env.bak.*"

set_env() {
  local key="$1" value="$2"
  if grep -qE "^${key}=" .env; then
    # Замена только активной строки; sed -i с | как разделителем.
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  else
    printf '\n%s=%s\n' "$key" "$value" >> .env
  fi
  echo "   ${key}=${value}"
}

set_env DOMAIN "$DOMAIN_ARG"
set_env PUBLIC_BASE_URL "https://$DOMAIN_ARG"

echo
echo "== Итоговые значения"
grep -E '^(DOMAIN|PUBLIC_BASE_URL)=' .env

if [ "$RESTART" -ne 1 ]; then
  echo
  echo "Готово (без перезапуска). Примените: docker compose up -d"
  exit 0
fi

echo
echo "== Перезапуск контейнеров"
docker compose up -d

echo
echo "== Ожидание сертификата (до 90 с)"
for _ in $(seq 1 18); do
  if docker compose logs --tail=200 caddy 2>/dev/null | grep -q "certificate obtained successfully"; then
    echo "   сертификат выпущен"
    break
  fi
  sleep 5
done

echo
echo "== Проверка"
code="$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN_ARG/api/health" || true)"
echo "   GET https://$DOMAIN_ARG/api/health → HTTP $code"
curl -s "https://$DOMAIN_ARG/api/health" || true
echo

www_code="$(curl -s -o /dev/null -w '%{http_code}' "https://www.$DOMAIN_ARG/" || true)"
www_loc="$(curl -s -o /dev/null -w '%{redirect_url}' "https://www.$DOMAIN_ARG/" || true)"
echo "   GET https://www.$DOMAIN_ARG/ → HTTP $www_code $www_loc"

if [ "$code" != "200" ]; then
  echo
  echo "Приложение не ответило 200. Смотрите логи: docker compose logs -f caddy app" >&2
  exit 1
fi

echo
echo "Готово: https://$DOMAIN_ARG"
