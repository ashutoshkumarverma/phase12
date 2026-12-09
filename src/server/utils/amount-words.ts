const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n <= 0) return '';
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const rem = n % 10;
  return rem > 0 ? `${TENS[ten]}-${ONES[rem]}` : TENS[ten];
}

function threeDigitsToWords(n: number): string {
  if (n <= 0) return '';
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

/**
 * Converts integer rupees (0..999,99,99,999+) to Indian numbering system words.
 */
export function integerToIndianWords(num: number): string {
  const safe = Math.floor(Math.abs(num));
  if (!Number.isFinite(safe) || safe === 0) return 'Zero';

  const parts: string[] = [];
  const crores = Math.floor(safe / 10_000_000);
  const afterCrores = safe % 10_000_000;
  const lakhs = Math.floor(afterCrores / 100_000);
  const afterLakhs = afterCrores % 100_000;
  const thousands = Math.floor(afterLakhs / 1000);
  const lastThree = afterLakhs % 1000;

  if (crores > 0) {
    parts.push(`${crores >= 100 ? integerToIndianWords(crores) : twoDigitsToWords(crores)} Crore`);
  }
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  }
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  }
  if (lastThree > 0) {
    parts.push(threeDigitsToWords(lastThree));
  }

  return parts.join(' ').trim();
}

export function formatInrAmountInWords(paise: number): string {
  const safePaise = Math.max(0, Math.round(Number(paise) || 0));
  const rupees = Math.floor(safePaise / 100);
  const remPaise = safePaise % 100;

  const rupeeWords = integerToIndianWords(rupees);
  if (remPaise === 0) {
    return `Rupees ${rupeeWords} Only`;
  }
  return `Rupees ${rupeeWords} and ${twoDigitsToWords(remPaise)} Paise Only`;
}

export function formatInrCurrency(paise: number): string {
  const safePaise = Math.max(0, Math.round(Number(paise) || 0));
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safePaise / 100);
  return `INR ${formatted}`;
}
