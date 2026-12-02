# «Ваш SEO-рерайтер»

MVP веб-приложения: переписывание русского текста в выбранном стиле с сохранением
имён, чисел, дат и URL, проверкой фактов, историей версий, экспортом в `.docx`
и проверкой уникальности через Text.ru.

## Адрес приложения

Сервер уже запущен:

**http://localhost:3000**

Откройте ссылку в браузере — фронтенд и API отдаёт один и тот же процесс на порту 3000.

## Требования

- Node.js 22.5+ (проверено на v26; в Docker-образе — Node 24)
- npm 10+

## Запуск

```bash
cd text-humanly

# 1. зависимости (если ещё не установлены)
npm install

# 2. переменные окружения
copy .env.example .env
# затем впишите TEXT_RU_API_KEY в .env

# 3. сборка фронтенда в server/public
npm run build

# 4. запуск сервера (API + статика)
npm start
```

После `npm start` в консоли появится строка с адресом — по умолчанию
`http://localhost:3000`.

Быстрый запуск в фоне (PowerShell, из корня репозитория):

```powershell
powershell -ExecutionPolicy Bypass -File start_server.ps1
```

## Переменные окружения (`.env`)

| Переменная | Назначение |
| --- | --- |
| `PORT` | Порт сервера, по умолчанию `3000` |
| `TEXT_RU_API_KEY` | Ключ Text.ru для проверки уникальности |
| `YANDEX_WORDSTAT_API_KEY` | API-ключ сервисного аккаунта Yandex Cloud (Вордстат) |
| `YANDEX_WORDSTAT_FOLDER_ID` | ID каталога Yandex Cloud для запросов Вордстата |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | Секреты подписи токенов (генерируются `node ensure_secrets.js`) |
| `GUEST_DAILY_LIMIT` | Дневной лимит гостя, по умолчанию `3` |
| `DEFAULT_USER_LIMIT` | Дневной лимит базового тарифа, по умолчанию `5` |
| `PRO_DAILY_LIMIT` | Дневной лимит тарифа Pro, по умолчанию `100` |
| `PRO_PRICE_RUB` | Цена Pro для витрины в кабинете, по умолчанию `490` |
| `PRO_DURATION_DAYS` | Срок действия Pro при активации, по умолчанию `30` |
| `DATA_DIR` | Папка с `app.sqlite`. В docker compose — `/data` (постоянный том) |
| `COOKIE_SECURE` | `Secure`-флаг cookie. По умолчанию `true` в production |
| `DEMO_BILLING` | Демо-активация Pro без оплаты. По умолчанию `true` вне production |
| `ADMIN_EMAILS` | Email'ы через запятую, которым выдаётся роль `admin` |
| `LLM_PROVIDER` | `gigachat`, `openai` или `mock` |
| `GIGACHAT_API_KEY` | Authorization key GigaChat |
| `OPENAI_API_KEY` | Ключ облачной LLM, если выбран провайдер `openai` |

`.env` находится в `.gitignore` и в репозиторий не попадает.

## Что уже работает

- Регистрация, вход, гостевой режим с лимитом 3 генерации
- Сессия переживает перезагрузку страницы: если access-токен (15 минут) истёк,
  сервер восстанавливает вход по refresh-токену (30 дней), не выкидывая в гостя
- Редактор: ввод текста, загрузка `.docx` / `.pdf` / `.txt`, 5 стилей,
  блок SEO-ключей (до 20) с передачей в промпт и отчётом по вхождениям
- Подбор SEO-ключей по тексту через Яндекс Вордстат: кнопка «Подобрать ключи»,
  частотные запросы выводятся тегами, по клику добавляются в поле ключей
- Генерация через очередь задач с прогрессом, отменой и таймаутом
- Проверка фактов: имена, числа, даты, суммы, телефоны, URL
- История версий, откат, автосохранение правок
- Экспорт в `.docx` и `.txt`, копирование в буфер
- Проверка уникальности через реальный API Text.ru
- Личный кабинет и админ-консоль (журнал операций)
- Тарифы: гость (`GUEST_DAILY_LIMIT`), базовый (`DEFAULT_USER_LIMIT`) и Pro
  (`PRO_DAILY_LIMIT`). В кабинете — блок «Тариф» с текущим лимитом и кнопкой
  активации Pro; в админке (раздел «Пользователи») — выдача Pro и безлимита
  любому пользователю без оплаты
