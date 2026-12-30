# Hanna Chauvat — photographer portfolio

Mobile-first продающий прототип портфолио фотографа в Париже и Нормандии. Включает три формата съёмки, адаптивную редакционную подачу и форму бронирования с доставкой заявок в Telegram.

## Локальный запуск

Требуется Node.js 20+.

```bash
npm install
cp .env.example .env
npm run dev
```

Сайт и API откроются на `http://localhost:4173`.

Для Telegram создайте новый токен через BotFather. Не используйте токен, который когда-либо отправлялся в чат или попадал в историю репозитория. Заполните `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (по умолчанию `-1003887700261`) и случайный `TELEGRAM_WEBHOOK_SECRET` в локальном `.env`.

## Telegram webhook

Заявки отправляются в chat ID `-1003887700261`. Callback-кнопки поддерживают статусы «Ответила», «Под вопросом» и двухшаговое удаление. Endpoint проверяет заголовок `X-Telegram-Bot-Api-Secret-Token`, chat ID и формат callback data.

После деплоя зарегистрируйте webhook с URL `https://your-domain.example/api/telegram/webhook` и передайте `TELEGRAM_WEBHOOK_SECRET` как `secret_token`. Секреты не коммитьте и не передавайте в URL публичных сервисов.

### Автонастройка webhook (основной режим на опубликованном сайте)

Если заданы `TELEGRAM_BOT_TOKEN` и `TELEGRAM_WEBHOOK_SECRET`, приложение само вызывает Telegram `setWebhook` с `https://<origin текущего запроса>/api/telegram/webhook`, `secret_token` и `allowed_updates=["callback_query"]`. Origin берётся только из URL запроса, который передал serverless-хост (заголовки `Host`/`X-Forwarded-Host` не используются) и обязан быть `https`, с публичным доменным именем, без порта, IP и логина. Первый проверенный origin закрепляется в памяти; если у Telegram уже зарегистрирован webhook на другой origin, приложение его не перезаписывает (ошибка `Webhook already points to another origin`). Явный `APP_PUBLIC_URL` или `TELEGRAM_WEBHOOK_URL` (только https) имеет приоритет, нужен для запуска без запроса (старт Node-сервера) и для переноса webhook на новый домен. Без явного URL и без запроса ничего не отправляется. Вызов идемпотентный: один раз на процесс и при смене URL/секрета/токена, затем каждые 10 минут проверка `getWebhookInfo`. Ошибки повторяются с экспоненциальной задержкой (5 с … 5 мин), заявка при этом не блокируется. Триггеры: `GET /api/health`, `POST /api/booking` и старт Node-сервера (только с явным URL). Публичных endpoint-ов для ручной настройки или опроса нет.

Автонастройка работает только на опубликованном хосте (`CURSOR_APP_ID`) или при `TELEGRAM_AUTO_WEBHOOK=on`, поэтому локальные запуски не перехватывают боевой webhook. `/api/health` показывает `callbacks`, `webhook.{url,urlSource,secretSet,status,configured,lastError,nextRetryAt,pendingUpdates}` и `polling`; секреты и токен не выводятся.

**Требования на стороне пользователя:** (1) приложение опубликовано с видимостью **public** (Telegram не может пройти sign-in приватного приложения); (2) значения `TELEGRAM_BOT_TOKEN` и `TELEGRAM_WEBHOOK_SECRET` сохранены как секреты, привязанные к приложению; (3) приложение переопубликовано после этого изменения.

### Polling (только локально / запасной вариант)

Если токен есть, а `TELEGRAM_WEBHOOK_SECRET` пуст, Node-сервер при старте запускает `getUpdates` (long polling, `callback_query`, offset, дедупликация, `deleteWebhook` при необходимости). На serverless-хосте это не считается надёжным: `/api/health` и `/api/booking` polling больше не запускают, `polling.reliable` всегда `false`. Отключить: `TELEGRAM_POLLING=off`.

## Защита `/api/booking`

