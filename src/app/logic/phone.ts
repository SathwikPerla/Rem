/** An Indian mobile number as the server accepts it: 10 digits starting 6-9, with an optional 91 or 0 in front. */
export const mobileDigits = (input: string): string | null => {
  const m = input.replace(/\D/g, '').match(/^(?:91|0)?([6-9]\d{9})$/);
  return m ? m[1] : null;
};
export const telHref = (tenDigits: string) => `tel:+91${tenDigits}`;
export const groupPhone = (tenDigits: string) => `${tenDigits.slice(0, 5)} ${tenDigits.slice(5)}`;
