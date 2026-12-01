import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class CreateVaultFolderDto {
  @ApiProperty({ example: "Mom's Reports" })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;

  @ApiPropertyOptional({ description: 'Optional parent folder ID for nested folders' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsMongoId()
  parentFolderId?: string | null;

  @ApiPropertyOptional({ example: '#0C7D69' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  color?: string;
}

export class UpdateVaultFolderDto {
  @ApiPropertyOptional({ example: 'Cardiology 2026' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ description: 'Move folder into another folder, or null for root' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsMongoId()
  parentFolderId?: string | null;

  @ApiPropertyOptional({ example: '#2563EB' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  color?: string;
}

export class VaultFolderResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true })
  parentFolderId?: string | null;

  @ApiPropertyOptional()
  color?: string;

  @ApiProperty()
  itemCount: number;

  @ApiProperty()
  subfolderCount: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}
