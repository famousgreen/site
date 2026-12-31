export type Lang = 'fr' | 'en' | 'uk' | 'ru'
export type ShootType = 'individual' | 'couple' | 'family' | 'reportage'

export const LANGS: Array<{ id: Lang; short: string; name: string }> = [
  { id: 'fr', short: 'FR', name: 'Français' },
  { id: 'en', short: 'EN', name: 'English' },
  { id: 'uk', short: 'UA', name: 'Українська' },
  { id: 'ru', short: 'RU', name: 'Русский' },
]

export const STORAGE_KEY = 'hc-lang'
const isLang = (value: string | null): value is Lang => ['fr', 'en', 'uk', 'ru'].includes(value ?? '')

export function detectLanguage(): Lang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isLang(saved)) return saved
  } catch { /* local storage can be unavailable */ }
  for (const locale of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = String(locale).toLowerCase().split('-')[0]
    if (isLang(code)) return code
  }
  return 'en'
}

export function saveLanguage(lang: Lang) {
  try { window.localStorage.setItem(STORAGE_KEY, lang) } catch { /* no-op */ }
}

export const bookingFields = {
  fr: {
    phoneHint: 'Indicatif du pays puis numéro (7 à 15 chiffres au total).',
    dateFormat: 'JJ/MM/AAAA', dateSeparator: '/',
    dateHint: 'Saisissez 8 chiffres, jour en premier, ou choisissez une date.',
    dateError: 'Saisissez une date valide à partir d’aujourd’hui.',
    datePicker: 'Choisir une date dans le calendrier',
  },
  en: {
    phoneHint: 'Country code followed by your number (7–15 digits total).',
    dateFormat: 'DD/MM/YYYY', dateSeparator: '/',
    dateHint: 'Enter 8 digits, day first, or choose a date.',
    dateError: 'Enter a valid date, today or later.',
    datePicker: 'Choose a date from the calendar',
  },
  uk: {
    phoneHint: 'Код країни, а потім номер (від 7 до 15 цифр загалом).',
    dateFormat: 'ДД.ММ.РРРР', dateSeparator: '.',
    dateHint: 'Введіть 8 цифр, починаючи з дня, або виберіть дату.',
    dateError: 'Введіть дійсну дату: сьогодні або пізніше.',
    datePicker: 'Вибрати дату в календарі',
  },
  ru: {
    phoneHint: 'Код страны, затем номер (от 7 до 15 цифр всего).',
    dateFormat: 'ДД.ММ.ГГГГ', dateSeparator: '.',
    dateHint: 'Введите 8 цифр, начиная с дня, или выберите дату.',
    dateError: 'Введите действительную дату: сегодня или позже.',
    datePicker: 'Выбрать дату в календаре',
  },
} as const

type Package = { duration: string; photos: string; price: string }
type Shoot = { name: string; desc: string; packages: Package[]; cta: string; pageLink: string }

export type Dict = {
  title: string
  description: string
  skip: string
  langLabel: string
  nav: { shoots: string; about: string; blog: string; book: string }
  menu: { open: string; close: string }
  hero: { role: string; place: string; manifest: string; cta: string; alts: [string, string, string, string] }
  shootsLabel: string
  details: string
  shoots: Record<ShootType, Shoot>
  about: { label: string; title: string; lead: string; body: string; cta: string; alt: string }
  cases: { label: string; title: string }
  closing: { title: string; cta: string }
  footer: { rights: string; legal: string; privacy: string }
  modal: {
    eyebrow: string; title: string; subtitle: string; name: string; namePh: string; type: string
    reply: string; date: string; send: string; sending: string; consent: string; privacy: string
    contactPh: { telegram: string; email: string; instagram: string }
    error: string; successEyebrow: string; successTitle: string; back: string; close: string
  }
}

