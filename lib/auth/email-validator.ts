/**
 * Email validation and Disposable/Temporary Domain Guard.
 * Blocks bot registrations, disposable email inboxes (10minutemail, temp-mail, etc.),
 * and keyboard-smashing gibberish (e.g., hsjdjf.com, jshshd).
 */

// 1. Known Disposable / Temporary Mail Services (Burner Emails)
const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '20minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempmail.net',
  'tempail.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamail.biz',
  'guerrillamailblock.com',
  'grr.la',
  'sharklasers.com',
  'pokemail.net',
  'spam4.me',
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'throwawaymail.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'cool.fr.nf',
  'jetable.org',
  'trashmail.com',
  'trashmail.net',
  'trashmail.me',
  'mytrashmail.com',
  'dispostable.com',
  'getnada.com',
  'nada.ltd',
  'inboxkitten.com',
  'burnermail.io',
  'mohmal.com',
  'mohmal.im',
  'mohmal.in',
  'crazymailing.com',
  'maildrop.cc',
  'getairmail.com',
  'disposablemail.com',
  'mytemp.email',
  'generator.email',
  'emailondeck.com',
  'dropmail.me',
  'minuteinbox.com',
  'fakemailgenerator.com',
  'fakemail.net',
  'mailcatch.com',
  'tempinbox.com',
  'tmail.ws',
  'zillamail.com',
  'binkmail.com',
  'safetymail.info',
  'spambog.com',
  'inboxbear.com',
  'throwaway.email',
  'yapped.net',
  'mailnesia.com',
  'meltmail.com',
  'emailfake.com',
  'test.com',
  'example.com',
]);

// 2. Recognized Trusted Global & Regional Mail Providers (including Azerbaijani providers)
const TRUSTED_DOMAINS = new Set<string>([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'outlook.az',
  'hotmail.co.uk',
  'icloud.com',
  'me.com',
  'mac.com',
  'yahoo.com',
  'yahoo.co.uk',
  'yahoo.fr',
  'ymail.com',
  'mail.ru',
  'inbox.ru',
  'bk.ru',
  'list.ru',
  'yandex.com',
  'yandex.ru',
  'ya.ru',
  'yandex.az',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'web.de',
  't-online.de',
  'aol.com',
  'amail.az',
  'mail.az',
  'box.az',
  'azercell.com',
  'bakcell.com',
]);

// 3. Typo domains targeting major providers
const TYPO_DOMAINS = new Set<string>([
  'gmai.com',
  'gamil.com',
  'gmial.com',
  'gmaill.com',
  'hotmial.com',
  'outlok.com',
  'outlock.com',
  'yaho.com',
  'yhaoo.com',
  'icoud.com',
]);

export interface EmailValidationResult {
  isValid: boolean;
  error?: string;
}

/**
 * Checks if a string looks like pure keyboard smashing (e.g. hsjdjf, jshshd, asdfgh)
 */
function isGibberish(text: string): boolean {
  if (!text || text.length < 4) return false;

  // 1. 5 or more consecutive consonants (no vowels) e.g., "hsjdjf", "jshshd", "zxcvbn"
  if (/[bcdfghjklmnpqrstvwxyz]{5,}/i.test(text)) {
    return true;
  }

  // 2. No vowels at all in a string >= 4 chars (e.g., "hsjd", "qwrty")
  if (!/[aeiouyəıöü]/i.test(text) && !/\d/.test(text)) {
    return true;
  }

  // 3. 3 or more identical characters in a row (e.g. "aaaa", "zzzz")
  if (/(.)\1{3,}/i.test(text)) {
    return true;
  }

  return false;
}

