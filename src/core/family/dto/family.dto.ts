import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const FAMILY_RELATIONS = [
  'child',
  'parent',
  'spouse',
  'sibling',
  'grandparent',
  'other',
];

export const BLOOD_GROUPS = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
];

export class CreateFamilyMemberDto {
  @ApiProperty({ example: 'Ramesh Raju' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  fullName: string;

  @ApiProperty({ enum: FAMILY_RELATIONS })
  @IsIn(FAMILY_RELATIONS)
  relation: string;

  @ApiProperty({ example: '1958-04-12' })
  @IsISO8601()
  dateOfBirth: string;

  @ApiProperty({ enum: ['male', 'female', 'other'] })
  @IsIn(['male', 'female', 'other'])
  gender: string;

  @ApiPropertyOptional({ enum: BLOOD_GROUPS, example: 'O+' })
  @IsOptional()
  @IsIn(BLOOD_GROUPS)
  bloodGroup?: string;
}

export class UpdateFamilyMemberDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  fullName?: string;

  @ApiPropertyOptional({ enum: FAMILY_RELATIONS })
  @IsOptional()
  @IsIn(FAMILY_RELATIONS)
  relation?: string;

  @ApiPropertyOptional({ enum: BLOOD_GROUPS })
  @IsOptional()
  @IsIn(BLOOD_GROUPS)
  bloodGroup?: string;
}

export class GrantFamilyAccessDto {
  @ApiProperty({ description: 'Email of the AYUVA account to give access to' })
  @IsEmail()
  email: string;

  @ApiProperty({ enum: ['view', 'manage'] })
  @IsIn(['view', 'manage'])
  level: 'view' | 'manage';
}

export class UpdateFamilyAccessDto {
  @ApiProperty({ enum: ['view', 'manage'] })
  @IsIn(['view', 'manage'])
  level: 'view' | 'manage';
}

export class RequestAdultLinkDto {
  @ApiProperty({
    example: '+919876543210',
    description: 'Phone number, email, or AYUVA ID (e.g. AYV · 5961 · 2026) of the adult account',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  identifier: string;

  @ApiProperty({ enum: FAMILY_RELATIONS })
  @IsIn(FAMILY_RELATIONS)
  relation: string;

  @ApiProperty({ enum: ['view', 'manage'], default: 'manage' })
  @IsIn(['view', 'manage'])
  level: 'view' | 'manage';

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  shareWallet?: boolean;
}

export class VerifyAdultLinkOtpDto {
  @ApiProperty()
  @IsString()
  @MinLength(6)
  linkId: string;

  @ApiProperty({ example: '482910' })
  @IsString()
  @Length(4, 8)
  otp: string;
}

export class RespondAdultLinkDto {
  @ApiProperty({ enum: ['approve', 'decline'] })
  @IsIn(['approve', 'decline'])
  action: 'approve' | 'decline';

  @ApiPropertyOptional({ enum: ['view', 'manage'] })
  @IsOptional()
  @IsIn(['view', 'manage'])
  level?: 'view' | 'manage';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  shareWallet?: boolean;
}

export class UpdateFamilyWalletDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  shareMedicalWallet?: boolean;

  @ApiPropertyOptional({ example: 1000 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(100000)
  addFunds?: number;
}
