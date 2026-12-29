import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class PostUpdateDto {
  @trim() @IsString() @Length(1, 120) title!: string;
  @trim() @IsString() @Length(1, 2000) body!: string;
}
