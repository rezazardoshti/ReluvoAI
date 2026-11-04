import { ApiProperty } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok'], description: 'Die Anwendung beantwortet Anfragen.' })
  status!: 'ok';

  @ApiProperty({ enum: ['reluvoai-api'] })
  service!: 'reluvoai-api';
}