Лимит `BOOKING_RATE_LIMIT` (8) заявок за окно `BOOKING_RATE_WINDOW_MS` (10 мин) на клиента; сверх лимита ответ `429` с общим текстом. Адрес клиента берётся справа из `x-forwarded-for` с учётом `TRUSTED_PROXY_HOPS` (одноразовые заголовки вроде `x-real-ip` не используются); значения не-IP игнорируются, запросы без адреса делят отдельный более широкий бакет. Хранилище в памяти ограничено по размеру (вытесняются самые старые записи) и по TTL, на serverless это best effort на каждый инстанс. Повторная одинаковая заявка в течение 10 минут подтверждается тем же `bookingId`, но в Telegram не отправляется. Скрытое поле-ловушка `website` и минимальное время заполнения (`BOOKING_MIN_FILL_MS`, 800 мс) тихо отбрасывают ботов, не мешая людям и скринридерам (поле вне экрана, `tabindex=-1`, `aria-hidden`). Для Node-сервера используется адрес сокета (за прокси лимит общий).

## Проверки и production preview

```bash
npm run lint
npm run typecheck
npm run build
npm run test:ui          # Playwright; поднимает dev server на 4173, если он не запущен
npm run test:telegram    # mock-интеграция Telegram, без сети и секретов
npm run test:server      # после build: HTML без JS, 404, sitemap, страницы услуг
npm run preview
```

Production preview также работает на `http://localhost:4173`.

## Деплой

Подробности: [`docs/deploy.md`](docs/deploy.md).

Текущий публичный URL: `https://paris-photographer.apps.grok.bot`. `hannachauvat.fr` и `www` — NXDOMAIN, это не production.

Внешний Node-хост (Render и аналоги):

```bash
npm ci --include=dev
npm run build            # SITE_ORIGIN задаёт канонический хост sitemap/OG; по умолчанию URL Grok
npm run preview          # NODE_ENV=production tsx server/index.ts, слушает 0.0.0.0:$PORT
```

Нужен Node 24 (Vite 8: `^20.19.0 || >=22.12.0`). `tsx` и `vite` остаются в runtime, они в `devDependencies`. Webhook Telegram: явно `APP_PUBLIC_URL` или `TELEGRAM_WEBHOOK_URL`; **не** брать из `SITE_ORIGIN` и **не** подставлять URL Grok. GitHub Pages не обслуживает форму. Конфиг боевого бота этим PR не меняется.

## Структура сайта

Hero → About (портрет, био, география, факты, публикации) → Cases (4 проекта) → Shoots (accordion Portrait/Wedding/Commercial с горизонтальной лентой примеров) → контакт. Клик по кейсу открывает полноэкранный project viewer в том же окне: URL `#case/<id>` (deep link, кнопка «назад» закрывает), собственный вертикальный скролл, focus trap и возврат фокуса, Escape, prev/next. На десктопе фото собраны в перекрывающийся коллаж, на мобильном — в читаемую ленту. Тексты новых секций лежат в `src/content.ts` (FR/EN/УКР/РУС); имена публикаций, клиентов и кейсов — демонстрационный контент, замените реальными. Фото — AI-генерация для прототипа.

## Локализация

FR, EN, UA, RU. Язык выбирается синхронно до первого рендера: сначала значение `localStorage["hc-lang"]` (ручной выбор), затем первый поддерживаемый язык из `navigator.languages` (fr, uk, ru), иначе EN. Переключатель всегда виден в шапке. Тексты Telegram-сообщений для фотографа остаются русскими, пользовательские данные не переводятся.

## Live-проверка Telegram

Статус: **BLOCKED** — нового токена в окружении нет, старый токен не используется. Mock-тесты (`npm run test:telegram`) покрывают доставку заявки, секрет webhook, статусы, удаление с подтверждением, чужой чат и неверные callback data.

Когда появится новый токен:

```bash
# .env: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, TELEGRAM_CHAT_ID
npm run dev
npm run telegram:smoke -- --webhook-info
```

Скрипт без токена завершается с кодом 2 и сообщением `BLOCKED`, секреты не печатает. Он отправляет заявку «SMOKE TEST» и просит вручную нажать кнопки в Telegram (webhook должен быть зарегистрирован с тем же `secret_token`).

## Основа и дизайн-процесс

