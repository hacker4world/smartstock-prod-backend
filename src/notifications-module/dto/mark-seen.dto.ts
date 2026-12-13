import { IsEnum, IsOptional } from 'class-validator';
import { NotificationType } from '../enums/notification-type.enum';

export class MarkSeenDto {
  /** When omitted, every unseen notification is marked as seen. */
  @IsOptional()
  @IsEnum(NotificationType)
  type?: NotificationType;
}
