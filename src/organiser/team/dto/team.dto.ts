import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** club_role (migration 0008) is owner | admin | member. Owners are never invited, only promoted. */
export class InviteMemberDto {
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsIn(['admin', 'member'])
  role!: 'admin' | 'member';
}

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(['owner', 'admin', 'member'])
  role?: 'owner' | 'admin' | 'member';

  /** membership_status is pending | active | left | removed; a manager sets active or removed. */
  @IsOptional()
  @IsIn(['active', 'removed'])
  status?: 'active' | 'removed';
}
