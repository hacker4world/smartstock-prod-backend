import { IsIn, IsOptional } from 'class-validator';

export const ACCOUNT_ACTIVITY_TYPES = [
  'imports',
  'exports',
  'requests',
  'returns',
  'constructionSites',
] as const;

export type AccountActivityType = (typeof ACCOUNT_ACTIVITY_TYPES)[number];

export class AccountActivityQueryDto {
  @IsOptional()
  @IsIn(ACCOUNT_ACTIVITY_TYPES)
  type?: AccountActivityType;
}
