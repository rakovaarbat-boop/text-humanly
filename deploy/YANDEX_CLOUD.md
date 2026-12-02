# Деплой на Yandex Cloud

Приложение — один Node.js-процесс, который отдаёт и API, и собранный фронтенд.
База — SQLite-файл, поэтому нужен **постоянный диск**. В Yandex Cloud это
означает виртуальную машину (Compute Cloud) с Docker: у Serverless Containers
постоянного диска нет, а SQLite на эфемерной файловой системе теряет данные
при каждом перезапуске.

## Архитектура

```
Интернет → Caddy (443/80, HTTPS Let's Encrypt, seorewriter.ru) → app:3000 (Node + SQLite)
                                                                  └── том /data (app.sqlite)
```

Caddy и приложение запускаются через `docker compose` на одной ВМ.
Наружу открыты только 80 и 443, порт приложения доступен лишь внутри
docker-сети.

## Что понадобится

- Аккаунт Yandex Cloud с привязанной российской банковской картой.
- Домен **seorewriter.ru** — зарегистрирован, DNS настраивается у регистратора.
  Без домена Caddy не сможет выпустить сертификат Let's Encrypt.
- SSH-ключ для доступа к ВМ (можно сгенерировать при создании ВМ в консоли).

## Шаг 1. Каталог и группа безопасности

1. В консоли Yandex Cloud создайте каталог, например `text-humanly`.
2. **VPC → Группы безопасности → Создать**. Правила входящего трафика:

| Порт | Источник | Зачем |
| --- | --- | --- |
| 22 | ваш IP (или `0.0.0.0/0`, если IP плавающий) | SSH |
| 80 | `0.0.0.0/0` | проверка домена и редирект на HTTPS |
| 443 | `0.0.0.0/0` | HTTPS |

Исходящий трафик — разрешить всё (по умолчанию так и есть).

## Шаг 2. Статический публичный IP

**VPC → IP-адреса → Зарезервировать статический адрес** в зоне `ru-central1-a`.
Эфемерный IP менять нельзя: DNS-запись сломается после перезапуска ВМ.

## Шаг 3. Виртуальная машина

**Compute Cloud → Создать ВМ**:

| Параметр | Значение |
| --- | --- |
| Зона | `ru-central1-a` |
| Образ | Ubuntu 24.04 LTS |
| Платформа | Intel Ice Lake, `2 vCPU` с долей 20 % (burstable) |
| RAM | 2 ГБ |
| Диск | SSD 20 ГБ |
| Публичный IP | созданный на шаге 2 |
| Группа безопасности | из шага 1 |
| Cloud-init | содержимое `deploy/cloud-init.yaml` (необязательно) |

Cloud-init сам поставит Docker, Compose и git. Если поле не заполняли —
установите вручную после входа по SSH:

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2 git
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
# перелогиньтесь, чтобы применилась группа docker
exit
```

## Шаг 4. DNS

У регистратора домена `seorewriter.ru` создайте записи, указывающие на
статический IP из шага 2 (в примерах — `81.26.187.115`):

```
A      @      81.26.187.115
A      www    81.26.187.115   (необязательно)
```

Если регистратор не предоставляет собственные DNS-серверы, сначала укажите
NS-серверы (например, `ns1.yandexcloud.net` / `ns2.yandexcloud.net`) или
переведите домен на бесплатные DNS регистратора — без делегирования зоны
A-записи не начнут работать.

Проверьте, что запись разошлась и домен резолвится:

```bash
nslookup seorewriter.ru
```

Должен вернуться ваш IP. Пока в ответе `NXDOMAIN` или пусто — зона ещё не
делегирована, ждать сертификат Let's Encrypt бессмысленно.

Подробный порядок переезда со временного адреса `sslip.io` — в
[`deploy/DOMAIN_MIGRATION.md`](DOMAIN_MIGRATION.md).

## Шаг 5. Код и переменные окружения

```bash
ssh <ваш-пользователь>@<IP>

sudo mkdir -p /opt/text-humanly && sudo chown "$USER:$USER" /opt/text-humanly
git clone https://github.com/rakovaarbat-boop/text-humanly.git /opt/text-humanly
cd /opt/text-humanly