const shoots = {
  fr: {
    individual: { name: 'Individuelle', desc: 'Une promenade photographique naturelle, à Paris ou en Normandie.', packages: [{ duration: '30 min', photos: '15 photos retouchées', price: '115€' }, { duration: '1 heure', photos: '30 photos retouchées', price: '210€' }], cta: 'Réserver cette séance', pageLink: 'Portrait individuel' },
    couple: { name: 'Couple', desc: 'Une histoire à deux, vivante et sans poses forcées.', packages: [{ duration: '30 min', photos: '20 photos retouchées', price: '135€' }, { duration: '1 heure', photos: '40 photos retouchées', price: '255€' }], cta: 'Réserver cette séance', pageLink: 'Séance couple' },
    family: { name: 'Famille', desc: 'Des gestes et des liens tels qu’ils se vivent.', packages: [{ duration: 'À partir de 1 heure', photos: '50 photos retouchées', price: '310€' }], cta: 'Réserver cette séance', pageLink: 'Séance famille' },
    reportage: { name: 'Reportage', desc: 'Événements privés et professionnels, soirées, présentations et moments particuliers.', packages: [{ duration: 'Offre commerciale', photos: 'Sur devis selon l’événement', price: '150€' }], cta: 'Demander une offre', pageLink: 'Reportage photo' },
  },
  en: {
    individual: { name: 'Individual', desc: 'A natural photo walk in Paris or Normandy.', packages: [{ duration: '30 min', photos: '15 retouched photos', price: '115€' }, { duration: '1 hour', photos: '30 retouched photos', price: '210€' }], cta: 'Book this session', pageLink: 'Individual portrait' },
    couple: { name: 'Couple', desc: 'A story for two, alive and unforced.', packages: [{ duration: '30 min', photos: '20 retouched photos', price: '135€' }, { duration: '1 hour', photos: '40 retouched photos', price: '255€' }], cta: 'Book this session', pageLink: 'Couple session' },
    family: { name: 'Family', desc: 'Gestures and connections as they really happen.', packages: [{ duration: 'From 1 hour', photos: '50 retouched photos', price: '310€' }], cta: 'Book this session', pageLink: 'Family session' },
    reportage: { name: 'Event reportage', desc: 'Private and corporate events, parties, presentations and special occasions.', packages: [{ duration: 'Commercial offer', photos: 'Scope defined for the event', price: '150€' }], cta: 'Request an offer', pageLink: 'Event reportage' },
  },
  uk: {
    individual: { name: 'Індивідуальна', desc: 'Природна фотопрогулянка Парижем або Нормандією.', packages: [{ duration: '30 хв', photos: '15 фото в ретуші', price: '115€' }, { duration: '1 година', photos: '30 фото в ретуші', price: '210€' }], cta: 'Забронювати зйомку', pageLink: 'Індивідуальний портрет' },
    couple: { name: 'Парна', desc: 'Жива історія для двох без неприродних поз.', packages: [{ duration: '30 хв', photos: '20 фото в ретуші', price: '135€' }, { duration: '1 година', photos: '40 фото в ретуші', price: '255€' }], cta: 'Забронювати зйомку', pageLink: 'Парна зйомка' },
    family: { name: 'Сімейна', desc: 'Жести та зв’язки такими, якими вони є.', packages: [{ duration: 'Від 1 години', photos: '50 фото в ретуші', price: '310€' }], cta: 'Забронювати зйомку', pageLink: 'Сімейна зйомка' },
    reportage: { name: 'Репортажна зйомка', desc: 'Приватні та корпоративні події, вечірки, презентації й особливі моменти.', packages: [{ duration: 'Комерційна пропозиція', photos: 'Обсяг узгоджується для події', price: '150€' }], cta: 'Запросити пропозицію', pageLink: 'Репортажна зйомка' },
  },
  ru: {
    individual: { name: 'Индивидуальная', desc: 'Естественная фотопрогулка по Парижу или Нормандии.', packages: [{ duration: '30 мин', photos: '15 фото в ретуши', price: '115€' }, { duration: '1 час', photos: '30 фото в ретуши', price: '210€' }], cta: 'Забронировать съёмку', pageLink: 'Индивидуальный портрет' },
    couple: { name: 'Парная', desc: 'Живая история для двоих без неестественных поз.', packages: [{ duration: '30 мин', photos: '20 фото в ретуши', price: '135€' }, { duration: '1 час', photos: '40 фото в ретуши', price: '255€' }], cta: 'Забронировать съёмку', pageLink: 'Парная съёмка' },
    family: { name: 'Семейная', desc: 'Жесты и связь такими, какими они бывают в жизни.', packages: [{ duration: 'От 1 часа', photos: '50 фото в ретуши', price: '310€' }], cta: 'Забронировать съёмку', pageLink: 'Семейная съёмка' },
    reportage: { name: 'Репортажная съёмка', desc: 'Съёмка частных и корпоративных мероприятий, вечеринок, презентаций и особенных событий.', packages: [{ duration: 'Коммерческое предложение', photos: 'Объём согласуется для события', price: '150€' }], cta: 'Запросить предложение', pageLink: 'Репортажная съёмка' },
  },
} satisfies Record<Lang, Record<ShootType, Shoot>>

