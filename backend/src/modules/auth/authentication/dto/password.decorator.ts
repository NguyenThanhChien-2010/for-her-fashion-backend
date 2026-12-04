import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

export function StrongPassword(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      description:
        '8-128 characters; must include uppercase, lowercase, a number, and at least one of these symbols: @, $, !, %, *, ?, &, or a period (.). Only letters, numbers, and these symbols are allowed.',
      example: 'StrongPass@123',
      minLength: 8,
      maxLength: 128,
    }),
    IsString(),
    Length(8, 128),
    Matches(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&.])[A-Za-z\d@$!%*?&.]{8,128}$(?![\s\S])/,
      {
        message:
          'Password must contain uppercase, lowercase, a number, and at least one of these symbols: @, $, !, %, *, ?, &, or a period (.). Only letters, numbers, and these symbols are allowed.',
      },
    ),
  );
}
