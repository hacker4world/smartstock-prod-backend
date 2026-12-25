import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

export class ChatDto {
  @IsInt()
  @IsPositive()
  conversationId: number;

  @IsString()
  @IsNotEmpty()
  message: string;

  /** Client-generated id used to correlate realtime agent feedback events. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  requestId?: string;
}
