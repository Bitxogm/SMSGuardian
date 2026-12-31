const SPANISH_NATIONAL = /^[6-9]\d{8}$/;

/** Removes the separators people type in a phone number. Keep in sync with `SQL_STRIPPED_PHONE`. */
export const stripPhone = (phoneNumber: string): string => phoneNumber.replace(/[\s\-().]/g, '');

/** SQL counterpart of `stripPhone` for the `phone_number` column, so rows saved with separators match. */
export const SQL_STRIPPED_PHONE = [' ', '-', '(', ')', '.'].reduce(
  (expression, separator) => `REPLACE(${expression}, '${separator}', '')`,
  'phone_number'
);

/**
 * Every way the same number may have been written: 612345678, +34612345678, 0034612345678, 34612345678.
 * Other countries only vary between + and 00. Sender names (e.g. "Kraken") have a single form.
 */
export const phoneVariants = (phoneNumber: string): string[] => {
  const stripped = stripPhone(phoneNumber);
  const international = stripped.replace(/^00(?=\d)/, '+');
  const national = international.replace(/^\+?34(?=[6-9]\d{8}$)/, '');

  if (SPANISH_NATIONAL.test(national)) {
    return [national, `+34${national}`, `0034${national}`, `34${national}`];
  }
  return international.startsWith('+') ? [international, `00${international.slice(1)}`] : [stripped];
};
