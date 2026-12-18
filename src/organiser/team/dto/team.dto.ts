import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsUUID,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Roles an owner can hand out. club_role (migration 0008) holds owner | admin | member; finance,
 * check_in and viewer arrive with supabase/pending/20261218000006_roles_invitations.sql. `member` is the
 * old name for viewer and is still accepted. Owners are never invited, only promoted.
 */
export const INVITE_ROLES = [
  'admin',
  'finance',
  'check_in',
  'viewer',
  'member',
] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

export class InviteMemberDto {
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsIn(INVITE_ROLES)
  role!: InviteRole;

  /**
   * auto (default): add the person now when they already have an account, otherwise make an invitation
   * link. link: always make an invitation link. direct: add an existing account now, nothing else.
   */
  @IsOptional()
  @IsIn(['auto', 'link', 'direct'])
  method?: 'auto' | 'link' | 'direct';

  /** check_in only: limit the member to these events. Empty or missing means every event. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  eventIds?: string[];
}

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(['owner', ...INVITE_ROLES])
  role?: 'owner' | InviteRole;

  /** membership_status is pending | active | left | removed; a manager sets active or removed. */
  @IsOptional()
  @IsIn(['active', 'removed'])
  status?: 'active' | 'removed';

  /** check_in only: the events this member may check in. An empty list clears the limit. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  eventIds?: string[];
}
