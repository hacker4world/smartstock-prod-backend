import { IsInt, IsNotEmpty, IsPositive, IsString } from 'class-validator';

export class ChatDto {
  @IsInt()
  @IsPositive()
  conversationId: number;

  @IsString()
  @IsNotEmpty()
  message: string;
}
