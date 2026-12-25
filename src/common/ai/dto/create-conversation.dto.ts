import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateConversationDto {
  /**
   * Optional first user message used as context to let the AI resolve a
   * meaningful conversation name. Omit it to create an untitled conversation.
   */
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  message?: string;
}