const EMAIL_ERRORS: Record<string, {
  empty: string;
  format: string;
  disposable: string;
  typo: string;
  invalidUser: string;
  invalidDomain: string;
  invalidTld: string;
}> = {
  az: {
    empty: 'E-poçt ünvanını daxil edin.',
    format: 'Düzgün e-poçt formatı daxil edin (məs: ad@example.com).',
    disposable: 'Müvəqqəti (birdəfəlik) e-poçt ünvanlarına icazə verilmir. Zəhmət olmasa daimi e-poçt daxil edin.',
    typo: 'E-poçt domenində səhv aşkar edildi. Zəhmət olmasa düzgün ünvan daxil edin.',
    invalidUser: 'Etibarsız e-poçt adı daxil edilib. Zəhmət olmasa real e-poçt ünvanınızı daxil edin.',
    invalidDomain: 'Etibarsız e-poçt domeni aşkar edildi. Zəhmət olmasa real e-poçt daxil edin.',
    invalidTld: 'Düzgün e-poçt uzantısı daxil edin (məs: .com, .az).',
  },
  en: {
    empty: 'Please enter your email address.',
    format: 'Please enter a valid email address (e.g. name@example.com).',
    disposable: 'Temporary or disposable email addresses are not allowed. Please use a permanent email.',
    typo: 'A typo was detected in your email domain. Please check and try again.',
    invalidUser: 'Please enter a valid email address.',
    invalidDomain: 'Please enter a valid email domain.',
    invalidTld: 'Please enter a valid email extension (e.g. .com).',
  },
  tr: {
    empty: 'Lütfen e-posta adresinizi girin.',
    format: 'Geçerli bir e-posta formatı girin (örn. ad@example.com).',
    disposable: 'Tek kullanımlık geçici e-posta adreslerine izin verilmiyor. Lütfen kalıcı bir e-posta girin.',
    typo: 'E-posta alan adında yazım hatası tespit edildi. Lütfen kontrol edin.',
    invalidUser: 'Geçersiz e-posta adı. Lütfen gerçek e-posta adresinizi girin.',
    invalidDomain: 'Geçersiz e-posta alan adı. Lütfen gerçek bir e-posta girin.',
    invalidTld: 'Geçerli bir e-posta uzantısı girin (örn. .com).',
  },
  ru: {
    empty: 'Введите адрес электронной почты.',
    format: 'Введите корректный email (например, name@example.com).',
    disposable: 'Временные (одноразовые) email-адреса не допускаются. Используйте постоянную почту.',
    typo: 'Обнаружена опечатка в домене email. Проверьте адрес.',
    invalidUser: 'Укажите действительный адрес электронной почты.',
    invalidDomain: 'Укажите действительный домен электронной почты.',
    invalidTld: 'Укажите корректное расширение домена (например, .com).',
  },
  es: {
    empty: 'Introduce tu correo electrónico.',
    format: 'Introduce un correo válido (ej. nombre@example.com).',
    disposable: 'No se permiten correos temporales. Usa una dirección permanente.',
    typo: 'Se detectó un error en el dominio del correo.',
    invalidUser: 'Introduce un nombre de correo válido.',
    invalidDomain: 'Introduce un dominio de correo válido.',
    invalidTld: 'Introduce una extensión de correo válida (ej. .com).',
  },
  de: {
    empty: 'Bitte gib deine E-Mail-Adresse ein.',
    format: 'Bitte gib eine gültige E-Mail-Adresse ein (z. B. name@example.com).',
    disposable: 'Wegwerf-E-Mail-Adressen sind nicht erlaubt. Bitte nutze eine dauerhafte E-Mail.',
    typo: 'Tippfehler in der E-Mail-Domain erkannt. Bitte überprüfen.',
    invalidUser: 'Bitte gib eine gültige E-Mail-Adresse ein.',
    invalidDomain: 'Bitte gib eine gültige E-Mail-Domain ein.',
    invalidTld: 'Bitte gib eine gültige Domain-Endung ein (z. B. .com).',
  },
  fr: {
    empty: 'Veuillez saisir votre adresse e-mail.',
    format: 'Veuillez saisir une adresse e-mail valide (ex. nom@example.com).',
    disposable: 'Les adresses e-mail jetables ne sont pas autorisées. Utilisez une adresse permanente.',
    typo: 'Faute de frappe détectée dans le domaine de l’e-mail.',
    invalidUser: 'Veuillez saisir une adresse e-mail valide.',
    invalidDomain: 'Veuillez saisir un domaine e-mail valide.',
    invalidTld: 'Veuillez saisir une extension valide (ex. .com).',
  },
  it: {
    empty: 'Inserisci il tuo indirizzo email.',
    format: 'Inserisci un indirizzo email valido (es. nome@example.com).',
    disposable: 'Gli indirizzi email temporanei non sono consentiti.',
    typo: 'Rilevato un errore nel dominio email.',
    invalidUser: 'Inserisci un indirizzo email valido.',
    invalidDomain: 'Inserisci un dominio email valido.',
    invalidTld: 'Inserisci un’estensione email valida (es. .com).',
  },
  pt: {
    empty: 'Digite seu endereço de e-mail.',
    format: 'Digite um e-mail válido (ex. nome@example.com).',
    disposable: 'E-mails temporários não são permitidos. Use um e-mail permanente.',
    typo: 'Erro detectado no domínio do e-mail.',
    invalidUser: 'Digite um endereço de e-mail válido.',
    invalidDomain: 'Digite um domínio de e-mail válido.',
    invalidTld: 'Digite uma extensão válida (ex. .com).',
  },
  pl: {
    empty: 'Wpisz adres e-mail.',
    format: 'Wpisz poprawny adres e-mail (np. nazwa@example.com).',
    disposable: 'Tymczasowe adresy e-mail są niedozwolone. Użyj stałego adresu.',
    typo: 'Wykryto literówkę w domenie e-mail.',
    invalidUser: 'Wpisz prawdziwy adres e-mail.',
    invalidDomain: 'Wpisz poprawną domenę e-mail.',
    invalidTld: 'Wpisz poprawne rozszerzenie domeny (np. .com).',
  },
  cs: {
    empty: 'Zadejte e-mailovou adresu.',
    format: 'Zadejte platný e-mail (např. jmeno@example.com).',
    disposable: 'Dočasné e-mailové adresy nejsou povoleny.',
    typo: 'V doméně e-mailu byla zjištěna chyba.',
    invalidUser: 'Zadejte platnou e-mailovou adresu.',
    invalidDomain: 'Zadejte platnou doménu e-mailu.',
    invalidTld: 'Zadejte platnou koncovku domény (např. .com).',
  },
  hu: {
    empty: 'Add meg az e-mail címed.',
    format: 'Érvényes e-mail címet adj meg (pl. nev@example.com).',
    disposable: 'Eldobható e-mail címek nem engedélyezettek.',
    typo: 'Elírás található az e-mail domainben.',
    invalidUser: 'Adj meg érvényes e-mail címet.',
    invalidDomain: 'Adj meg érvényes e-mail domaint.',
    invalidTld: 'Adj meg érvényes végződést (pl. .com).',
  },
  uk: {
    empty: 'Введіть адресу електронної пошти.',
    format: 'Введіть коректний email (наприклад, name@example.com).',
    disposable: 'Тимчасові email-адреси заборонені. Використовуйте постійну пошту.',
    typo: 'Виявлено помилку в домені email.',
    invalidUser: 'Введіть дійсну адресу електронної пошти.',
    invalidDomain: 'Введіть дійсний домен електронної пошти.',
    invalidTld: 'Введіть коректне розширення (наприклад, .com).',
  },
};