Tige работает на существующем стеке портфолио: React, Vite, TypeScript, npm и Node. [di-sukharev/vibe](https://github.com/di-sukharev/vibe) изучен, но не установлен и не запускался в этом репозитории. [Unslop](https://github.com/heydamir/unslop) Дамира Соколовского (`CC BY 4.0`) использован как дизайн-ориентир, без установки плагина или исполнения его скриптов.

## Tige — boutique de fleurs

Lancer `npm ci` puis `npm run dev`. La boutique est à `http://localhost:4173/fleurs`, l’atelier à `http://localhost:4173/adminsssss`. Le portfolio reste à `/`. En mode développement, les commandes de démonstration sont enregistrées mais ne déclenchent ni paiement ni livraison. Pour ouvrir l’atelier, ajouter dans le `.env` local un `SHOP_ADMIN_CREDENTIAL` aléatoire d’au moins 32 caractères. Le chemin de l’atelier n’est pas un mécanisme d’authentification : chaque lecture et mutation d’administration nécessite une session administrateur.

```bash
npx playwright install chromium
npm run test:shop
npm run test:shop:ui
npm run build
```

Le mode statique GitHub Pages reste réservé au portfolio. Pour la boutique, utiliser le serveur Node (`npm run preview` après le build), une origine HTTPS explicite dans `SHOP_PUBLIC_ORIGIN` et un `SHOP_STORE_PATH` privé et persistant. Le stockage actuel est atomique mais prévu pour **un seul processus** ; avant plusieurs réplicas, migrer vers une base partagée et prévoir sauvegardes, règles de conservation et suivi des incidents. La vente est désactivée en production tant qu’aucun mode valide n’est configuré.

- **Stripe.** Renseigner les deux variables `SHOP_STRIPE_*` et configurer le webhook `/api/shop/stripe/webhook` pour les événements `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` et `checkout.session.async_payment_failed`. Le serveur fixe les prix et les quantités, puis vérifie la signature, le montant, la devise et l’identifiant du paiement avant de confirmer la commande. Tester dans le bac à sable Stripe avant d’activer des paiements réels ; les tests du dépôt simulent Stripe.
- **Telegram.** Créer un nouveau jeton pour un bot dédié. Ne jamais réutiliser un secret transmis dans une conversation. Renseigner le bot, le chat, le secret et les IDs opérateurs `SHOP_TELEGRAM_*`. Configurer côté Telegram le webhook `/api/shop/telegram/webhook` avec `secret_token` et `allowed_updates: ["callback_query"]`. L’action confirmée supprime le message Telegram, pas la commande. Les tests simulent l’API du bot et la confirmation de suppression ; aucun webhook réel n’est configuré par la boutique.
- **Rappels e-mail.** Configurer une clé Resend d’envoi (`SHOP_RESEND_API_KEY`) et une adresse expéditrice vérifiée (`SHOP_MAIL_FROM`). Avec ces réglages, un achat n’est pas requis : un client connecté choisit le rappel et, si nécessaire, confirme son e-mail avec un code. Le processus Node exécute la file persistante toutes les 30 secondes. L’heure prévue est 9 h à Paris, deux jours avant la date, ou dès que possible si le rappel est créé plus tard. Aucun envoi après la fin de la date à Paris. Les tentatives reprennent après redémarrage, gardent la même clé Resend pour les résultats incertains et s’arrêtent avant la fin de la fenêtre d’idempotence. Sans configuration, le calendrier `.ics` reste disponible sans envoi. Les tests simulent Resend et l’horloge.
- **Google et Apple.** Déclarer `SHOP_PUBLIC_ORIGIN` avec l’origine exacte, puis enregistrer les callbacks `https://votre-domaine.example/api/shop/oauth/google/callback` et `https://votre-domaine.example/api/shop/oauth/apple/callback` chez les fournisseurs. Google : `SHOP_GOOGLE_CLIENT_ID` et `SHOP_GOOGLE_CLIENT_SECRET` pour un client web. Apple : `SHOP_APPLE_CLIENT_ID` (Services ID) et `SHOP_APPLE_CLIENT_SECRET` (JWT ES256 émis pour ce Services ID ; renouveler avant expiration). Apple nécessite un vrai domaine HTTPS ; pour les adresses relais Apple, enregistrer l’expéditeur dans Apple Private Email Relay. Tige vérifie les jetons signés, relie les tentatives au navigateur et n’associe jamais un compte existant à partir de la seule adresse e-mail : le client doit s’y connecter et confirmer son mot de passe avant l’association. Aucun appel de test aux comptes fournisseurs réels.
- **Abonnements.** Ils enregistrent une intention uniquement, sans échéancier ni facturation récurrente.
- **Bouquets et panier.** Rose poudré est disponible en Classique et Généreux : deux références avec leurs propres tarifs et recettes, qui consomment les mêmes stocks d’ingrédients. Un seul format est présenté pour les autres bouquets. Les compléments choisis sont ajoutés en même temps que le bouquet. Le panier est conservé dans ce navigateur et synchronisé entre ses onglets ; le message de la carte reste dans l’onglet où il a été écrit. Le serveur vérifie les stocks, les recettes et les prix au moment de la commande.
- **Livraison et suivi.** Le destinataire, la date et l’adresse se relisent et se modifient avant le paiement. Le créneau matin/après-midi est une préférence transmise à l’atelier, pas une réservation ni une heure promise. La commande garde les compléments, la carte offerte, la demande de ne pas joindre de prix et, sur demande d’appel, le numéro du destinataire. Ce numéro est réservé à la fiche de commande privée : le site ne déclenche aucun appel. Le suivi affiche les statuts enregistrés, pas une position de coursier. Pas de GPS ou d’application Apple Watch.
- **Photo avant livraison.** Désactivée par défaut en production (`SHOP_PHOTO_REVIEW_ENABLED=1` pour l’activer avec un atelier prêt à opérer). La démo privée permet de vérifier le cycle : l’atelier dépose le JPEG ou PNG d’une commande confirmée, le client le voit dans ses commandes et dispose de 15 minutes pour valider ou demander une retouche. Le client voit si aucun avis n’a été reçu ou si l’atelier n’a pas pu fournir la photo. L’image n’est servie publiquement à aucun moment ; l’expiration n’est jamais une approbation. Prévoir un opérateur, des règles de conservation et un canal d’alerte client avant une mise en service : actuellement la mise à jour est visible dans le compte, sans notification photo par e-mail ou SMS.
- **Démo isolée (Linux).** Après `npm run build`, `SHOP_ISOLATED_DEMO=on` avec `npm run preview` limite le serveur à `127.0.0.2:$PORT`, sans intégration externe. Utiliser une nouvelle valeur d’au moins 32 caractères pour `SHOP_ADMIN_CREDENTIAL` et un `SHOP_STORE_PATH` privé, distinct de tout autre environnement. Le mode de commande est uniquement `demo`. Le portfolio et les routes de réservation/Telegram du portfolio ne sont pas servis dans ce mode.

Le projet Vibe de Dima Sukharev a été installé et vérifié séparément sur la VM de démonstration à la [révision `543199d`](https://github.com/di-sukharev/vibe/commit/543199dad1b55f3ba7c246f1e3e51734cba85623), avec Bun et PostgreSQL. Tige ne l’utilise pas comme dépendance et ne partage ni code, ni moteur d’exécution, ni base. Il conserve la séparation vitrine/API et la configuration serveur explicite dans le dépôt existant. Pour reproduire cet essai, utiliser un dossier frère et un stockage séparé. Si du code est repris, conserver la licence Apache-2.0 et le `NOTICE` d’origine.

La boutique suit les captures fournies du projet [posy sur Behance](https://www.behance.net/gallery/257619855/posy-Flower-Delivery-App-UIUX-Product-Design-3D) pour la structure : accueil compact, prochaine date, navigation en cinq entrées, fiche bouquet, carte, livraison, calendrier et historique. La boutique conserve de [Matale](https://matale.ru/catalog) ses grandes cartes photo, désormais arrondies, et remplace les personnages Posy par une recherche de fleurs et d’occasions et par les collections classique et exotique. Les références ne sont pas redistribuées. Les photos sous licence sont documentées dans [`docs/shop-image-credits.md`](docs/shop-image-credits.md).

La stratégie de livraison reprend trois enjeux du brief sans reprendre ses chiffres : **confiance**, avec le détail du prix avant de payer et une photo privée si l’atelier propose ce service ; **temps**, avec une adresse modifiable et une préférence de créneau clairement distincte d’une confirmation ; **émotion**, avec une carte et des idées de rédaction, sans révéler le prix au destinataire si demandé. En pilote, mesurer le passage du panier à une commande payée, les écarts entre créneaux demandés et confirmés et le délai réel de traitement des photos. Les objectifs chiffrés et la capacité de livraison doivent venir de données d’exploitation, pas du cas d’étude.

La [vitrine de démonstration hébergeable](apps/tige/README.md) se construit avec `npm run build:tige-host` et se publie depuis `apps/tige` uniquement. Elle simule le panier, la commande et le calendrier dans le navigateur, sans exposer l’atelier ni les données du serveur local. La publication du portfolio à la racine reste indépendante.
