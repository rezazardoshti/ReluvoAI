import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthResponseDto } from './health-response.dto.js';

@ApiTags('System')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({
    summary: 'Prüft die Erreichbarkeit der API',
    description:
      'Liveness-Check. Prüft keine Datenbank, externen Dienste oder fachlichen Berechtigungen.',
  })
  @ApiOkResponse({ type: HealthResponseDto })
  check(): HealthResponseDto {
    return { status: 'ok', service: 'reluvoai-api' };
  }
}
