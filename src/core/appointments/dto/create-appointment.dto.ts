import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateAppointmentDto {
  @ApiProperty({
    description: 'Provider profile the appointment is booked with (FR-7.1)',
  })
  @IsMongoId()
  providerId: string;

  @ApiProperty({ description: 'Selected AppointmentSlot (FR-7.2)' })
  @IsMongoId()
  slotId: string;

  @ApiPropertyOptional({ description: 'What it is for, e.g. the test picked' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reason?: string;
}
