export interface WhatsAppPhoneNumber {
  id: string;
  verified_name?: string;
  display_phone_number?: string;
}

export function findWhatsAppPhoneNumber(value: unknown, phoneNumberId: string) {
  if (!Array.isArray(value)) throw new Error('Meta returned an invalid WhatsApp phone list.');
  return (
    (value as WhatsAppPhoneNumber[]).find(
      (phone) => phone && typeof phone.id === 'string' && phone.id === phoneNumberId,
    ) || null
  );
}
