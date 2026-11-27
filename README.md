# «Текст по-человечески»

MVP веб-приложения: переписывание русского текста в выбранном стиле с сохранением
имён, чисел, дат и URL, проверкой фактов, историей версий, экспортом в `.docx`
и проверкой уникальности через Text.ru.

## Адрес приложения

Сервер уже запущен:

**http://localhost:3000**

Откройте ссылку в браузере — фронтенд и API отдаёт один и тот же процесс на порту 3000.

## Требования

- Node.js 22.5+ (проверено на v26, на Render — Node 24)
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
| `DATA_DIR` | Папка с `app.sqlite`. На Render — `/var/data` (постоянный диск) |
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

## Деплой на Render.com

В репозитории лежит `render.yaml` — blueprint, который создаёт веб-сервис
с постоянным диском под SQLite.

### 1. Репозиторий на GitHub

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/rakovaarbat-boop/text-humanly.git
git push -u origin main
```

`.env`, `.env..txt`, `server/data/` и `server/public/` в репозиторий не попадают
(см. `.gitignore`). Собранный фронтенд Render создаёт сам на этапе сборки.

### 2. Сервис в Render

1. Dashboard → **New** → **Blueprint**.
2. Выберите репозиторий `text-humanly` и ветку `main`.
3. Render прочитает `render.yaml` и создаст сервис:
   - build: `npm ci --include=dev && npm run build`
   - start: `npm start`
   - health check: `/api/health`
   - диск: `/var/data` (1 ГБ), в нём хранится `app.sqlite`
4. Заполните секреты, помеченные `sync: false`:

| Переменная | Где взять |
| --- | --- |
| `GIGACHAT_API_KEY` | Личный кабинет GigaChat |
| `TEXT_RU_API_KEY` | text.ru/api/keys |
| `YANDEX_WORDSTAT_API_KEY`, `YANDEX_WORDSTAT_FOLDER_ID` | Yandex Cloud, роль `search-api.editor` |
| `ADMIN_EMAILS` | ваш email — он получит доступ к админке |

`JWT_SECRET` и `JWT_REFRESH_SECRET` Render сгенерирует сам.

### 3. После первого деплоя

1. Откройте адрес сервиса и зарегистрируйтесь с email из `ADMIN_EMAILS`.
2. Раздел «Админка» → «Пользователи»: выдайте себе Pro или безлимит.
3. Проверьте `/api/health` — должен вернуть `{"ok":true,...}`.

### Важно про данные

- Постоянный диск доступен на платных планах (Starter и выше). На **free**
  плане диск не подключается: SQLite-база и загруженные документы будут
  теряться при каждом деплое и рестарте.
- Один инстанс, без горизонтального масштабирования: SQLite не рассчитан
  на несколько процессов с общим файлом.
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
