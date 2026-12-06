/** Amount in words, Indian system: 125050.5 → "Rupees One Lakh Twenty Five Thousand Fifty and Fifty Paise Only" */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const two = (x: number) => (x < 20 ? ONES[x] : TENS[Math.floor(x / 10)] + (x % 10 ? ' ' + ONES[x % 10] : ''));
const three = (x: number) => (x >= 100 ? ONES[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' + two(x % 100) : '') : two(x));

function say(x: number): string {
  if (!x) return 'Zero';
  let s = '';
  const crore = Math.floor(x / 1e7); x %= 1e7;
  const lakh = Math.floor(x / 1e5); x %= 1e5;
  const thousand = Math.floor(x / 1000); x %= 1000;
  if (crore) s += say(crore) + ' Crore ';
  if (lakh) s += two(lakh) + ' Lakh ';
  if (thousand) s += two(thousand) + ' Thousand ';
  if (x) s += three(x);
  return s.trim();
}

export function amountInWords(n: number): string {
  const rupees = Math.floor(n);
  const paise = Math.round((n - rupees) * 100);
  return 'Rupees ' + say(rupees) + (paise ? ' and ' + two(paise) + ' Paise' : '') + ' Only';
}