export const dictionary: Record<Lang, Dict> = {
  fr: {
    title: 'Hanna Chauvat, photographe à Paris et en Normandie', description: 'Portraits individuels, séances de couple et de famille, reportages photo. Découvrez le travail de Hanna Chauvat à Paris et en Normandie.',
    skip: 'Aller au contenu', langLabel: 'Langue', nav: { shoots: 'Séances', about: 'À propos', blog: 'Blog', book: 'Réserver une séance' }, menu: { open: 'Ouvrir le menu', close: 'Fermer le menu' },
    hero: { role: 'Photographe', place: 'Paris · Normandie', manifest: 'Des photos qui vous ramènent aux moments heureux de votre vie.', cta: 'Réserver une séance', alts: ['Portrait éditorial en manteau sombre, Paris', 'Silhouette rouge sous les arches de pierre, Paris', 'Mère et enfant dans la lumière graphique, Paris', 'Couple au coucher du soleil à Paris'] },
    shootsLabel: 'Séances', details: 'Détails', shoots: shoots.fr,
    about: { label: 'À propos', title: 'Hanna, photographe entre Paris et la Normandie.', lead: 'Mon regard s’est construit entre l’Ukraine, Paris et la lumière de Normandie.', body: 'Je photographie les portraits, les couples et les familles avec une direction légère. Nous marchons, parlons et laissons les gestes apparaître. Je cherche des images élégantes mais vivantes, où l’on reconnaît vraiment les personnes.', cta: 'Discuter de votre séance', alt: 'Portrait naturel de Hanna à Paris' },
    cases: { label: 'Histoires', title: 'Lumière, mouvement, proximité.' }, closing: { title: 'Votre histoire mérite des images qui lui ressemblent.', cta: 'Réserver une séance' },
    footer: { rights: '© 2026 Hanna Chauvat', legal: 'Mentions légales', privacy: 'Politique de confidentialité' },
    modal: { eyebrow: 'Réservation', title: 'Parlez-moi de votre séance', subtitle: 'Je réponds en général sous un jour ouvré', name: 'Votre nom', namePh: 'Nom et prénom', type: 'Type de séance', reply: 'Où puis-je vous répondre ?', date: 'Date souhaitée', send: 'Envoyer la demande', sending: 'Envoi…', consent: 'J’ai lu l’information sur le traitement de mes données pour répondre à cette demande.', privacy: 'Politique de confidentialité', error: 'Envoi impossible. Réessayez plus tard.', successEyebrow: 'Demande envoyée', successTitle: 'Je vous contacterai pour discuter des détails', back: 'Retour au site', close: 'Fermer', contactPh: { telegram: '@username', email: 'name@example.com', instagram: '@username' } },
  },
  en: {
    title: 'Hanna Chauvat, photographer in Paris and Normandy', description: 'Portrait, couple, family and event photography by Hanna Chauvat in Paris and Normandy.',
    skip: 'Skip to content', langLabel: 'Language', nav: { shoots: 'Shoots', about: 'About', blog: 'Blog', book: 'Book a shoot' }, menu: { open: 'Open menu', close: 'Close menu' },
    hero: { role: 'Photographer', place: 'Paris · Normandy', manifest: 'Photos that will bring you back to happy moments in your life.', cta: 'Book a shoot', alts: ['Editorial portrait in a dark coat, Paris', 'Red silhouette under stone arches, Paris', 'Mother and child in graphic light, Paris', 'Couple at sunset in Paris'] },
    shootsLabel: 'Shoots', details: 'Details', shoots: shoots.en,
    about: { label: 'About', title: 'Hanna, photographer between Paris and Normandy.', lead: 'My eye was shaped between Ukraine, Paris and the light of Normandy.', body: 'I photograph portraits, couples and families with a light touch of direction. We walk, talk and let gestures appear. I look for elegant but lived-in pictures in which people recognise themselves.', cta: 'Discuss your shoot', alt: 'Natural portrait of Hanna in Paris' },
    cases: { label: 'Stories', title: 'Light, movement, closeness.' }, closing: { title: 'Your story deserves images that feel like you.', cta: 'Book a shoot' },
    footer: { rights: '© 2026 Hanna Chauvat', legal: 'Legal notice', privacy: 'Privacy policy' },
    modal: { eyebrow: 'Booking', title: 'Tell me about your shoot', subtitle: 'I usually reply within one working day', name: 'Your name', namePh: 'Full name', type: 'Shoot type', reply: 'Where should I reply?', date: 'Preferred date', send: 'Send request', sending: 'Sending…', consent: 'I have read how my data is processed to answer this request.', privacy: 'Privacy policy', error: 'Could not send the request. Please try again later.', successEyebrow: 'Request sent', successTitle: 'I will contact you to discuss the details', back: 'Back to the site', close: 'Close', contactPh: { telegram: '@username', email: 'name@example.com', instagram: '@username' } },
  },
  uk: {
    title: 'Hanna Chauvat, фотограф у Парижі та Нормандії', description: 'Портретні, парні, сімейні та репортажні зйомки Hanna Chauvat у Парижі й Нормандії.',
    skip: 'Перейти до вмісту', langLabel: 'Мова', nav: { shoots: 'Зйомки', about: 'Про мене', blog: 'Блог', book: 'Забронювати зйомку' }, menu: { open: 'Відкрити меню', close: 'Закрити меню' },
    hero: { role: 'Фотограф', place: 'Париж · Нормандія', manifest: 'Фотографії, що повертають вас до щасливих моментів життя.', cta: 'Забронювати зйомку', alts: ['Editorial-портрет у темному пальті, Париж', 'Червоний силует під кам’яними арками, Париж', 'Мати й дитина у графічному світлі, Париж', 'Пара на заході сонця в Парижі'] },
    shootsLabel: 'Зйомки', details: 'Деталі', shoots: shoots.uk,
    about: { label: 'Про мене', title: 'Hanna, фотограф між Парижем і Нормандією.', lead: 'Мій погляд сформувався між Україною, Парижем і світлом Нормандії.', body: 'Я фотографую портрети, пари та сім’ї з легкою режисурою. Ми гуляємо, говоримо й дозволяємо жестам з’явитися природно. Я шукаю елегантні, але живі кадри, в яких люди впізнають себе.', cta: 'Обговорити зйомку', alt: 'Природний портрет Hanna у Парижі' },
    cases: { label: 'Історії', title: 'Світло, рух, близькість.' }, closing: { title: 'Ваша історія заслуговує на щирі фотографії.', cta: 'Забронювати зйомку' },
    footer: { rights: '© 2026 Hanna Chauvat', legal: 'Юридична інформація', privacy: 'Політика конфіденційності' },
    modal: { eyebrow: 'Бронювання', title: 'Розкажіть про вашу зйомку', subtitle: 'Зазвичай відповідаю протягом одного робочого дня', name: 'Ваше ім’я', namePh: 'Ім’я та прізвище', type: 'Тип зйомки', reply: 'Де вам зручно отримати відповідь?', date: 'Бажана дата', send: 'Надіслати заявку', sending: 'Надсилаю…', consent: 'Я прочитав(-ла), як мої дані обробляються для відповіді на цю заявку.', privacy: 'Політика конфіденційності', error: 'Не вдалося надіслати заявку. Спробуйте пізніше.', successEyebrow: 'Заявку надіслано', successTitle: 'Я зв’яжуся з вами, щоб обговорити деталі', back: 'Повернутися на сайт', close: 'Закрити', contactPh: { telegram: '@username', email: 'name@example.com', instagram: '@username' } },
  },
  ru: {
    title: 'Hanna Chauvat, фотограф в Париже и Нормандии', description: 'Портретные, парные, семейные и репортажные съёмки Hanna Chauvat в Париже и Нормандии.',
    skip: 'Перейти к содержимому', langLabel: 'Язык', nav: { shoots: 'Съёмки', about: 'Обо мне', blog: 'Блог', book: 'Забронировать съёмку' }, menu: { open: 'Открыть меню', close: 'Закрыть меню' },
    hero: { role: 'Фотограф', place: 'Париж · Нормандия', manifest: 'Фотографии, которые возвращают вас к счастливым моментам жизни.', cta: 'Забронировать съёмку', alts: ['Editorial-портрет в тёмном пальто, Париж', 'Красный силуэт под каменными арками, Париж', 'Мама и ребёнок в графичном свете, Париж', 'Пара на закате в Париже'] },
    shootsLabel: 'Съёмки', details: 'Детали', shoots: shoots.ru,
    about: { label: 'Обо мне', title: 'Hanna, фотограф между Парижем и Нормандией.', lead: 'Мой взгляд сформировался между Украиной, Парижем и светом Нормандии.', body: 'Я снимаю портреты, пары и семьи с лёгкой режиссурой. Мы гуляем, разговариваем и позволяем жестам появляться естественно. Я ищу элегантные, но живые кадры, в которых люди узнают себя.', cta: 'Обсудить съёмку', alt: 'Естественный портрет Hanna в Париже' },
    cases: { label: 'Истории', title: 'Свет, движение, близость.' }, closing: { title: 'Ваша история заслуживает честных фотографий.', cta: 'Забронировать съёмку' },
    footer: { rights: '© 2026 Hanna Chauvat', legal: 'Юридическая информация', privacy: 'Политика конфиденциальности' },
    modal: { eyebrow: 'Бронирование', title: 'Расскажите о вашей съёмке', subtitle: 'Обычно отвечаю в течение одного рабочего дня', name: 'Ваше имя', namePh: 'Имя и фамилия', type: 'Тип съёмки', reply: 'Где вам удобно получить ответ?', date: 'Желаемая дата', send: 'Отправить заявку', sending: 'Отправляю…', consent: 'Я прочитал(-а), как мои данные обрабатываются для ответа на эту заявку.', privacy: 'Политика конфиденциальности', error: 'Не удалось отправить заявку. Попробуйте позже.', successEyebrow: 'Заявка отправлена', successTitle: 'Я свяжусь с вами, чтобы обсудить детали', back: 'Вернуться на сайт', close: 'Закрыть', contactPh: { telegram: '@username', email: 'name@example.com', instagram: '@username' } },
  },
}
