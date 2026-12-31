/**
 * Spanish copy for values the engine and the database keep in English.
 * Translating on display also covers rows saved by earlier versions.
 */
const REASONS: Record<string, string> = {
  'Manual Quarantine': 'Cuarentena manual',
  'High suspicious score': 'Puntuación de riesgo muy alta',
  'Suspicious content': 'Contenido sospechoso',
  'High Risk Number': 'Número de alto riesgo',
  'Suspicious Number': 'Número sospechoso',
  'High Risk number in body': 'Número de alto riesgo en el texto',
  'Suspicious number in body': 'Número sospechoso en el texto',
  'High Risk Country': 'País de alto riesgo',
  'Premium Rate Number': 'Número de tarificación especial',
  'Web-Reported Spam': 'Número denunciado como spam',
  'Known Scam Number': 'Número de estafa conocido',
  'Standard Number': 'Número estándar',
  Shortcode: 'Número corto',
  'Contact whitelist': 'Contacto de confianza',
  'Dangerous message from contact': 'Mensaje peligroso de un contacto',
  'Verification code': 'Código de verificación',
  'Passed security checks': 'Sin indicios de riesgo',
  'Analysis error - Safe fallback': 'Error en el análisis',
  'Suspicious URL': 'Enlace sospechoso',
  'Suspicious Pattern': 'Patrón sospechoso',
  'URL Shortener': 'Enlace acortado',
};

const THREAT_LEVELS: Record<string, string> = {
  safe: 'Seguro',
  suspicious: 'Sospechoso',
  malicious: 'Malicioso',
};

const SPAM_TYPES: Record<string, string> = {
  scam: 'Estafa',
  phishing: 'Phishing',
  commercial: 'Comercial',
  spam: 'Spam',
};

const COUNTRIES: Record<string, string> = {
  'Spain (Local)': 'España (local)',
  'Ivory Coast': 'Costa de Marfil',
  Tunisia: 'Túnez',
  Morocco: 'Marruecos',
  'Russia/Kazakhstan': 'Rusia/Kazajistán',
  'UK Personal Number (Scam prone)': 'Número personal de Reino Unido (riesgo de estafa)',
  Satellite: 'Satélite',
};

const SPAM_DATABASE_PREFIX = 'Spam database: ';

export const threatLevelLabel = (level: string): string => THREAT_LEVELS[level] ?? level;
export const spamTypeLabel = (type: string): string => SPAM_TYPES[type] ?? type;
export const countryLabel = (country: string): string => COUNTRIES[country] ?? country;

export const reasonLabel = (reason: string): string =>
  reason?.startsWith(SPAM_DATABASE_PREFIX)
    ? `Número en la lista negra: ${spamTypeLabel(reason.slice(SPAM_DATABASE_PREFIX.length))}`
    : REASONS[reason] ?? reason;

/** `count` followed by the noun phrase that agrees with it. */
export const withCount = (count: number, singular: string, plural: string): string =>
  `${count} ${count === 1 ? singular : plural}`;
