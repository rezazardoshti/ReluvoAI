import { BadRequestException } from '@nestjs/common';

const maxNumber = 9223372036854775807n;

export function validRecordNumber(value: string) {
  return /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= maxNumber;
}

export function cursorNumber(value: unknown) {
  if (value === undefined || value === '' || value === '0') return '0';
  if (typeof value !== 'string' || !validRecordNumber(value))
    throw new BadRequestException('Ungültige Seitenkennung.');
  return value;
}
