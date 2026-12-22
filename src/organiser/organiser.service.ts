import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { CreateApplicationDto } from './dto/create-application.dto';

interface PrivateRow {
  kyc_status: string;
  lite_verified_at: string | null;
}

interface MembershipRow {
  role: string;
  status: string;
  organizer: {
    id: string;
    name: string;
    organizer_private: PrivateRow | null;
  } | null;
}

export interface OrganiserMembership {
  role: string;
  organizer: { id: string; name: string };
  kyc_status: string;
  /** The paid-event check (or full KYC) has passed. Free events never need it. */
  can_publish_paid: boolean;
  /** Provider KYC is complete. */
  can_receive_payouts: boolean;
}

/** Postgres error codes the application function raises for bad input or a duplicate owner. */
const UNIQUE_VIOLATION = '23505';
const BAD_INPUT_CODES = new Set(['22023', '23514', '22P02', '23502']);

@Injectable()
export class OrganiserService {
  private readonly logger = new Logger(OrganiserService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** Create the organiser, the owner membership and the KYC row in one database call. */
  async apply(
    userId: string,
    dto: CreateApplicationDto,
  ): Promise<{ organizer_id: string }> {
    await this.ensureProfile(userId);
    const result = await this.supabase.client.rpc(
      'create_organizer_application',
      {
        p_user: userId,
        p_name: dto.name,
        p_contact_email: dto.contact_email ?? null,
        p_contact_phone: dto.contact_phone ?? null,
        p_city: dto.city ?? null,
        p_state: dto.state ?? null,
        p_legal_name: dto.legal_name ?? null,
        p_business_type: dto.business_type,
        p_pan: dto.pan ?? null,
        p_gstin: dto.gstin ?? null,
        p_address: dto.address ?? null,
      },
    );
    const { error } = result;
    const data: unknown = result.data;
    if (error) {
      if (error.code === UNIQUE_VIOLATION) {
        throw new ConflictException('This account already owns an organiser');
      }
      if (BAD_INPUT_CODES.has(error.code)) {
        throw new BadRequestException('The application details are not valid');
      }
      this.logger.error(`apply -> ${error.code}: ${error.message}`);
      throw new InternalServerErrorException('Could not create the organiser');
    }
    const organizerId: string = String(data);
    return { organizer_id: organizerId };
  }

  /**
   * organizer_members.user_id references profiles(id). The sign-up trigger normally creates that row; when it is missing
   * (trigger not installed, or the user pre-dates it) the application would fail with a foreign key error.
   */
  private async ensureProfile(userId: string): Promise<void> {
    const { error } = await this.supabase.client
      .from('profiles')
      .upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) {
      this.logger.error(`ensureProfile -> ${error.code}: ${error.message}`);
      throw new InternalServerErrorException('Could not create the organiser');
    }
  }

  /** Organisers this user is an active member of, with what each may do. */
  async memberships(userId: string): Promise<OrganiserMembership[]> {
    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select(
        'role, status, organizer:organizers(id, name, organizer_private(kyc_status, lite_verified_at))',
      )
      .eq('user_id', userId)
      .eq('status', 'active');
    if (error) {
      this.logger.error(`memberships -> ${error.message}`);
      throw new InternalServerErrorException('Could not load organisers');
    }
    return ((data ?? []) as unknown as MembershipRow[])
      .filter((row) => row.organizer !== null)
      .map((row) => {
        const org = row.organizer!;
        const kyc = org.organizer_private?.kyc_status ?? 'not_started';
        const lite = org.organizer_private?.lite_verified_at != null;
        return {
          role: row.role,
          organizer: { id: org.id, name: org.name },
          kyc_status: kyc,
          can_publish_paid: lite || kyc === 'verified',
          can_receive_payouts: kyc === 'verified',
        };
      });
  }
}