export function validateRegistrationEmail(rawEmail: string, lang: string = 'en'): EmailValidationResult {
  const email = (rawEmail || '').trim().toLowerCase();
  const msg = EMAIL_ERRORS[lang] || EMAIL_ERRORS.en;

  if (!email) {
    return { isValid: false, error: msg.empty };
  }

  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  if (!emailRegex.test(email)) {
    return { isValid: false, error: msg.format };
  }

  const parts = email.split('@');
  if (parts.length !== 2) {
    return { isValid: false, error: msg.format };
  }

  const [username, domain] = parts;
  const domainParts = domain.split('.');
  const domainName = domainParts[0];
  const tld = domainParts.slice(1).join('.');

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return { isValid: false, error: msg.disposable };
  }

  if (TYPO_DOMAINS.has(domain)) {
    return { isValid: false, error: msg.typo };
  }

  if (TRUSTED_DOMAINS.has(domain)) {
    if (isGibberish(username)) {
      return { isValid: false, error: msg.invalidUser };
    }
    return { isValid: true };
  }

  if (isGibberish(domainName)) {
    return { isValid: false, error: msg.invalidDomain };
  }

  if (isGibberish(username)) {
    return { isValid: false, error: msg.invalidUser };
  }

  if (!tld || tld.length < 2 || !/^[a-z.]+$/.test(tld)) {
    return { isValid: false, error: msg.invalidTld };
  }

  return { isValid: true };
}
