# Déploiement

Origine publique actuelle vérifiée : `https://paris-photographer.apps.grok.bot`.
`hannachauvat.fr` et `www.hannachauvat.fr` répondent NXDOMAIN ; ce n’est pas l’URL de production.

## Build et démarrage (hôte Node)

Node 24 (Vite 8 exige `^20.19.0 || >=22.12.0`). `tsx` et `vite` restent nécessaires à l’exécution : ils sont en `devDependencies`.

```bash
npm ci --include=dev
npm run build
npm run preview
```

`preview` lance `NODE_ENV=production tsx server/index.ts` (pas `vite preview`). Le serveur écoute `0.0.0.0:$PORT` (défaut `4173`), sert `dist` et `/api/booking`, `/api/telegram/webhook`, `/api/health`.

Canonique, sitemap, robots, OG : `SITE_ORIGIN` au **build** (défaut : l’URL Grok ci-dessus). Cela ne configure pas Telegram.

Webhook Telegram : définir explicitement `APP_PUBLIC_URL` (origine HTTPS) ou `TELEGRAM_WEBHOOK_URL` (URL complète). Pas de repli sur `SITE_ORIGIN` ni sur l’URL Grok. Sur un hôte générique : `TELEGRAM_AUTO_WEBHOOK=on`, `TELEGRAM_POLLING=off`, plus les secrets `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_CHAT_ID`. Une seule destination webhook par bot.

GitHub Pages n’exécute ni Node ni les fonctions : ce n’est pas l’hôte du formulaire.

## Grok Build Apps

Publier en **public**, conserver `api/booking.ts`, `api/telegram/webhook.ts` et `api/health.ts` à côté du build Vite. Ne pas publier seulement `dist`. Ne pas changer la config du bot de production depuis ce dépôt sans autorisation.
