export function normalizeCnicDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 13);
}

/**
 * Formats Pakistani CNIC into XXXXX-XXXXXXX-X as the user types.
 */
export function formatCnicInput(raw: string): string {
  const digits = normalizeCnicDigits(raw);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function isValidCnic(cnic: string): boolean {
  return /^\d{5}-\d{7}-\d$/.test(formatCnicInput(cnic));
}

export function maskCnic(cnic?: string): string {
  if (!cnic) return 'CNIC Not Provided';
  const formatted = formatCnicInput(cnic);
  if (!isValidCnic(formatted)) return 'CNIC Provided';
  return `${formatted.slice(0, 5)}-*******-${formatted.slice(14)}`;
}