- SQLite-база в `server/data/app.sqlite`, схема создаётся автоматически

## Известные ограничения

- **GigaChat работает как заглушка (Mock)** — реальные запросы к GigaChat не отправляются.
- **LLM-провайдер по умолчанию — `mock`**: текст переписывается локальными правилами
  «очеловечивания». Для реальной модели задайте `LLM_PROVIDER=openai` и ключ.
- **Text.ru**: если на аккаунте закончились символы, API отвечает `error_code: 142`,
  приложение показывает «Не хватает символов на балансе Text.ru. Пополните баланс».
  Это ограничение тарифа, а не ошибка кода — после пополнения проверка заработает
  без изменений в приложении.
- **Яндекс Вордстат**: сервисному аккаунту нужна роль `search-api.editor`
  (или `search-api.viewer`) на каталог из `YANDEX_WORDSTAT_FOLDER_ID`.
  Без роли API отвечает `403 PermissionDenied`, приложение показывает
  «У сервисного аккаунта нет доступа к Вордстату».

## Деплой на Yandex Cloud

Приложение разворачивается на ВМ Compute Cloud через Docker Compose:
Caddy принимает HTTPS и проксирует запросы на Node-сервер, SQLite лежит
на постоянном томе. Подробная пошаговая инструкция —
[`deploy/YANDEX_CLOUD.md`](deploy/YANDEX_CLOUD.md).

Рабочий домен — **seorewriter.ru**. Если приложение уже запущено на временном
адресе `*.sslip.io` (такие имена блокируют корпоративные фильтры и
антивирусные прокси), порядок переезда описан в
[`deploy/DOMAIN_MIGRATION.md`](deploy/DOMAIN_MIGRATION.md).

Коротко:

```bash
# на ВМ Ubuntu 24.04 с установленным docker compose
git clone https://github.com/rakovaarbat-boop/text-humanly.git /opt/text-humanly
cd /opt/text-humanly
cp .env.example .env    # заполнить секреты, DOMAIN и JWT_*
docker compose up -d --build
```

Файлы деплоя:

| Файл | Назначение |
| --- | --- |
| `Dockerfile` | сборка фронтенда и запуск сервера в одном образе |
| `docker-compose.yml` | приложение + Caddy, том `/data` для SQLite |
| `deploy/Caddyfile` | автоматический HTTPS для домена из `DOMAIN` |
| `deploy/cloud-init.yaml` | первичная установка Docker на ВМ |
| `deploy/backup.sh` | ежедневный бэкап SQLite с ротацией |
| `deploy/DOMAIN_MIGRATION.md` | переезд с `sslip.io` на `seorewriter.ru` |

После запуска проверьте `https://<домен>/api/health` — должно вернуться
`{"ok":true,"env":"production",...}`. Затем зарегистрируйтесь с email из
`ADMIN_EMAILS`: аккаунт сразу получит роль `admin`, и в разделе «Админка»
можно выдать себе Pro или безлимит.

### Важно про данные

- **Один экземпляр.** SQLite не рассчитан на несколько процессов с общим
  файлом, поэтому масштабировать сервис горизонтально нельзя.
- **Бэкапы обязательны.** Диск ВМ не заменяет резервную копию: настройте
  cron с `deploy/backup.sh` и, желательно, выгрузку в Object Storage.
- Для реального запуска с оплатой подключите платёжный провайдер в
  `server/routes/billing.js` и оставьте `DEMO_BILLING=false`.

## Проверка работоспособности

```bash
curl http://localhost:3000/api/health
```

Ожидаемый ответ: `{"ok":true,"db":"sqlite","llm":"mock","textru":true,"missing":[]}`.

Сквозной тест через API (не запускайте без необходимости — тратит лимиты Text.ru):

```bash
node scripts/smoke.js
```

## Структура

```
text-humanly/
├── client/            # React + Vite
├── server/            # node:http API, SQLite, сервисы, провайдеры
│   ├── public/        # собранный фронтенд (результат npm run build)
│   ├── data/          # app.sqlite
│   ├── routes/        # auth, meta, documents, versions, admin
│   ├── services/      # rewrite, uniqueness, factCheck, seo, export, usage
│   └── providers/     # mock, openai, gigachat (заглушка)
└── scripts/           # smoke.js, textru-check.js
```
