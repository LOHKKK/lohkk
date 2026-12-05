# Orbit Messenger 3.0

## Новые возможности
- Регистрация и вход по уникальному имени и паролю.
- Хеширование паролей через Node.js scrypt.
- Личные чаты между аккаунтами.
- Добавление контактов по имени пользователя.
- История личных и общего чата.
- Отправка изображений и документов до 10 МБ.
- Реакции на сообщения.
- Уведомления браузера для новых личных сообщений (после разрешения браузера).
- Сохранённые темы и настройки интерфейса.

## Локальный запуск на Windows
1. Распакуй архив в отдельную папку.
2. Открой эту папку в Проводнике.
3. Нажми на адресную строку, введи `cmd` и нажми Enter.
4. Выполни `npm install`.
5. Выполни `npm start`.
6. Открой `http://localhost:3000`.

## Тестирование с другом
Для двух разных аккаунтов открой сайт в обычном и приватном окне браузера или на двух устройствах. Каждый создаёт свой аккаунт, затем один добавляет другого по точному имени пользователя. Для теста через интернет можно временно использовать Cloudflare Tunnel, пока оба окна сервера и туннеля открыты.

## Перенос на Render (чтобы не быть хостом)
1. Создай приватный GitHub-репозиторий и загрузи в него содержимое папки.
2. На Render выбери New → Blueprint и подключи репозиторий.
3. Render прочитает `render.yaml` и создаст сервис с постоянным диском.
4. После развёртывания открой выданный HTTPS-адрес. Компьютер-хост больше не нужен.
5. Постоянный диск Render платный. Проверь актуальные тарифы и ограничения перед созданием.

## Важно о текущей версии
- Это ранняя версия мессенджера, а не готовый защищённый продукт.
- Используй уникальный пароль, не совпадающий с паролями от других аккаунтов.
- Файлы доступны по непредсказуемым URL, но вложения не зашифрованы сквозным шифрованием.
- Сессия хранится в подписанной HttpOnly cookie.
- Данные JSON рассчитаны на небольшой тестовый проект; для большой аудитории лучше перейти на PostgreSQL и объектное хранилище.
- Перед публичным запуском настрой домен, резервное копирование, лимиты запросов, защиту от спама, проверку загрузок и политику хранения данных.


## Orbit 6.0
- Personalizable themes: dark, light, Christmas, aurora, ocean, lavender and rose.
- Profile avatar upload.
- Experimental end-to-end encryption for direct text messages using Web Crypto (ECDH P-256 + HKDF + AES-GCM). Keys are created per browser/device.
- One-to-one audio calls using WebRTC (DTLS-SRTP media encryption); microphone permission and HTTPS are required.

Security limitations: this is an experimental prototype, not an independently audited secure messenger. Public keys are not verified out-of-band, private keys are stored in browser localStorage, general-room messages and uploaded files are not end-to-end encrypted, and calls may require TURN relay configuration on restrictive networks. Do not use it for sensitive communications until a security review and key verification are implemented.
