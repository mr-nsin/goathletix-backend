import { IsIn, IsUUID, Matches, ValidateIf } from 'class-validator';
import {
  EXPORT_PAID_FILTERS,
  EXPORT_STATUS_FILTERS,
  type ExportStatusFilter,
} from './reports.logic';
import { SECTION_KEYS, type SectionKey } from './report-sections.logic';

/** Skips validation only when the field is absent. */
const Optional = () => ValidateIf((_, value) => value !== undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Period of a report: Indian calendar days, both ends included. */
export class ReportPeriodQueryDto {
  @Optional()
  @Matches(DAY, { message: 'from must be YYYY-MM-DD' })
  from?: string;
  @Optional() @Matches(DAY, { message: 'to must be YYYY-MM-DD' }) to?: string;
}

export class ParticipantExportQueryDto extends ReportPeriodQueryDto {
  @Optional() @IsUUID() ticketTypeId?: string;
  @Optional() @IsIn(EXPORT_STATUS_FILTERS) status?: ExportStatusFilter;
  @Optional() @IsIn(EXPORT_PAID_FILTERS) paid?: 'paid' | 'unpaid';
}

export class SectionExportQueryDto extends ReportPeriodQueryDto {
  @IsIn(SECTION_KEYS) section!: SectionKey;
}