cp .env.example .env
nano .env
```

Заполните `.env`:

```dotenv
NODE_ENV=production
PUBLIC_BASE_URL=https://seorewriter.ru
DOMAIN=seorewriter.ru

# Секреты подписи токенов — сгенерируйте два разных значения:
#   openssl rand -hex 32
JWT_SECRET=<64 hex-символа>
JWT_REFRESH_SECRET=<другие 64 hex-символа>

TEXT_RU_API_KEY=...
GIGACHAT_API_KEY=...
YANDEX_WORDSTAT_API_KEY=...
YANDEX_WORDSTAT_FOLDER_ID=...
ADMIN_EMAILS=ваш@email.ru

DEMO_BILLING=false
```

`.env` в `.gitignore` — в репозиторий он не попадает.

## Шаг 6. Запуск

```bash
cd /opt/text-humanly
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

Первый запуск собирает фронтенд внутри Docker (1–3 минуты). Дождитесь в логах
строки `server started`, затем проверьте:

```bash
curl https://seorewriter.ru/api/health
# {"ok":true,"env":"production","db":"sqlite","llm":"gigachat",...}
```

Если сертификат не выпустился, посмотрите логи Caddy:

```bash
docker compose logs -f caddy
```

Типичная причина — A-запись ещё не разошлась или закрыт порт 80.

## Переезд со временного адреса sslip.io

Пока домен не был настроен, приложение открывалось по адресу вида
`https://81-26-187-115.sslip.io`. Такой адрес работает, но у части
пользователей не открывается: корпоративные фильтры, антивирусные прокси и
блокировщики относят `sslip.io` к сервисам динамического DNS.

Переезд на `seorewriter.ru` — это две правки в `.env` и перезапуск:

```bash
cd /opt/text-humanly
nano .env      # PUBLIC_BASE_URL=https://seorewriter.ru, DOMAIN=seorewriter.ru
docker compose up -d
```

Caddy увидит новый `DOMAIN`, выпустит сертификат и начнёт отвечать по домену.
Старый адрес `sslip.io` после этого перестанет открываться — это ожидаемо.
Пошаговая инструкция с проверками и откатом: [`DOMAIN_MIGRATION.md`](DOMAIN_MIGRATION.md).

## Обновление версии

```bash
cd /opt/text-humanly
git pull
docker compose up -d --build
```

Данные в томе `app-data` при пересборке не трогаются.

## Бэкапы

`deploy/backup.sh` делает консистентную копию SQLite, сжимает её и хранит
7 дней локально. Ежедневный запуск через cron:

```bash
crontab -e
# добавьте строку:
15 3 * * * cd /opt/text-humanly && bash deploy/backup.sh >> /var/log/text-humanly-backup.log 2>&1
```

Копии складываются в `/opt/text-humanly/backups`. Для хранения вне ВМ
создайте бакет в **Object Storage**, установите `awscli` и добавьте в `.env`:

```dotenv
S3_BUCKET=имя-бакета
```

Скрипт сам выгрузит архив в `s3://<бакет>/text-humanly/`.

## Восстановление из бэкапа

```bash
cd /opt/text-humanly
docker compose stop app
gunzip -c backups/app-20261127T031500Z.sqlite.gz > /tmp/restore.sqlite
docker compose cp /tmp/restore.sqlite app:/data/app.sqlite
docker compose start app
```

Перед восстановлением полезно сохранить текущую базу: `bash deploy/backup.sh`.

## Ориентир по стоимости

При тарифе burstable `2 vCPU × 20 %`, 2 ГБ RAM, 20 ГБ SSD и статическом IP —
примерно **800–1200 ₽ в месяц** (проверьте актуальные цены в калькуляторе
Yandex Cloud). Оплата с российской карты, счёт и акты — в консоли.

## Ограничения

- **Один экземпляр.** SQLite не рассчитан на несколько процессов с общим
  файлом, поэтому `docker compose up --scale app=2` делать нельзя.
- **Резервная копия — обязательна.** Диск ВМ не является бэкапом: снимок
  диска можно делать средствами Compute Cloud, но проще ежедневный дамп.
- **Рост нагрузки.** Когда одного инстанса станет мало, следующий шаг —
  Managed Service for PostgreSQL + Serverless Containers или несколько ВМ
  за Application Load Balancer. Для MVP это не требуется.
